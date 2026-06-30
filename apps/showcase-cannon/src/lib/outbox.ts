/**
 * The outbox — queued community writes that survive being offline.
 *
 * Every failed POST (take, gauge, prediction, report) lands here and is
 * replayed when connectivity returns: on app start, on the browser's
 * `online` event, and whenever a fetch first succeeds again. Rules:
 *   - permanent rejections (HTTP 4xx except cooldown) are dropped —
 *     replaying them would fail forever;
 *   - cooldown (429), server errors (5xx), and network failures stay queued for
 *     the next flush — a transient 5xx during a deploy must not lose a take;
 *   - gauge/prediction items collapse to the latest state per match (the
 *     server is an upsert, intermediate states are noise).
 */

export type OutboxItem =
  | { kind: 'take'; body: Record<string, unknown>; ts: number }
  | { kind: 'gauge'; matchId: string; body: Record<string, unknown>; ts: number }
  | { kind: 'prediction'; matchId: string; body: Record<string, unknown>; ts: number }
  | { kind: 'report'; body: Record<string, unknown>; ts: number };

const KEY = 'cannon_outbox';
const ROUTE: Record<OutboxItem['kind'], string> = {
  take: '/api/cannon/takes',
  gauge: '/api/cannon/gauge',
  prediction: '/api/cannon/predictions',
  report: '/api/cannon/reports',
};

function read(): OutboxItem[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '[]') as OutboxItem[];
  } catch {
    return [];
  }
}

function write(items: OutboxItem[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(items.slice(-50)));
  } catch {
    /* private mode / quota */
  }
}

export function queueWrite(item: OutboxItem): void {
  let items = read();
  if (item.kind === 'gauge' || item.kind === 'prediction') {
    // Latest state per match wins; the server upserts anyway.
    items = items.filter(
      (i) => !((i.kind === item.kind) && 'matchId' in i && i.matchId === item.matchId),
    );
  }
  items.push(item);
  write(items);
}

export function pendingWrites(): number {
  return read().length;
}

let flushing = false;

/** Replay the queue. Safe to call eagerly — it no-ops while already running. */
export async function flushOutbox(apiBase = ''): Promise<{ sent: number; kept: number }> {
  if (flushing) return { sent: 0, kept: read().length };
  flushing = true;
  try {
    const items = read();
    if (items.length === 0) return { sent: 0, kept: 0 };
    const kept: OutboxItem[] = [];
    let sent = 0;
    for (const item of items) {
      try {
        const res = await fetch(`${apiBase}${ROUTE[item.kind]}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(item.body),
        });
        if (res.ok) {
          sent += 1;
        } else if (res.status === 429 || res.status >= 500) {
          // Cooldown or a server-side error (deploy blip, 502/503) — both are
          // transient and may succeed on retry, so keep the item queued.
          kept.push(item);
        }
        // a definitive 4xx (400/403/409/…) is permanently invalid: drop it.
      } catch {
        kept.push(item); // still offline
      }
    }
    write(kept);
    return { sent, kept: kept.length };
  } finally {
    flushing = false;
  }
}

/** Wire the standard triggers once per session. */
export function armOutbox(apiBase = ''): void {
  try {
    window.addEventListener('online', () => void flushOutbox(apiBase));
    // App start: give the first paint a beat, then replay.
    setTimeout(() => void flushOutbox(apiBase), 2500);
  } catch {
    /* non-browser environment */
  }
}
