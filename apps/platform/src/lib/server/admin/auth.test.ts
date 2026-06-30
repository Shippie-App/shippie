import { describe, expect, it, vi } from 'vitest';
import { isRedirect, type RequestEvent } from '@sveltejs/kit';
import { requireAdmin } from './auth';
import { signDeviceMarker, verifyDeviceMarker } from './device-marker';

const SECRET = 'test-admin-secret';

function adminUser(overrides: Record<string, unknown> = {}) {
  return {
    id: 'admin-1',
    email: 'admin@shippie.app',
    username: 'admin',
    displayName: 'Admin',
    avatarUrl: null,
    isAdmin: true,
    isAnonymous: false,
    vaultAccountId: 'vault-account',
    recoveryAccountId: 'recovery-account',
    adminDeviceVersion: 1,
    ...overrides,
  };
}

function eventFor({
  url = 'https://shippie.app/admin',
  user = adminUser(),
  token,
  authSecret = SECRET,
}: {
  url?: string;
  user?: Record<string, unknown> | null;
  token?: string;
  authSecret?: string;
}) {
  const cookieSet = vi.fn();
  const cookieGet = vi.fn(() => token);
  const event = {
    locals: { user },
    url: new URL(url),
    cookies: { get: cookieGet, set: cookieSet },
    platform: { env: { AUTH_SECRET: authSecret } },
  } as unknown as RequestEvent;
  return { event, cookieGet, cookieSet };
}

async function captureRedirect(run: Promise<unknown>) {
  try {
    await run;
    return null;
  } catch (err) {
    if (isRedirect(err)) return err;
    throw err;
  }
}

describe('requireAdmin', () => {
  it('sends setup-incomplete admins to Back up & sync before /admin', async () => {
    const { event } = eventFor({ user: adminUser({ recoveryAccountId: null }) });

    const redirect = await captureRedirect(requireAdmin(event));

    expect(redirect?.status).toBe(303);
    expect(redirect?.location).toBe('/you/security');
  });

  it('allows setup-incomplete admins to open the setup surface itself', async () => {
    const { event, cookieSet } = eventFor({
      url: 'https://shippie.app/you/security',
      user: adminUser({ recoveryAccountId: null }),
    });

    await expect(requireAdmin(event)).resolves.toMatchObject({ id: 'admin-1', isAdmin: true });
    expect(cookieSet).not.toHaveBeenCalled();
  });

  it('requires a verified device once admin recovery is configured', async () => {
    const { event } = eventFor({});

    const redirect = await captureRedirect(requireAdmin(event));

    expect(redirect?.status).toBe(303);
    expect(redirect?.location).toBe('/you/security/verify');
  });

  it('renews a valid verified-device cookie on admin access', async () => {
    const token = await signDeviceMarker('admin-1', 1, SECRET);
    const { event, cookieSet } = eventFor({ token });

    await expect(requireAdmin(event)).resolves.toMatchObject({ id: 'admin-1', isAdmin: true });

    expect(cookieSet).toHaveBeenCalledWith(
      '__Secure-shippie_device_verified',
      expect.any(String),
      expect.objectContaining({
        path: '/',
        httpOnly: true,
        sameSite: 'lax',
        secure: true,
        domain: '.shippie.app',
      }),
    );
    const refreshedToken = cookieSet.mock.calls[0]?.[1] as string;
    await expect(verifyDeviceMarker(refreshedToken, SECRET)).resolves.toEqual({ uid: 'admin-1', v: 1 });
  });
});
