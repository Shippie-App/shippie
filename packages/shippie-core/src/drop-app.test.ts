import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { dropApp, DropAppError, type DropAppResult } from './drop-app.ts';
import type { DeployResult } from './deploy.ts';

// Alias to help TypeScript infer the narrower deploy result shape in fake impls
type FakeResult = DeployResult;

// ── Helpers ───────────────────────────────────────────────────────────────────

const OK_RESULT: DeployResult = {
  ok: true,
  liveUrl: 'https://trial-abc.shippie.app/',
  claimUrl: 'https://shippie.app/claim/abc',
  expiresAt: '2026-06-24T00:00:00.000Z',
};

// A deployImpl that records the directory it was called with and returns okResult.
function makeCapturingImpl(base: DeployResult = OK_RESULT) {
  const calls: Array<{ directory: string; files: Record<string, string> }> = [];

  const impl = async (opts: { directory: string; trial: true }): Promise<DeployResult> => {
    // Snapshot the temp dir contents before cleanup
    const files: Record<string, string> = {};
    const walk = (dir: string, prefix: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
        if (entry.isDirectory()) walk(join(dir, entry.name), rel);
        else files[rel] = readFileSync(join(dir, entry.name), 'utf8');
      }
    };
    if (existsSync(opts.directory)) walk(opts.directory, '');
    calls.push({ directory: opts.directory, files });
    return base;
  };

  return { impl, calls };
}

// ── {html} input ──────────────────────────────────────────────────────────────

describe('dropApp — html input', () => {
  test('writes index.html to temp dir and maps ok result', async () => {
    const { impl, calls } = makeCapturingImpl();

    const result = await dropApp(
      { html: '<h1>Hello</h1>', title: 'My App' },
      { deployImpl: impl },
    );

    expect(calls).toHaveLength(1);
    expect(calls[0].files['index.html']).toBe('<h1>Hello</h1>');
    expect(result.url).toBe(OK_RESULT.liveUrl);
    expect(result.claimUrl).toBe(OK_RESULT.claimUrl);
    expect(result.expiresAt).toBe(OK_RESULT.expiresAt);
    expect(result.title).toBe('My App');
    expect(result.warnings).toContain('Live for 24h — claim to keep it.');
  });

  test('uses "Untitled app" as default title when none given', async () => {
    const { impl } = makeCapturingImpl();
    const result = await dropApp({ html: '<p>hi</p>' }, { deployImpl: impl });
    expect(result.title).toBe('Untitled app');
  });

  test('cleans up temp dir after success', async () => {
    let capturedDir = '';
    const impl = async (opts: { directory: string; trial: true }): Promise<DeployResult> => {
      capturedDir = opts.directory;
      return OK_RESULT;
    };
    await dropApp({ html: '<p>cleanup</p>' }, { deployImpl: impl });
    expect(existsSync(capturedDir)).toBe(false);
  });

  test('cleans up temp dir even when deployImpl throws', async () => {
    let capturedDir = '';
    const impl = async (opts: { directory: string; trial: true }): Promise<DeployResult> => {
      capturedDir = opts.directory;
      return { ok: false, error: 'trial_rate_limit' };
    };
    await expect(dropApp({ html: '<p>err</p>' }, { deployImpl: impl })).rejects.toBeInstanceOf(
      DropAppError,
    );
    expect(existsSync(capturedDir)).toBe(false);
  });
});

// ── {files} input ─────────────────────────────────────────────────────────────

