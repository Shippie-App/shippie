// apps/platform/src/lib/drops/app-drop-submit.test.ts
import { describe, it, expect } from 'vitest';
import { submitAppDrop, AppDropSubmitError } from './app-drop-submit';

function fakeFetch(status: number, body: unknown): typeof fetch {
  return (async (_url: string, init?: RequestInit) => {
    const form = init?.body as FormData;
    if (!(form instanceof FormData) || !form.get('zip')) throw new Error('expected FormData with a zip field');
    if (form.get('title')) throw new Error('spine must NOT send title (route ignores it)');
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  }) as unknown as typeof fetch;
}
const zip = () => new Blob([new Uint8Array([1, 2, 3])], { type: 'application/zip' });

describe('submitAppDrop', () => {
  it('maps a successful trial response', async () => {
    const out = await submitAppDrop(zip(), { fetchImpl: fakeFetch(200, {
      success: true, slug: 'trial-abc12345', deploy_id: 'dep_1',
      live_url: 'https://shippie.app/trial-abc12345', expires_at: '2026-06-23T00:00:00Z',
      files: 1, total_bytes: 3, claim_url: '/auth/login?return_to=x',
    }) });
    expect(out).toEqual({
      slug: 'trial-abc12345', deployId: 'dep_1', liveUrl: 'https://shippie.app/trial-abc12345',
      claimUrl: '/auth/login?return_to=x', expiresAt: '2026-06-23T00:00:00Z', files: 1, totalBytes: 3,
    });
  });

  it('surfaces rate_limited readably', async () => {
    await expect(submitAppDrop(zip(), { fetchImpl: fakeFetch(429, { error: 'rate_limited' }) }))
      .rejects.toMatchObject({ name: 'AppDropSubmitError', code: 'rate_limited' });
  });

  it('surfaces a preflight/scan block with the server reason', async () => {
    let err!: AppDropSubmitError;
    await submitAppDrop(zip(), { fetchImpl: fakeFetch(400, { error: 'deploy_failed', reason: 'No index.html found' }) })
      .catch((e: unknown) => { err = e as AppDropSubmitError; });
    expect(err).toBeInstanceOf(AppDropSubmitError);
    expect(err.code).toBe('deploy_failed');
    expect(err.reason).toBe('No index.html found');
    expect(err.message).toContain('No index.html found');
  });

  it('surfaces zip_too_large with the limit', async () => {
    let err!: AppDropSubmitError;
    await submitAppDrop(zip(), { fetchImpl: fakeFetch(413, { error: 'zip_too_large', limit_bytes: 52428800 }) })
      .catch((e: unknown) => { err = e as AppDropSubmitError; });
    expect(err.code).toBe('zip_too_large');
    expect(err.limitBytes).toBe(52428800);
  });

  it('surfaces a 500 deploy_failed via message when no reason', async () => {
    let err!: AppDropSubmitError;
    await submitAppDrop(zip(), { fetchImpl: fakeFetch(500, { error: 'deploy_failed', message: 'trial_maker_seed_failed' }) })
      .catch((e: unknown) => { err = e as AppDropSubmitError; });
    expect(err.code).toBe('deploy_failed');
    expect(err.reason).toBe('trial_maker_seed_failed');
    expect(err.message).toContain('trial_maker_seed_failed');
  });
});
