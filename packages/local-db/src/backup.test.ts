import { describe, expect, test } from 'bun:test';
import { SHIPPIE_BACKUP_MAGIC } from '@shippie/local-runtime-contract';
import {
  decodeEncryptedBackup,
  encodeEncryptedBackup,
  unpackBackup,
  encodeIdentityBackup,
  decodeIdentityBackup,
  encodeEnvelopeMkBackup,
  decodeEnvelopeMkBackup,
} from './backup.ts';
import { encodeEnvelopeMkBackup as vaultEncodeMk } from '../../vault/src/envelope.ts';

describe('@shippie/local-db v2 identity backup', () => {
  const key = () => crypto.getRandomValues(new Uint8Array(32));
  test('v2 identity envelope round-trips', async () => {
    const k = key();
    const data = new TextEncoder().encode('{"trips":[{"id":"t1"}]}');
    const env = await encodeIdentityBackup(data, 'wayfarer', k);
    expect(await decodeIdentityBackup(env, 'wayfarer', k)).toEqual(data);
  });
  test('v2 rejects wrong app slug (AAD binding)', async () => {
    const k = key();
    const env = await encodeIdentityBackup(new TextEncoder().encode('x'), 'wayfarer', k);
    await expect(decodeIdentityBackup(env, 'cannon', k)).rejects.toThrow();
  });
  test('v2 rejects wrong key', async () => {
    const env = await encodeIdentityBackup(new TextEncoder().encode('x'), 'wayfarer', key());
    await expect(decodeIdentityBackup(env, 'wayfarer', key())).rejects.toThrow();
  });
  test('v2 detects tamper', async () => {
    const k = key();
    const env = await encodeIdentityBackup(new TextEncoder().encode('hello'), 'wayfarer', k);
    env[env.length - 1] = (env[env.length - 1] ?? 0) ^ 0xff;
    await expect(decodeIdentityBackup(env, 'wayfarer', k)).rejects.toThrow();
  });
});

describe('@shippie/local-db backup format', () => {
  test('packs and decrypts encrypted shippiebak payloads', async () => {
    const plaintext = new TextEncoder().encode(JSON.stringify({ hello: 'world' }));
    const encoded = await encodeEncryptedBackup({
      appId: 'app-1',
      schemaVersion: 2,
      tables: ['recipes'],
      plaintext,
      passphrase: 'correct horse battery staple',
    });

    expect(encoded.blob.type).toBe('application/vnd.shippie.backup');
    expect(encoded.header.appId).toBe('app-1');
    expect(encoded.header.tables).toEqual(['recipes']);

    const unpacked = await unpackBackup(encoded.blob);
    expect(unpacked.header.appId).toBe('app-1');
    expect(unpacked.header.schemaVersion).toBe(2);

    const decoded = await decodeEncryptedBackup(encoded.blob, 'correct horse battery staple');
    expect(new TextDecoder().decode(decoded.plaintext)).toBe('{"hello":"world"}');
  });

  test('rejects non-shippie backups', async () => {
    const blob = new Blob([new TextEncoder().encode('NOT' + SHIPPIE_BACKUP_MAGIC)]);
    try {
      await unpackBackup(blob);
      throw new Error('expected unpackBackup to fail');
    } catch (err) {
      expect((err as Error).message).toContain('Invalid Shippie backup');
    }
  });
});

describe('local-db envelope v3 (envelope-mk)', () => {
  test('round-trips v3', async () => {
    const mk = crypto.getRandomValues(new Uint8Array(32));
    const data = new TextEncoder().encode('{"v3":1}');
    expect(await decodeEnvelopeMkBackup(await encodeEnvelopeMkBackup(data, 'wayfarer', mk), 'wayfarer', mk)).toEqual(data);
  });

  test('rejects wrong MK', async () => {
    const mk = crypto.getRandomValues(new Uint8Array(32));
    const enc = await encodeEnvelopeMkBackup(new TextEncoder().encode('x'), 'wayfarer', mk);
    await expect(decodeEnvelopeMkBackup(enc, 'wayfarer', crypto.getRandomValues(new Uint8Array(32)))).rejects.toThrow();
  });

  test('rejects wrong app slug (AAD binding)', async () => {
    const mk = crypto.getRandomValues(new Uint8Array(32));
    const enc = await encodeEnvelopeMkBackup(new TextEncoder().encode('x'), 'wayfarer', mk);
    await expect(decodeEnvelopeMkBackup(enc, 'cannon', mk)).rejects.toThrow();
  });

  test('detects tamper', async () => {
    const mk = crypto.getRandomValues(new Uint8Array(32));
    const enc = await encodeEnvelopeMkBackup(new TextEncoder().encode('hello'), 'wayfarer', mk);
    enc[enc.length - 1] = (enc[enc.length - 1] ?? 0) ^ 0xff;
    await expect(decodeEnvelopeMkBackup(enc, 'wayfarer', mk)).rejects.toThrow();
  });

  test('cross-decodes vault v3 (vault→local-db)', async () => {
    const mk = crypto.getRandomValues(new Uint8Array(32));
    const data = new TextEncoder().encode('vault-encoded-v3');
    const enc = await vaultEncodeMk(data, 'wayfarer', mk);
    expect(await decodeEnvelopeMkBackup(enc, 'wayfarer', mk)).toEqual(data);
  });
});