describe('dropApp — files input', () => {
  test('writes nested files to temp dir correctly', async () => {
    const { impl, calls } = makeCapturingImpl();

    await dropApp(
      {
        files: {
          'index.html': '<h1>Root</h1>',
          'js/app.js': 'console.log("hi")',
          'css/main.css': 'body{}',
        },
      },
      { deployImpl: impl },
    );

    expect(calls[0].files['index.html']).toBe('<h1>Root</h1>');
    expect(calls[0].files['js/app.js']).toBe('console.log("hi")');
    expect(calls[0].files['css/main.css']).toBe('body{}');
  });

  test('single .html file with non-index name gets renamed to index.html', async () => {
    const { impl, calls } = makeCapturingImpl();

    await dropApp(
      { files: { 'app.html': '<h1>App</h1>' } },
      { deployImpl: impl },
    );

    expect(calls[0].files['index.html']).toBe('<h1>App</h1>');
    expect(Object.keys(calls[0].files)).not.toContain('app.html');
  });

  test('single .htm file gets renamed to index.html', async () => {
    const { impl, calls } = makeCapturingImpl();
    await dropApp({ files: { 'page.htm': '<p>x</p>' } }, { deployImpl: impl });
    expect(calls[0].files['index.html']).toBe('<p>x</p>');
  });

  test('rejects ../evil path traversal', async () => {
    const { impl } = makeCapturingImpl();
    await expect(
      dropApp({ files: { '../evil': 'bad' } }, { deployImpl: impl }),
    ).rejects.toMatchObject({ code: 'unsafe_path' });
  });

  test('rejects nested path traversal', async () => {
    const { impl } = makeCapturingImpl();
    await expect(
      dropApp({ files: { 'sub/../../../etc/passwd': 'bad' } }, { deployImpl: impl }),
    ).rejects.toMatchObject({ code: 'unsafe_path' });
  });

  test('rejects backslash in path', async () => {
    const { impl } = makeCapturingImpl();
    await expect(
      dropApp({ files: { 'sub\\evil.txt': 'bad' } }, { deployImpl: impl }),
    ).rejects.toMatchObject({ code: 'unsafe_path' });
  });

  test('rejects drive-absolute path', async () => {
    const { impl } = makeCapturingImpl();
    await expect(
      dropApp({ files: { 'C:/secret.txt': 'bad' } }, { deployImpl: impl }),
    ).rejects.toMatchObject({ code: 'unsafe_path' });
  });

  test('throws no_entry when no index.html and no lone html file', async () => {
    const { impl } = makeCapturingImpl();
    await expect(
      dropApp({ files: { 'app.js': 'js', 'style.css': 'css' } }, { deployImpl: impl }),
    ).rejects.toMatchObject({ code: 'no_entry' });
  });

  test('throws no_entry when multiple html files and none is index.html', async () => {
    const { impl } = makeCapturingImpl();
    await expect(
      dropApp({ files: { 'page1.html': '<p>1</p>', 'page2.html': '<p>2</p>' } }, { deployImpl: impl }),
    ).rejects.toMatchObject({ code: 'no_entry' });
  });

  test('accepts Uint8Array content', async () => {
    const { impl, calls } = makeCapturingImpl();
    const bytes = new TextEncoder().encode('<p>bytes</p>');
    await dropApp({ files: { 'index.html': bytes } }, { deployImpl: impl });
    expect(calls[0].files['index.html']).toBe('<p>bytes</p>');
  });
});

// ── {path} input ──────────────────────────────────────────────────────────────

describe('dropApp — path input', () => {
  test('passes path directly to deployImpl with trial:true', async () => {
    const captured: Array<{ directory: string; trial: true }> = [];
    const impl = async (opts: { directory: string; trial: true }): Promise<DeployResult> => {
      captured.push(opts);
      return OK_RESULT;
    };
    const result = await dropApp({ path: '/some/dir', title: 'My Dir App' }, { deployImpl: impl });
    expect(captured).toHaveLength(1);
    expect(captured[0].directory).toBe('/some/dir');
    expect(captured[0].trial).toBe(true);
    expect(result.title).toBe('My Dir App');
  });

  test('derives title from basename when none given', async () => {
    const impl = async (): Promise<DeployResult> => OK_RESULT;
    const result = await dropApp({ path: '/builds/my-app' }, { deployImpl: impl });
    expect(result.title).toBe('my-app');
  });
});

// ── Error mapping ─────────────────────────────────────────────────────────────

