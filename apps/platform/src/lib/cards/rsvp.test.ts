import { describe, expect, test, vi } from 'vitest';
import {
  rsvpsToCsv,
  submitRsvp,
  summariseRsvps,
  type CollectionSubmission,
  type Rsvp,
  type RsvpRow,
} from './rsvp';

const ENDPOINT = 'https://wedding.example';
const ID = 'coll_abc';
const RSVP: Rsvp = { name: 'Sarah', attending: 'accept', dietary: 'none', message: 'Can’t wait' };

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

const noSleep = vi.fn(async () => {});

describe('submitRsvp', () => {
  test('posts { blob: JSON.stringify(rsvp) } to the collection endpoint', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(201, { ok: true, receiptId: 'r_1' }));

    const result = await submitRsvp(ENDPOINT, ID, RSVP, { fetchImpl, sleepImpl: noSleep });

    expect(result).toEqual({ ok: true, receiptId: 'r_1' });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`${ENDPOINT}/api/collections/${ID}`);
    expect(init?.method).toBe('POST');
    const sent = JSON.parse(init?.body as string);
    expect(sent).toEqual({ blob: JSON.stringify(RSVP) });
    expect(JSON.parse(sent.blob)).toEqual(RSVP);
  });

  test('retries on network error then succeeds', async () => {
    const fetchImpl = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(jsonResponse(201, { ok: true, receiptId: 'r_2' }));

    const result = await submitRsvp(ENDPOINT, ID, RSVP, {
      fetchImpl,
      sleepImpl: noSleep,
      backoffMs: 10,
    });

    expect(result).toEqual({ ok: true, receiptId: 'r_2' });
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    // Two backoff waits before the two retries.
    expect(noSleep).toHaveBeenCalled();
  });

  test('retries on 5xx then succeeds', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(503, { error: 'busy' }))
      .mockResolvedValueOnce(jsonResponse(201, { ok: true, receiptId: 'r_3' }));

    const result = await submitRsvp(ENDPOINT, ID, RSVP, { fetchImpl, sleepImpl: noSleep });

    expect(result).toEqual({ ok: true, receiptId: 'r_3' });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  test('permanent network failure after N retries surfaces clearly', async () => {
    const fetchImpl = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));

    const result = await submitRsvp(ENDPOINT, ID, RSVP, {
      fetchImpl,
      retries: 2,
      sleepImpl: noSleep,
    });

    // 1 initial + 2 retries = 3 attempts.
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.kind).toBe('network');
      expect(result.message).toBeTruthy();
    }
  });

  test('410 (window closed) does not retry and returns a closed failure', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(410, { error: 'closed' }));

    const result = await submitRsvp(ENDPOINT, ID, RSVP, { fetchImpl, sleepImpl: noSleep });

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.kind).toBe('closed');
      expect(result.status).toBe(410);
    }
  });

  test('non-retryable 4xx (e.g. oversized 413) does not retry and returns rejected', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(413, { error: 'too big' }));

    const result = await submitRsvp(ENDPOINT, ID, RSVP, { fetchImpl, sleepImpl: noSleep });

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.kind).toBe('rejected');
      expect(result.status).toBe(413);
    }
  });
});

describe('summariseRsvps', () => {
  const sub = (id: string, rsvp: unknown): CollectionSubmission => ({
    id,
    blob: typeof rsvp === 'string' ? rsvp : JSON.stringify(rsvp),
    createdAt: '2026-06-17T00:00:00Z',
  });

  test('counts confirmed / declined / awaiting and returns rows', () => {
    const summary = summariseRsvps([
      sub('1', { name: 'Sarah', attending: 'accept', dietary: 'veg', message: 'Yay' }),
      sub('2', { name: 'Tom', attending: 'decline', message: 'Sorry' }),
      sub('3', { name: 'Ada', attending: 'accept' }),
      sub('4', 'not-json{'), // corrupt blob -> awaiting
      sub('5', { name: 'Mystery', attending: 'maybe' }), // unknown attending -> awaiting
    ]);

    expect(summary.confirmed).toBe(2);
    expect(summary.declined).toBe(1);
    expect(summary.awaiting).toBe(2);
    // Corrupt blob produces no row; the other four parse into rows.
    expect(summary.rows).toHaveLength(4);
    expect(summary.rows[0]).toEqual({
      name: 'Sarah',
      attending: 'accept',
      dietary: 'veg',
      message: 'Yay',
    });
    expect(summary.rows.find((r) => r.name === 'Mystery')?.attending).toBe('unknown');
  });

  test('handles empty input', () => {
    expect(summariseRsvps([])).toEqual({ confirmed: 0, declined: 0, awaiting: 0, rows: [] });
  });
});

describe('rsvpsToCsv', () => {
  const row = (over: Partial<RsvpRow>): RsvpRow => ({
    name: 'Name',
    attending: 'accept',
    dietary: '',
    message: '',
    ...over,
  });

  test('emits a header and maps attending to a label', () => {
    const csv = rsvpsToCsv([
      row({ name: 'Sarah', attending: 'accept', dietary: 'Vegan' }),
      row({ name: 'Tom', attending: 'decline', dietary: '' }),
      row({ name: 'Ada', attending: 'unknown', dietary: '' }),
    ]);
    const lines = csv.split('\r\n');
    expect(lines[0]).toBe('Name,Attending,Dietary');
    expect(lines[1]).toBe('Sarah,Attending,Vegan');
    expect(lines[2]).toBe('Tom,Not attending,');
    expect(lines[3]).toBe('Ada,Awaiting,');
  });

  test('escapes commas, quotes and newlines in fields', () => {
    const csv = rsvpsToCsv([
      row({ name: 'Smith, John', dietary: 'Nut allergy, "severe"' }),
      row({ name: 'Line\nBreak', dietary: 'gluten-free\nand dairy-free' }),
    ]);
    const lines = csv.split('\r\n');
    // Comma + embedded quotes -> wrapped & quotes doubled.
    expect(lines[1]).toBe('"Smith, John",Attending,"Nut allergy, ""severe"""');
    // Newline inside a field -> field is quoted (the raw \n stays inside).
    expect(lines[2]).toBe('"Line\nBreak",Attending,"gluten-free\nand dairy-free"');
  });

  test('header-only CSV for no rows', () => {
    expect(rsvpsToCsv([])).toBe('Name,Attending,Dietary');
  });
});
