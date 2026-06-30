import { describe, expect, it } from 'vitest';
import { isOwnerRequest, ownerCookieName, signOwnerMarker, verifyOwnerMarker } from './owner-marker';

const SECRET = 'test-owner-secret';

function reqWithCookie(value: string): Request {
  return new Request('https://app.shippie.app/__shippie/analytics', {
    headers: { cookie: value },
  });
}

describe('owner-marker', () => {
  it('signs and verifies a roundtrip marker', async () => {
    const token = await signOwnerMarker('user-123', SECRET);
    expect(await verifyOwnerMarker(token, SECRET)).toEqual({ sub: 'user-123' });
  });

  it('rejects a marker signed with a different secret', async () => {
    const token = await signOwnerMarker('user-123', SECRET);
    expect(await verifyOwnerMarker(token, 'other-secret')).toBeNull();
  });

  it('rejects a tampered token', async () => {
    const token = await signOwnerMarker('user-123', SECRET);
    expect(await verifyOwnerMarker(token + 'x', SECRET)).toBeNull();
  });

  it('uses the __Secure- prefix only in production', () => {
    expect(ownerCookieName(true)).toBe('__Secure-shippie_owner');
    expect(ownerCookieName(false)).toBe('shippie_owner');
  });

  it('isOwnerRequest is true for a valid prod-named cookie', async () => {
    const token = await signOwnerMarker('u1', SECRET);
    const req = reqWithCookie(`other=1; __Secure-shippie_owner=${token}; x=2`);
    expect(await isOwnerRequest(req, SECRET)).toBe(true);
  });

  it('isOwnerRequest is true for a valid dev-named cookie', async () => {
    const token = await signOwnerMarker('u1', SECRET);
    expect(await isOwnerRequest(reqWithCookie(`shippie_owner=${token}`), SECRET)).toBe(true);
  });

  it('isOwnerRequest fails closed without a secret', async () => {
    const token = await signOwnerMarker('u1', SECRET);
    expect(await isOwnerRequest(reqWithCookie(`shippie_owner=${token}`), undefined)).toBe(false);
  });

  it('isOwnerRequest is false with no cookie or a junk cookie', async () => {
    const noCookie = new Request('https://app.shippie.app/');
    expect(await isOwnerRequest(noCookie, SECRET)).toBe(false);
    expect(await isOwnerRequest(reqWithCookie('shippie_owner=not-a-jwt'), SECRET)).toBe(false);
  });
});
