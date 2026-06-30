import { describe, expect, it } from 'vitest';
import { storeTransfer, consumeTransfer, purgeExpiredTransfers, isValidEnvelope, type TransferEnvelope } from './transfer';
import { FakeVaultDb } from './test-helpers';

describe('storeTransfer / consumeTransfer', () => {
  it('store then consume returns the envelope', async () => {
    const db = new FakeVaultDb();
    const envelope: TransferEnvelope = { v: 1, iv: 'aabbcc', ct: 'ddeeff' };
    const id = await storeTransfer(db, envelope);
    expect(id).toMatch(/^[0-9a-f]{24}$/);
    const result = await consumeTransfer(db, id);
    expect(result).toEqual(envelope);
  });

  it('a second consume returns null (one-time)', async () => {
    const db = new FakeVaultDb();
    const envelope: TransferEnvelope = { v: 1, iv: 'iv1', ct: 'ct1' };
    const id = await storeTransfer(db, envelope);
    await consumeTransfer(db, id);
    const second = await consumeTransfer(db, id);
    expect(second).toBeNull();
  });

  it('consume of unknown id returns null', async () => {
    const db = new FakeVaultDb();
    const result = await consumeTransfer(db, 'deadbeefdeadbeefdeadbeef');
    expect(result).toBeNull();
  });

  it('expired transfer returns null', async () => {
    const db = new FakeVaultDb();
    const envelope: TransferEnvelope = { v: 1, iv: 'iv', ct: 'ct' };
    const id = await storeTransfer(db, envelope, 300, 0);
    const result = await consumeTransfer(db, id, Date.now());
    expect(result).toBeNull();
  });

  it('concurrent double-redeem gives exactly one caller the envelope', async () => {
    const db = new FakeVaultDb();
    const envelope: TransferEnvelope = { v: 1, iv: 'iv', ct: 'ct' };
    const id = await storeTransfer(db, envelope);
    const [r1, r2] = await Promise.all([consumeTransfer(db, id), consumeTransfer(db, id)]);
    const nonNulls = [r1, r2].filter(Boolean);
    expect(nonNulls).toHaveLength(1);
    expect(nonNulls[0]).toEqual(envelope);
  });

  it('purgeExpiredTransfers removes only expired rows', async () => {
    const db = new FakeVaultDb();
    const env: TransferEnvelope = { v: 1, iv: 'x', ct: 'y' };
    const expiredId = await storeTransfer(db, env, 300, 0);
    const validId = await storeTransfer(db, env, 3600);
    await purgeExpiredTransfers(db, 1_000_000);
    expect(await consumeTransfer(db, expiredId, 1_000_000)).toBeNull();
    expect(await consumeTransfer(db, validId)).toEqual(env);
  });
});

describe('isValidEnvelope', () => {
  it('accepts a well-formed envelope', () => {
    expect(isValidEnvelope({ v: 1, iv: 'abc', ct: 'def' })).toBe(true);
  });

  it('rejects null', () => {
    expect(isValidEnvelope(null)).toBe(false);
  });

  it('rejects wrong v', () => {
    expect(isValidEnvelope({ v: 2, iv: 'a', ct: 'b' })).toBe(false);
  });

  it('rejects empty iv', () => {
    expect(isValidEnvelope({ v: 1, iv: '', ct: 'x' })).toBe(false);
  });

  it('rejects empty ct', () => {
    expect(isValidEnvelope({ v: 1, iv: 'x', ct: '' })).toBe(false);
  });

  it('rejects missing fields', () => {
    expect(isValidEnvelope({ v: 1, iv: 'x' })).toBe(false);
    expect(isValidEnvelope({ v: 1, ct: 'x' })).toBe(false);
    expect(isValidEnvelope({})).toBe(false);
  });

  it('rejects non-string iv or ct', () => {
    expect(isValidEnvelope({ v: 1, iv: 123, ct: 'x' })).toBe(false);
    expect(isValidEnvelope({ v: 1, iv: 'x', ct: null })).toBe(false);
  });
});
