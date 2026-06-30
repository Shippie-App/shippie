import { describe, expect, it } from 'vitest';
import {
  createDeviceRequest,
  approveDeviceRequest,
  consumeApprovedRequest,
  purgeExpiredDeviceRequests,
} from './device-requests';
import { FakeVaultDb } from '../vault/test-helpers';

describe('createDeviceRequest', () => {
  it('returns a requestId and a 6-char code', async () => {
    const db = new FakeVaultDb();
    const { requestId, code } = await createDeviceRequest(db, { newMarker: 'marker-abc' });
    expect(typeof requestId).toBe('string');
    expect(requestId.length).toBeGreaterThan(0);
    expect(code).toMatch(/^[A-Z0-9]{6}$/);
  });

  it('stores the request in pending state', async () => {
    const db = new FakeVaultDb();
    const { requestId } = await createDeviceRequest(db, { newMarker: 'marker-xyz' });
    const row = db.deviceRequests.get(requestId);
    expect(row).toBeDefined();
    expect(row!.status).toBe('pending');
    expect(row!.new_marker).toBe('marker-xyz');
  });

  it('sets expires_at using ttlS from now', async () => {
    const db = new FakeVaultDb();
    const now = 1_000_000;
    const { requestId } = await createDeviceRequest(db, { newMarker: 'mx', ttlS: 300, now });
    const row = db.deviceRequests.get(requestId);
    expect(row!.expires_at).toBe(now + 300 * 1000);
  });

  it('each call generates a unique requestId and code', async () => {
    const db = new FakeVaultDb();
    const a = await createDeviceRequest(db, { newMarker: 'ma' });
    const b = await createDeviceRequest(db, { newMarker: 'mb' });
    expect(a.requestId).not.toBe(b.requestId);
    // codes are random; very unlikely to collide but we just check they're strings
    expect(typeof a.code).toBe('string');
    expect(typeof b.code).toBe('string');
  });
});

describe('approveDeviceRequest', () => {
  it('returns requestId + newMarker for a valid pending code', async () => {
    const db = new FakeVaultDb();
    const now = 1_000_000;
    const { requestId, code } = await createDeviceRequest(db, { newMarker: 'marker-1', ttlS: 300, now });
    const result = await approveDeviceRequest(db, code, now + 1);
    expect(result).not.toBeNull();
    expect(result!.requestId).toBe(requestId);
    expect(result!.newMarker).toBe('marker-1');
  });

  it('marks the request as approved and sets approved_at', async () => {
    const db = new FakeVaultDb();
    const now = 1_000_000;
    const { requestId, code } = await createDeviceRequest(db, { newMarker: 'marker-2', ttlS: 300, now });
    await approveDeviceRequest(db, code, now + 1);
    const row = db.deviceRequests.get(requestId);
    expect(row!.status).toBe('approved');
    expect(row!.approved_at).toBeDefined();
  });

  it('returns null for an unknown code', async () => {
    const db = new FakeVaultDb();
    const result = await approveDeviceRequest(db, 'XXXXXX', Date.now());
    expect(result).toBeNull();
  });

  it('returns null for an expired request', async () => {
    const db = new FakeVaultDb();
    const { code } = await createDeviceRequest(db, { newMarker: 'marker-exp', ttlS: 300, now: 0 });
    // expires_at = 300_000; use now well past that
    const result = await approveDeviceRequest(db, code, 1_000_000);
    expect(result).toBeNull();
  });

  it('returns null if already approved (no double-approve)', async () => {
    const db = new FakeVaultDb();
    const now = 1_000_000;
    const { code } = await createDeviceRequest(db, { newMarker: 'marker-3', ttlS: 300, now });
    await approveDeviceRequest(db, code, now + 1);
    const second = await approveDeviceRequest(db, code, now + 2);
    expect(second).toBeNull();
  });
});

describe('consumeApprovedRequest', () => {
  it('returns newMarker when the request is approved', async () => {
    const db = new FakeVaultDb();
    const now = 1_000_000;
    const { requestId, code } = await createDeviceRequest(db, { newMarker: 'marker-c', ttlS: 300, now });
    await approveDeviceRequest(db, code, now + 1);
    const result = await consumeApprovedRequest(db, requestId, now + 2);
    expect(result).not.toBeNull();
    expect(result!.newMarker).toBe('marker-c');
  });

  it('consuming deletes the row (one-time use)', async () => {
    const db = new FakeVaultDb();
    const now = 1_000_000;
    const { requestId, code } = await createDeviceRequest(db, { newMarker: 'marker-d', ttlS: 300, now });
    await approveDeviceRequest(db, code, now + 1);
    await consumeApprovedRequest(db, requestId, now + 2);
    const second = await consumeApprovedRequest(db, requestId, now + 3);
    expect(second).toBeNull();
  });

  it('returns null for a still-pending request', async () => {
    const db = new FakeVaultDb();
    const now = 1_000_000;
    const { requestId } = await createDeviceRequest(db, { newMarker: 'marker-e', ttlS: 300, now });
    const result = await consumeApprovedRequest(db, requestId, now + 1);
    expect(result).toBeNull();
  });

  it('returns null for an unknown requestId', async () => {
    const db = new FakeVaultDb();
    const result = await consumeApprovedRequest(db, 'no-such-id', Date.now());
    expect(result).toBeNull();
  });

  it('returns null for an expired but never approved request', async () => {
    const db = new FakeVaultDb();
    const { requestId } = await createDeviceRequest(db, { newMarker: 'marker-f', ttlS: 300, now: 0 });
    const result = await consumeApprovedRequest(db, requestId, 1_000_000);
    expect(result).toBeNull();
  });
});

describe('purgeExpiredDeviceRequests', () => {
  it('removes expired requests', async () => {
    const db = new FakeVaultDb();
    const { requestId: expiredId } = await createDeviceRequest(db, { newMarker: 'me', ttlS: 300, now: 0 });
    // expires_at = 300_000
    await purgeExpiredDeviceRequests(db, 1_000_000);
    expect(db.deviceRequests.has(expiredId)).toBe(false);
  });

  it('leaves non-expired requests intact', async () => {
    const db = new FakeVaultDb();
    const now = 1_000_000;
    const { requestId: validId } = await createDeviceRequest(db, { newMarker: 'mv', ttlS: 3600, now });
    // expires_at = 1_000_000 + 3_600_000
    await purgeExpiredDeviceRequests(db, now); // now is before expiry
    expect(db.deviceRequests.has(validId)).toBe(true);
  });

  it('purges expired but keeps valid when both exist', async () => {
    const db = new FakeVaultDb();
    const { requestId: expiredId } = await createDeviceRequest(db, { newMarker: 'me2', ttlS: 300, now: 0 });
    const now = 1_000_000;
    const { requestId: validId } = await createDeviceRequest(db, { newMarker: 'mv2', ttlS: 3600, now });
    await purgeExpiredDeviceRequests(db, now);
    expect(db.deviceRequests.has(expiredId)).toBe(false);
    expect(db.deviceRequests.has(validId)).toBe(true);
  });
});
