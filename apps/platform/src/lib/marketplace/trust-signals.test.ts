import { describe, expect, test } from 'vitest';
import { buildTrustStrip, type TrustStripInput } from './trust-signals';

const base: TrustStripInput = {
  trustCard: {
    privacyGrade: 'Local',
    dataLocation: 'On this device by default',
    externalDomains: [],
  },
  maker: { name: 'Ada Lovelace', verified: true },
  signed: true,
  offlineReady: true,
  isRemix: false,
  remixLabel: '',
  visibility: 'public',
};

describe('buildTrustStrip', () => {
  test('local, no external, verified maker → all-green core strip', () => {
    const { strip } = buildTrustStrip(base);
    expect(strip).toHaveLength(3);
    expect(strip[0]).toEqual({ label: 'On device', state: 'live' });
    expect(strip[1]).toEqual({ label: 'No external connections', state: 'live' });
    expect(strip[2]).toEqual({ label: 'Verified maker', state: 'live' });
  });

  test('signed + offline produce credential chips', () => {
    const { credentials } = buildTrustStrip(base);
    const labels = credentials.map((c) => c.label);
    expect(labels).toContain('Signed');
    expect(labels).toContain('Works offline');
    expect(credentials.find((c) => c.label === 'Signed')?.kind).toBe('sealed');
  });

  test('external app → connections + data flagged, unverified maker shown by name', () => {
    const { strip } = buildTrustStrip({
      ...base,
      trustCard: {
        privacyGrade: 'Review',
        dataLocation: 'On this device by default',
        externalDomains: [
          { domain: 'api.example.com' },
          { domain: 'cdn.example.com' },
        ],
      },
      maker: { name: 'Indie Dev', verified: false },
      signed: false,
    });
    expect(strip[0].state).toBe('expiring');
    expect(strip[1]).toEqual({ label: '2 external connections', state: 'expiring' });
    expect(strip[2]).toEqual({ label: 'Indie Dev', state: 'neutral' });
  });

  test('single external connection is singular', () => {
    const { strip } = buildTrustStrip({
      ...base,
      trustCard: {
        privacyGrade: 'Review',
        dataLocation: 'x',
        externalDomains: [{ domain: 'api.example.com' }],
      },
    });
    expect(strip[1].label).toBe('1 external connection');
  });

  test('no trust card → core signals read "Not scanned yet" (neutral)', () => {
    const { strip } = buildTrustStrip({ ...base, trustCard: null });
    expect(strip[0]).toEqual({ label: 'Not scanned yet', state: 'neutral' });
    expect(strip[1]).toEqual({ label: 'Not scanned yet', state: 'neutral' });
  });

  test('private app adds a Private credential chip', () => {
    const { credentials } = buildTrustStrip({ ...base, visibility: 'private' });
    expect(credentials.find((c) => c.label === 'Private')?.kind).toBe('expiring');
  });

  test('remix adds a remix credential with its label', () => {
    const { credentials } = buildTrustStrip({
      ...base,
      isRemix: true,
      remixLabel: 'Remix of Glow',
    });
    expect(credentials.find((c) => c.label === 'Remix of Glow')?.kind).toBe('neutral');
  });

  test('not signed / not offline / public / not remix → no spurious credentials', () => {
    const { credentials } = buildTrustStrip({
      ...base,
      signed: false,
      offlineReady: false,
    });
    expect(credentials).toHaveLength(0);
  });
});
