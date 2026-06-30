// src/lib/drops/collect-create.test.ts
import { describe, it, expect } from 'vitest';
import { buildReadLink, buildBoardLink, encodeKeyParam, decodeKeyParam } from './collect-create';

describe('collect-create board invite-link', () => {
  it('round-trips the group private key + read token through the /b/<id> fragment', () => {
    const jwk = { kty: 'EC', crv: 'P-256', x: 'a', y: 'b', d: 'c' } as JsonWebKey;
    const link = buildBoardLink({ origin: 'https://shippie.app', dropId: 'drp-1', readToken: 'shpc_xyz', privateKeyJwk: jwk });
    expect(link.startsWith('https://shippie.app/b/drp-1#')).toBe(true);
    const frag = link.split('#')[1];
    const params = new URLSearchParams(frag);
    expect(params.get('rt')).toBe('shpc_xyz');
    expect(decodeKeyParam(params.get('k')!)).toEqual(jwk);
  });
});

describe('collect-create read-link', () => {
  it('round-trips the private key + read token through the URL fragment', () => {
    const jwk = { kty: 'EC', crv: 'P-256', x: 'a', y: 'b', d: 'c' } as JsonWebKey;
    const link = buildReadLink({ origin: 'https://shippie.app', dropId: 'drp-1', readToken: 'shpc_xyz', privateKeyJwk: jwk });
    expect(link.startsWith('https://shippie.app/you/drops/drp-1#')).toBe(true);
    const frag = link.split('#')[1];
    const params = new URLSearchParams(frag);
    expect(params.get('rt')).toBe('shpc_xyz');
    expect(decodeKeyParam(params.get('k')!)).toEqual(jwk);
  });
  it('encodeKeyParam is URL-safe (no +,/,=)', () => {
    const enc = encodeKeyParam({ kty: 'EC', d: 'some+/=value' } as JsonWebKey);
    expect(/[+/=]/.test(enc)).toBe(false);
  });
});
