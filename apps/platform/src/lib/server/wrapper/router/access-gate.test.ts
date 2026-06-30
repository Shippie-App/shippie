/**
 * Ported from services/worker/src/router/access-gate.test.ts.
 */
import { describe, expect, test } from 'vitest';
import { runAccessGate } from './access-gate';
import {
  signInviteGrant,
  inviteCookieName
} from '@shippie/access/invite-cookie';
import type { WrapperEnv } from '../env';

const SECRET = 'test-secret-32bytes-aaaaaaaaaaaaaaaa';

type InviteRow = { revokedAt: string | null; expiresAt: string | null } | null;

function envWith(
  secret: string | undefined,
  inviteRow: InviteRow = { revokedAt: null, expiresAt: null },
): WrapperEnv {
  return {
    // Minimal DB mock: the app_invites revocation lookup returns inviteRow.
    DB: { prepare: () => ({ bind: () => ({ first: async () => inviteRow }) }) } as never,
    APPS: {} as never,
    ASSETS: undefined,
    PLATFORM_ASSETS: {} as never,
    CACHE: { get: async () => null, put: async () => {} } as never,
    SHIPPIE_ENV: 'test',
    PUBLIC_ORIGIN: 'http://test.invalid',
    INVITE_SECRET: secret
  };
}

function ctxFor(slug: string, cookie?: string, inviteRow?: InviteRow) {
  return {
    request: new Request(`http://${slug}.localhost/`, {
      headers: cookie ? { cookie } : {}
    }),
    env: inviteRow === undefined ? envWith(SECRET) : envWith(SECRET, inviteRow),
    slug,
    traceId: 't'
  };
}

describe('runAccessGate', () => {
  test('public: no gate', async () => {
    const ctx = ctxFor('pub');
    const res = await runAccessGate(ctx, {
      meta: { slug: 'pub', visibility_scope: 'public' }
    });
    expect(res).toBeNull();
  });

  test('unlisted: no gate', async () => {
    const ctx = ctxFor('ul');
    const res = await runAccessGate(ctx, {
      meta: { slug: 'ul', visibility_scope: 'unlisted' }
    });
    expect(res).toBeNull();
  });

  test('private without cookie → 401', async () => {
    const ctx = ctxFor('priv');
    const res = await runAccessGate(ctx, {
      meta: { slug: 'priv', visibility_scope: 'private' }
    });
    expect(res?.status).toBe(401);
  });

  test('team without session → 403', async () => {
    const ctx = ctxFor('team-app');
    const res = await runAccessGate(ctx, {
      meta: { slug: 'team-app', visibility_scope: 'team', organization_id: 'org_1' }
    });
    expect(res?.status).toBe(403);
  });

  test('private with valid cookie → null (allow)', async () => {
    const token = await signInviteGrant(
      {
        sub: 'anon-1',
        app: 'priv',
        tok: 't',
        src: 'invite_link',
        exp: Math.floor(Date.now() / 1000) + 60
      },
      SECRET
    );
    const cookieName = inviteCookieName('priv', { secure: false });
    const ctx = ctxFor('priv', `${cookieName}=${token}`);
    const res = await runAccessGate(ctx, {
      meta: { slug: 'priv', visibility_scope: 'private' }
    });
    expect(res).toBeNull();
  });

  test('private with a REVOKED invite cookie → 401 (revocation cuts off claimers)', async () => {
    const token = await signInviteGrant(
      { sub: 'anon-1', app: 'priv', tok: 't', src: 'invite_link', exp: Math.floor(Date.now() / 1000) + 60 },
      SECRET
    );
    const cookieName = inviteCookieName('priv', { secure: false });
    // Same valid cookie as the allow case, but the invite behind it is revoked.
    const ctx = ctxFor('priv', `${cookieName}=${token}`, { revokedAt: '2026-01-01T00:00:00Z', expiresAt: null });
    const res = await runAccessGate(ctx, { meta: { slug: 'priv', visibility_scope: 'private' } });
    expect(res?.status).toBe(401);
  });

  test('private with cookie for different slug → 401', async () => {
    const token = await signInviteGrant(
      {
        sub: 'anon-1',
        app: 'other',
        tok: 't',
        src: 'invite_link',
        exp: Math.floor(Date.now() / 1000) + 60
      },
      SECRET
    );
    const cookieName = inviteCookieName('priv', { secure: false });
    const ctx = ctxFor('priv', `${cookieName}=${token}`);
    const res = await runAccessGate(ctx, {
      meta: { slug: 'priv', visibility_scope: 'private' }
    });
    expect(res?.status).toBe(401);
  });

  test('skips gate for /__shippie/* even when private', async () => {
    const ctx = {
      request: new Request('http://priv.localhost/__shippie/manifest'),
      env: envWith(SECRET),
      slug: 'priv',
      traceId: 't'
    };
    const res = await runAccessGate(ctx, {
      meta: { slug: 'priv', visibility_scope: 'private' }
    });
    expect(res).toBeNull();
  });
});

describe('runAccessGate — suspension', () => {
  test('suspended public app → 451 takedown', async () => {
    const ctx = ctxFor('bad');
    const res = await runAccessGate(ctx, {
      meta: { slug: 'bad', visibility_scope: 'public' },
      suspension: { suspended: true, reason: 'spam' }
    });
    expect(res?.status).toBe(451);
    expect(await res!.text()).toContain('removed');
  });

  test('archived public app → 410 archive page', async () => {
    const ctx = ctxFor('retired');
    const res = await runAccessGate(ctx, {
      meta: { slug: 'retired', visibility_scope: 'public' },
      suspension: { suspended: true, reason: 'archived' }
    });
    const html = await res!.text();
    expect(res?.status).toBe(410);
    expect(html).toContain('This app is archived');
    expect(html).not.toContain('violating the platform policy');
  });

  test('suspension kills even __shippie/* system routes', async () => {
    const ctx = {
      request: new Request('http://bad.localhost/__shippie/feedback'),
      env: envWith(SECRET),
      slug: 'bad',
      traceId: 't'
    };
    const res = await runAccessGate(ctx, {
      meta: { slug: 'bad', visibility_scope: 'public' },
      suspension: { suspended: true, reason: 'dmca' }
    });
    expect(res?.status).toBe(451);
  });

  test('non-suspended public app still passes (null)', async () => {
    const ctx = ctxFor('ok');
    const res = await runAccessGate(ctx, {
      meta: { slug: 'ok', visibility_scope: 'public' },
      suspension: { suspended: false, reason: null }
    });
    expect(res).toBeNull();
  });
});
