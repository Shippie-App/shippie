/**
 * Tests for the device-verification flow handlers.
 *
 * Three endpoints under test (via testable handler functions in handle.ts):
 *   handleRequest  — POST /you/security/verify/request
 *   handleApprove  — POST /you/security/verify/approve
 *   handleStatus   — GET  /you/security/verify/status
 *
 * P0 / anti-self-approval invariant:
 *   handleApprove MUST reject callers that don't have a valid device cookie
 *   (403). A device cannot approve itself.
 *
 * Uses vitest (apps/platform invariant: never bun:test here).
 */
import { describe, expect, it } from 'vitest';
import { FakeVaultDb } from '$server/vault/test-helpers';
import { signDeviceMarker, DEVICE_TTL_SECONDS } from '$server/admin/device-marker';
import {
  handleRequest,
  handleApprove,
  handleStatus,
  type HandleRequestParams,
  type HandleApproveParams,
  type HandleStatusParams,
} from './handle';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const SECRET = 'test-auth-secret-at-least-32-chars!!';
const USER_ID = 'user-admin-001';
const VERSION = 1;
const NOW = 2_000_000_000_000; // fixed ms timestamp

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeDb() {
  return new FakeVaultDb();
}

/** Build a valid signed device cookie value for an already-verified device. */
async function validDeviceToken(userId = USER_ID, version = VERSION): Promise<string> {
  return signDeviceMarker(userId, version, SECRET);
}

