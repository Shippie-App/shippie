// apps/platform/src/lib/drops/app-drop-submit.ts
export type AppDropResult = {
  slug: string; liveUrl: string; claimUrl: string; expiresAt: string;
  deployId: string; files: number; totalBytes: number;
};

export class AppDropSubmitError extends Error {
  constructor(public code: string, message: string, public reason?: string, public limitBytes?: number) {
    super(message);
    this.name = 'AppDropSubmitError';
  }
}

function readableMessage(code: string, detail: string | undefined): string {
  switch (code) {
    case 'rate_limited': return "You've shipped a few apps recently — give it a minute and try again.";
    case 'zip_too_large': return 'That app is too big to ship (50 MB max).';
    case 'missing_zip':
    case 'invalid_form': return "That didn't look like an app. Choose a single .html file, a zip, or a folder.";
    case 'deploy_failed': return detail ? `Couldn't make it live: ${detail}` : 'Could not make it live. Try again.';
    default: return 'Could not make it live. Try again.';
  }
}

export async function submitAppDrop(
  zip: Blob,
  opts: { fetchImpl?: typeof fetch } = {},
): Promise<AppDropResult> {
  const doFetch = opts.fetchImpl ?? fetch;
  const form = new FormData();
  form.set('zip', zip, 'app.zip'); // NOTE: no `title` — the trial route ignores it; title is local-only.

  const res = await doFetch('/api/deploy/trial', { method: 'POST', body: form });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;

  if (!res.ok || data.success !== true) {
    const code = typeof data.error === 'string' ? data.error : `http_${res.status}`;
    // The trial route returns `reason` on 400 preflight/scan blocks and `message`
    // on 500 exceptions — surface whichever is present.
    const detail = typeof data.reason === 'string' ? data.reason
      : typeof data.message === 'string' ? data.message : undefined;
    const limitBytes = typeof data.limit_bytes === 'number' ? data.limit_bytes : undefined;
    throw new AppDropSubmitError(code, readableMessage(code, detail), detail, limitBytes);
  }

  return {
    slug: String(data.slug),
    liveUrl: String(data.live_url),
    claimUrl: String(data.claim_url),
    expiresAt: String(data.expires_at),
    deployId: String(data.deploy_id),
    files: Number(data.files ?? 0),
    totalBytes: Number(data.total_bytes ?? 0),
  };
}