describe('dropApp — error mapping', () => {
  test('trial_rate_limit → DropAppError with readable message', async () => {
    const { impl } = makeCapturingImpl({ ok: false, error: 'trial_rate_limit' });
    let thrown: DropAppError | undefined;
    try {
      await dropApp({ html: '<p>x</p>' }, { deployImpl: impl });
    } catch (e) {
      thrown = e as DropAppError;
    }
    expect(thrown).toBeInstanceOf(DropAppError);
    expect(thrown?.code).toBe('rate_limited');
    expect(thrown?.message).toContain('dropped a few apps recently');
  });

  test('rate_limited → DropAppError rate_limited', async () => {
    const { impl } = makeCapturingImpl({ ok: false, error: 'rate_limited' });
    await expect(dropApp({ html: '<p>x</p>' }, { deployImpl: impl })).rejects.toMatchObject({
      code: 'rate_limited',
    });
  });

  test('zip_too_large → DropAppError with 50 MB message', async () => {
    const { impl } = makeCapturingImpl({ ok: false, error: 'zip_too_large' });
    let thrown: DropAppError | undefined;
    try {
      await dropApp({ html: '<p>x</p>' }, { deployImpl: impl });
    } catch (e) {
      thrown = e as DropAppError;
    }
    expect(thrown).toBeInstanceOf(DropAppError);
    expect(thrown?.code).toBe('zip_too_large');
    expect(thrown?.message).toContain('50 MB');
  });

  test('deploy_failed error code surfaces in message', async () => {
    // DeployResult.error carries the failure detail (no separate reason field)
    const { impl } = makeCapturingImpl({
      ok: false,
      error: 'deploy_failed: No root index.html',
    });
    let thrown: DropAppError | undefined;
    try {
      await dropApp({ html: '<p>x</p>' }, { deployImpl: impl });
    } catch (e) {
      thrown = e as DropAppError;
    }
    expect(thrown).toBeInstanceOf(DropAppError);
    expect(thrown?.code).toBe('drop_failed');
    expect(thrown?.message).toContain('No root index.html');
  });

  test('ok=true but no liveUrl → DropAppError drop_failed', async () => {
    const { impl } = makeCapturingImpl({ ok: true });
    await expect(dropApp({ html: '<p>x</p>' }, { deployImpl: impl })).rejects.toMatchObject({
      code: 'drop_failed',
    });
  });
});

// ── Response contract ──────────────────────────────────────────────────────────

describe('dropApp — response contract', () => {
  test('success result exposes the full, readable contract', async () => {
    const { impl } = makeCapturingImpl();
    const result: DropAppResult = await dropApp(
      { html: '<p>contract</p>', title: 'Contract App' },
      { deployImpl: impl },
    );
    // exact live link + title
    expect(result.title).toBe('Contract App');
    expect(result.url).toBe(OK_RESULT.liveUrl);
    // expiry + claim note
    expect(result.expiresAt).toBe(OK_RESULT.expiresAt);
    expect(result.claimUrl).toBe(OK_RESULT.claimUrl);
    // both human notes present: claim + local-only persistence
    expect(result.warnings).toContain('Live for 24h — claim to keep it.');
    expect(result.warnings).toContain('Saved data stays on this device.');
  });

  test('surfaces a local-only persistence note (no backend/sync claim)', async () => {
    const { impl } = makeCapturingImpl();
    const result = await dropApp({ html: '<p>x</p>' }, { deployImpl: impl });
    const note = result.warnings?.find((w) => /this device/i.test(w));
    expect(note).toBeDefined();
  });
});

// ── Copy discipline ───────────────────────────────────────────────────────────

describe('dropApp — copy discipline', () => {
  test('no warning overclaims with "deploy"/"backend"/"sync"', async () => {
    const { impl } = makeCapturingImpl();
    const result: DropAppResult = await dropApp({ html: '<p>copy</p>' }, { deployImpl: impl });
    const warnings = result.warnings ?? [];
    expect(warnings.length).toBeGreaterThan(0);
    for (const warning of warnings) {
      const lower = warning.toLowerCase();
      expect(lower).not.toContain('deploy');
      expect(lower).not.toContain('backend');
      expect(lower).not.toContain('sync');
    }
    // the claim affordance is still present somewhere in the notes
    expect(warnings.some((w) => w.includes('claim'))).toBe(true);
  });
});