function makeUser(overrides: Partial<{ id: string; isAdmin: boolean; adminDeviceVersion: number }> = {}) {
  return {
    id: USER_ID,
    email: 'admin@example.com',
    username: null,
    displayName: null,
    avatarUrl: null,
    isAdmin: true,
    isAnonymous: false,
    recoveryAccountId: null,
    adminDeviceVersion: VERSION,
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// handleRequest
// ---------------------------------------------------------------------------

describe('handleRequest', () => {
  it('returns requestId and a 6-char uppercase code', async () => {
    const db = makeDb();
    const params: HandleRequestParams = { db, user: makeUser(), authSecret: SECRET, now: NOW };
    const result = await handleRequest(params);
    expect(result.status).toBe(200);
    expect(typeof result.body.requestId).toBe('string');
    expect(result.body.requestId.length).toBeGreaterThan(0);
    expect(result.body.code).toMatch(/^[A-Z0-9]{6}$/);
  });

  it('stores a pending row in the db', async () => {
    const db = makeDb();
    const params: HandleRequestParams = { db, user: makeUser(), authSecret: SECRET, now: NOW };
    const result = await handleRequest(params);
    expect(result.status).toBe(200);
    const row = db.deviceRequests.get(result.body.requestId);
    expect(row).toBeDefined();
    expect(row!.status).toBe('pending');
  });

  it('returns 503 when authSecret is missing', async () => {
    const db = makeDb();
    const params: HandleRequestParams = { db, user: makeUser(), authSecret: undefined, now: NOW };
    const result = await handleRequest(params);
    expect(result.status).toBe(503);
  });

  it('returns 403 when user is not admin', async () => {
    const db = makeDb();
    const params: HandleRequestParams = {
      db,
      user: makeUser({ isAdmin: false }),
      authSecret: SECRET,
      now: NOW,
    };
    const result = await handleRequest(params);
    expect(result.status).toBe(403);
  });
});

// ---------------------------------------------------------------------------
// handleApprove — P0: anti-self-approval gate
// ---------------------------------------------------------------------------

describe('handleApprove', () => {
  it('returns 403 when deviceToken is absent (no device cookie)', async () => {
    const db = makeDb();
    // First create a request so there's something to approve
    const { body } = await handleRequest({ db, user: makeUser(), authSecret: SECRET, now: NOW });
    const params: HandleApproveParams = {
      db,
      user: makeUser(),
      authSecret: SECRET,
      code: body.code,
      deviceToken: null, // ← no device cookie
      now: NOW,
    };
    const result = await handleApprove(params);
    // P0: MUST be 403
    expect(result.status).toBe(403);
    expect(result.body.error).toBe('device-not-verified');
  });

  it('returns 403 when deviceToken has wrong secret (invalid cookie)', async () => {
    const db = makeDb();
    const { body } = await handleRequest({ db, user: makeUser(), authSecret: SECRET, now: NOW });
    const badToken = await signDeviceMarker(USER_ID, VERSION, 'wrong-secret');
    const params: HandleApproveParams = {
      db,
      user: makeUser(),
      authSecret: SECRET,
      code: body.code,
      deviceToken: badToken,
      now: NOW,
    };
    const result = await handleApprove(params);
    expect(result.status).toBe(403);
    expect(result.body.error).toBe('device-not-verified');
  });

  it('returns 403 when deviceToken uid does not match session user', async () => {
    const db = makeDb();
    const { body } = await handleRequest({ db, user: makeUser(), authSecret: SECRET, now: NOW });
    // Token signed for a DIFFERENT user id
    const mismatchToken = await signDeviceMarker('other-user', VERSION, SECRET);
    const params: HandleApproveParams = {
      db,
      user: makeUser(),
      authSecret: SECRET,
      code: body.code,
      deviceToken: mismatchToken,
      now: NOW,
    };
    const result = await handleApprove(params);
    expect(result.status).toBe(403);
    expect(result.body.error).toBe('device-not-verified');
  });

  it('approves a valid pending request when caller has a verified device cookie', async () => {
    const db = makeDb();
    const { body } = await handleRequest({ db, user: makeUser(), authSecret: SECRET, now: NOW });
    const token = await validDeviceToken();
    const params: HandleApproveParams = {
      db,
      user: makeUser(),
      authSecret: SECRET,
      code: body.code,
      deviceToken: token,
      now: NOW,
    };
    const result = await handleApprove(params);
    expect(result.status).toBe(200);
    expect(result.body.ok).toBe(true);
  });

  it('returns 404 when code does not exist', async () => {
    const db = makeDb();
    const token = await validDeviceToken();
    const params: HandleApproveParams = {
      db,
      user: makeUser(),
      authSecret: SECRET,
      code: 'XXXXXX',
      deviceToken: token,
      now: NOW,
    };
    const result = await handleApprove(params);
    expect(result.status).toBe(404);
    expect(result.body.error).toBe('not-found');
  });

  it('returns 404 when code is expired', async () => {
    const db = makeDb();
    // Create with ttl that is already past by `now`
    const pastNow = 0;
    const { body } = await handleRequest({ db, user: makeUser(), authSecret: SECRET, now: pastNow, ttlS: 300 });
    const token = await validDeviceToken();
    const params: HandleApproveParams = {
      db,
      user: makeUser(),
      authSecret: SECRET,
      code: body.code,
      deviceToken: token,
      now: NOW, // well past expiry
    };
    const result = await handleApprove(params);
    expect(result.status).toBe(404);
  });
});

// ---------------------------------------------------------------------------
// handleStatus
// ---------------------------------------------------------------------------

describe('handleStatus', () => {
  it('returns verified:false before approval', async () => {
    const db = makeDb();
    const { body: req } = await handleRequest({ db, user: makeUser(), authSecret: SECRET, now: NOW });
    const params: HandleStatusParams = {
      db,
      user: makeUser(),
      authSecret: SECRET,
      requestId: req.requestId,
      secure: false,
      now: NOW,
    };
    const result = await handleStatus(params);
    expect(result.status).toBe(200);
    expect(result.body.verified).toBe(false);
    expect(result.deviceCookie).toBeUndefined();
  });

  it('returns verified:true and sets device cookie after approval', async () => {
    const db = makeDb();
    const { body: req } = await handleRequest({ db, user: makeUser(), authSecret: SECRET, now: NOW });

    // Approve it (with a valid device token from a different "already-verified" call)
    const approverToken = await validDeviceToken();
    await handleApprove({
      db,
      user: makeUser(),
      authSecret: SECRET,
      code: req.code,
      deviceToken: approverToken,
      now: NOW,
    });

    const params: HandleStatusParams = {
      db,
      user: makeUser(),
      authSecret: SECRET,
      requestId: req.requestId,
      secure: false,
      now: NOW,
    };
    const result = await handleStatus(params);
    expect(result.status).toBe(200);
    expect(result.body.verified).toBe(true);
    expect(result.deviceCookie).toBeDefined();
    expect(result.deviceCookie!.name).toBe('shippie_device_verified');
    expect(typeof result.deviceCookie!.value).toBe('string');
    expect(result.deviceCookie!.value.length).toBeGreaterThan(0);
    expect(result.deviceCookie!.attributes.maxAge).toBe(DEVICE_TTL_SECONDS);
  });

  it('minted cookie is one-time — second poll returns verified:false', async () => {
    const db = makeDb();
    const { body: req } = await handleRequest({ db, user: makeUser(), authSecret: SECRET, now: NOW });

    const approverToken = await validDeviceToken();
    await handleApprove({
      db,
      user: makeUser(),
      authSecret: SECRET,
      code: req.code,
      deviceToken: approverToken,
      now: NOW,
    });

    const params: HandleStatusParams = {
      db,
      user: makeUser(),
      authSecret: SECRET,
      requestId: req.requestId,
      secure: false,
      now: NOW,
    };

    // First poll: approved
    const r1 = await handleStatus(params);
    expect(r1.body.verified).toBe(true);

    // Second poll: row was deleted, no longer verified
    const r2 = await handleStatus(params);
    expect(r2.body.verified).toBe(false);
    expect(r2.deviceCookie).toBeUndefined();
  });

  it('verified:true uses __Secure- cookie name when secure=true', async () => {
    const db = makeDb();
    const { body: req } = await handleRequest({ db, user: makeUser(), authSecret: SECRET, now: NOW });

    const approverToken = await validDeviceToken();
    await handleApprove({
      db,
      user: makeUser(),
      authSecret: SECRET,
      code: req.code,
      deviceToken: approverToken,
      now: NOW,
    });

    const result = await handleStatus({
      db,
      user: makeUser(),
      authSecret: SECRET,
      requestId: req.requestId,
      secure: true,
      now: NOW,
    });

    expect(result.body.verified).toBe(true);
    expect(result.deviceCookie!.name).toBe('__Secure-shippie_device_verified');
  });

  it('returns 200 verified:false for unknown requestId', async () => {
    const db = makeDb();
    const result = await handleStatus({
      db,
      user: makeUser(),
      authSecret: SECRET,
      requestId: 'ghost-id',
      secure: false,
      now: NOW,
    });
    expect(result.status).toBe(200);
    expect(result.body.verified).toBe(false);
  });
});
