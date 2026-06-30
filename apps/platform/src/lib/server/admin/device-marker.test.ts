import { describe, expect, it } from 'vitest';
import {
  signDeviceMarker,
  verifyDeviceMarker,
  deviceCookieName,
  DEVICE_TTL_SECONDS,
} from './device-marker';

const SECRET = 'test-auth-secret-32chars-minimum!!';
const USER_ID = 'user-abc-123';
const VERSION = 1;

describe('device-marker', () => {
  it('sign then verify returns uid and version', async () => {
    const token = await signDeviceMarker(USER_ID, VERSION, SECRET);
    const result = await verifyDeviceMarker(token, SECRET);
    expect(result).toEqual({ uid: USER_ID, v: VERSION });
  });

  it('wrong secret returns null', async () => {
    const token = await signDeviceMarker(USER_ID, VERSION, SECRET);
    expect(await verifyDeviceMarker(token, 'wrong-secret')).toBeNull();
  });

  it('tampered payload returns null', async () => {
    const token = await signDeviceMarker(USER_ID, VERSION, SECRET);
    const tampered = token.slice(0, -4) + 'XXXX';
    expect(await verifyDeviceMarker(tampered, SECRET)).toBeNull();
  });

  it('expired token returns null', async () => {
    const past = Math.floor(Date.now() / 1000) - DEVICE_TTL_SECONDS - 1;
    const token = await signDeviceMarker(USER_ID, VERSION, SECRET, past);
    expect(await verifyDeviceMarker(token, SECRET)).toBeNull();
  });

  it('version mismatch is visible in payload', async () => {
    const token = await signDeviceMarker(USER_ID, 2, SECRET);
    const result = await verifyDeviceMarker(token, SECRET);
    expect(result?.v).toBe(2);
  });

  it('cookie name uses __Secure- prefix in prod, plain in dev', () => {
    expect(deviceCookieName(true)).toBe('__Secure-shippie_device_verified');
    expect(deviceCookieName(false)).toBe('shippie_device_verified');
  });
});
