import {
  fetchStatus,
  isTerminalDeployStatusPhase,
  type StatusResult,
} from '@shippie/core';

export async function statusCommand(
  deployId: string,
  opts: { api?: string; watch?: boolean; interval?: string },
) {
  const apiUrl = opts.api ?? 'https://shippie.app';
  const intervalMs = Number(opts.interval ?? 2000);

  if (!deployId) {
    console.error('Usage: shippie status <deploy-id>');
    process.exit(1);
  }

  const once = !opts.watch;
  let lastPhase = '';

  while (true) {
    const body = await fetchStatus({ apiUrl }, deployId);
    if (!body.ok) {
      if (body.status === 404) console.error(`Deploy not found: ${deployId}`);
      else console.error(`Status request failed: ${body.status ?? 'unknown'} ${body.error ?? ''}`.trim());
      process.exit(1);
    }
    if (body.phase !== lastPhase) {
      lastPhase = body.phase ?? '';
      console.log(formatLine(body));
    }

    if (once || isTerminalDeployStatusPhase(body.phase)) {
      if (body.phase === 'failed') process.exit(2);
      return;
    }

    await sleep(intervalMs);
  }
}

function formatLine(s: StatusResult): string {
  const dur = s.durationMs ? ` (${(s.durationMs / 1000).toFixed(1)}s)` : '';
  const icon = iconFor(s.phase);
  return `${icon} ${s.slug} v${s.version} · ${s.phase}${dur}`;
}

function iconFor(phase: string | undefined): string {
  switch (phase) {
    case 'building':     return '⏳';
    case 'ready':        return '→';
    case 'cold-pending': return '…';
    case 'done':         return '✓';
    case 'failed':       return '✗';
    default:             return '·';
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
