import { describe, expect, it } from 'bun:test';
import { encodeIdentityBackup, decodeIdentityBackup, encodeEnvelopeMkBackup, decodeEnvelopeMkBackup } from './envelope';
import { decodeIdentityBackup as localDbDecode, decodeEnvelopeMkBackup as localDbDecodeMk } from '@shippie/local-db';

const key = () => crypto.getRandomValues(new Uint8Array(32));

describe('vault envelope (v2)', () => {
  it('round-trips', async () => {
    const k = key();
    const data = new TextEncoder().encode('{"trips":[1,2,3]}');
    expect(await decodeIdentityBackup(await encodeIdentityBackup(data, 'wayfarer', k), 'wayfarer', k)).toEqual(data);
  });
  it('rejects wrong key / app / tamper', async () => {
    const k = key();
    const env = await encodeIdentityBackup(new TextEncoder().encode('x'), 'wayfarer', k);
    await expect(decodeIdentityBackup(env, 'wayfarer', key())).rejects.toThrow();
    await expect(decodeIdentityBackup(env, 'cannon', k)).rejects.toThrow();
    const t = env.slice();
    t[t.length - 1] = (t[t.length - 1] ?? 0) ^ 0xff;
    await expect(decodeIdentityBackup(t, 'wayfarer', k)).rejects.toThrow();
  });
  it('is byte-compatible with @shippie/local-db (cross-decode)', async () => {
    const k = key();
    const data = new TextEncoder().encode('cross-compat payload');
    const env = await encodeIdentityBackup(data, 'wayfarer', k);
    expect(await localDbDecode(env, 'wayfarer', k)).toEqual(data);
  });
});

function randomMK() { return crypto.getRandomValues(new Uint8Array(32)); }

describe('vault envelope (v3 — envelope-mk)', () => {
  it('round-trips with master key', async () => {
    const mk = randomMK();
    const data = new TextEncoder().encode('{"mk":true}');
    const enc = await encodeEnvelopeMkBackup(data, 'wayfarer', mk);
    expect(await decodeEnvelopeMkBackup(enc, 'wayfarer', mk)).toEqual(data);
  });

  it('rejects wrong MK', async () => {
    const mk = randomMK();
    const enc = await encodeEnvelopeMkBackup(new TextEncoder().encode('x'), 'wayfarer', mk);
    await expect(decodeEnvelopeMkBackup(enc, 'wayfarer', randomMK())).rejects.toThrow();
  });

  it('rejects wrong app slug (AAD mismatch)', async () => {
    const mk = randomMK();
    const enc = await encodeEnvelopeMkBackup(new TextEncoder().encode('x'), 'wayfarer', mk);
    await expect(decodeEnvelopeMkBackup(enc, 'cannon', mk)).rejects.toThrow();
  });

  it('tamper → throws', async () => {
    const mk = randomMK();
    const enc = await encodeEnvelopeMkBackup(new TextEncoder().encode('hello'), 'wayfarer', mk);
    const t = enc.slice();
    t[t.length - 1] = (t[t.length - 1] ?? 0) ^ 0xff;
    await expect(decodeEnvelopeMkBackup(t, 'wayfarer', mk)).rejects.toThrow();
  });

  it('v3 is byte-compatible with @shippie/local-db (cross-decode)', async () => {
    const mk = randomMK();
    const data = new TextEncoder().encode('cross-compat-v3');
    const enc = await encodeEnvelopeMkBackup(data, 'wayfarer', mk);
    expect(await localDbDecodeMk(enc, 'wayfarer', mk)).toEqual(data);
  });

  it('v2 reader still works (legacy compat)', async () => {
    // Regression: v3 additions must not break existing v2 decode
    const k = key();
    const data = new TextEncoder().encode('legacy-v2');
    const enc = await encodeIdentityBackup(data, 'wayfarer', k);
    expect(await decodeIdentityBackup(enc, 'wayfarer', k)).toEqual(data);
  });
});
