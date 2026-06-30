import { describe, expect, it } from 'bun:test';
import {
  scalarToP256Jwk,
  importEcdsaPrivate,
  importEcdsaPublicRaw,
  importEcdhPrivate,
  importEcdhPublicRaw,
} from './p256';
import { b64url } from './crypto-utils';

describe('p256', () => {
  it('same scalar → same key (deterministic)', () => {
    const s = new Uint8Array(32).fill(7);
    const a = scalarToP256Jwk(s);
    const b = scalarToP256Jwk(s);
    expect(b64url(a.publicRaw)).toBe(b64url(b.publicRaw));
    expect(a.jwk.x).toBe(b.jwk.x);
  });
  it('different scalar → different key', () => {
    const a = scalarToP256Jwk(new Uint8Array(32).fill(1));
    const b = scalarToP256Jwk(new Uint8Array(32).fill(2));
    expect(b64url(a.publicRaw)).not.toBe(b64url(b.publicRaw));
  });
  it('ECDSA sign/verify round-trips through Web Crypto', async () => {
    const { jwk, publicRaw } = scalarToP256Jwk(new Uint8Array(32).fill(9));
    const priv = await importEcdsaPrivate(jwk);
    const pub = await importEcdsaPublicRaw(publicRaw);
    const msg = new TextEncoder().encode('hello vault');
    const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, priv, msg));
    expect(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pub, sig, msg)).toBe(true);
    // tamper → reject
    const bad = new Uint8Array(msg);
    bad[0] = (bad[0] ?? 0) ^ 1;
    expect(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pub, sig, bad)).toBe(false);
  });
  it('ECDH derives the same shared secret both directions', async () => {
    const A = scalarToP256Jwk(new Uint8Array(32).fill(3));
    const B = scalarToP256Jwk(new Uint8Array(32).fill(4));
    const aPriv = await importEcdhPrivate(A.jwk);
    const bPub = await importEcdhPublicRaw(B.publicRaw);
    const bPriv = await importEcdhPrivate(B.jwk);
    const aPub = await importEcdhPublicRaw(A.publicRaw);
    const s1 = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: bPub }, aPriv, 256));
    const s2 = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: aPub }, bPriv, 256));
    expect(b64url(s1)).toBe(b64url(s2));
  });
});
