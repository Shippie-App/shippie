import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { load } from './+page.server';

type ShipLoadResult = {
  limits: {
    mode: string;
    hour: number;
    day: number;
    maxTtlHours: number;
  };
};

describe('/ship load polish', () => {
  it('reports the same anonymous limits that the drop API enforces', async () => {
    const result = (await load({
      parent: async () => ({ user: null }),
      platform: undefined,
      url: new URL('https://shippie.app/ship'),
      setHeaders: vi.fn(),
    } as never)) as ShipLoadResult;

    expect(result.limits).toMatchObject({
      mode: 'anonymous',
      hour: 5,
      day: 10,
      maxTtlHours: 24,
    });
  });

  it('reports the same signed-in limits that the drop service enforces', async () => {
    const result = (await load({
      parent: async () => ({ user: { id: 'user-1' } }),
      platform: undefined,
      url: new URL('https://shippie.app/ship'),
      setHeaders: vi.fn(),
    } as never)) as ShipLoadResult;

    expect(result.limits).toMatchObject({
      mode: 'signed_in',
      hour: 30,
      day: 100,
      maxTtlHours: 9600,
    });
  });
});

describe('ship no-login copy', () => {
  const appShipForm = readFileSync(
    fileURLToPath(new URL('../../lib/components/ship/AppShipForm.svelte', import.meta.url)),
    'utf8',
  );
  const createOptions = readFileSync(
    fileURLToPath(new URL('../../lib/components/drops/CreateOptions.svelte', import.meta.url)),
    'utf8',
  );
  const dropService = readFileSync(
    fileURLToPath(new URL('../../lib/server/drops/service.ts', import.meta.url)),
    'utf8',
  );

  it('uses phrase/email continuity language instead of account-only sign-in copy', () => {
    expect(appShipForm).toContain('Keep this app');
    expect(appShipForm).not.toContain('Sign in to claim it');
    expect(createOptions).toContain('Use a phrase or email for longer links.');
    expect(createOptions).not.toContain('Sign in for longer links.');
    expect(dropService).toContain('Use a phrase or email to keep more.');
    expect(dropService).not.toContain('Sign in to keep more.');
  });
});
