/**
 * RED→GREEN TDD for the shared sha256Hex helper.
 * Run: bun run test (vitest) from apps/platform
 */
import { describe, it, expect } from 'vitest';
import { sha256Hex } from './sha256';

// Reference vector from NIST FIPS 180-4:
// SHA-256("abc") = ba7816bf 8f01cfea 414140de 5dae2223 b00361a3 96177a9c b410ff61 f20015ad
const ABC_HASH = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';

describe('sha256Hex', () => {
  it('produces the correct SHA-256 hex for "abc" (string input)', async () => {
    expect(await sha256Hex('abc')).toBe(ABC_HASH);
  });

  it('output is lowercase hex', async () => {
    const result = await sha256Hex('abc');
    expect(result).toMatch(/^[0-9a-f]+$/);
  });

  it('produces the same result for equivalent Uint8Array input', async () => {
    const bytes = new TextEncoder().encode('abc');
    expect(await sha256Hex(bytes)).toBe(ABC_HASH);
  });

  it('produces the same result for equivalent ArrayBuffer input', async () => {
    const enc = new TextEncoder().encode('abc');
    const buf = enc.buffer.slice(enc.byteOffset, enc.byteOffset + enc.byteLength);
    expect(await sha256Hex(buf)).toBe(ABC_HASH);
  });

  it('output is always 64 hex characters (256 bits)', async () => {
    expect((await sha256Hex('')).length).toBe(64);
    expect((await sha256Hex('abc')).length).toBe(64);
    expect((await sha256Hex('hello world')).length).toBe(64);
  });
});
