import { describe, expect, test } from 'vitest';
import { GET, POST } from './+server';
import { fakeCannonDb, type HandleRec } from '$lib/server/cannon/fake-d1';

const ANON = 'a1b2c3d4-e5f6-7890-abcd-ef1234567890';
const OTHER = 'ffffffff-1111-2222-3333-444444444444';

function eventFor({
  method = 'GET',
  url = 'https://shippie.app/api/cannon/handle',
  body,
  db = fakeCannonDb(),
}: {
  method?: string;
  url?: string;
  body?: unknown;
  db?: ReturnType<typeof fakeCannonDb>;
} = {}) {
  return {
    request: new Request(url, {
      method,
      body: body == null ? undefined : JSON.stringify(body),
      headers: body == null ? undefined : { 'content-type': 'application/json' },
    }),
    url: new URL(url),
    platform: { env: { DB: db } },
  } as unknown as Parameters<typeof GET>[0] & Parameters<typeof POST>[0];
}

function held(handle: string, anon = OTHER): HandleRec {
  return { anon_key: anon, handle, handle_lower: handle.toLowerCase(), created_at: 1, updated_at: 1 };
}

describe('/api/cannon/handle', () => {
  test('GET reports a free name as available', async () => {
    const res = await GET(eventFor({ url: 'https://shippie.app/api/cannon/handle?handle=Gooner%20Pete' }));
    expect(((await res.json()) as { available: boolean }).available).toBe(true);
  });

  test('GET reports a taken name as unavailable', async () => {
    const db = fakeCannonDb({ handles: [held('Gooner Pete')] });
    const res = await GET(eventFor({ db, url: 'https://shippie.app/api/cannon/handle?handle=gooner%20pete' }));
    expect(((await res.json()) as { available: boolean }).available).toBe(false);
  });

  test('GET treats the asker re-checking their own name as available', async () => {
    const db = fakeCannonDb({ handles: [held('Gooner Pete', ANON)] });
    const res = await GET(eventFor({ db, url: `https://shippie.app/api/cannon/handle?handle=Gooner%20Pete&anonKey=${ANON}` }));
    expect(((await res.json()) as { available: boolean }).available).toBe(true);
  });

  test('GET returns the name a key has claimed', async () => {
    const db = fakeCannonDb({ handles: [held('Gooner Pete', ANON)] });
    const res = await GET(eventFor({ db, url: `https://shippie.app/api/cannon/handle?anonKey=${ANON}` }));
    expect(((await res.json()) as { handle: string | null }).handle).toBe('Gooner Pete');
  });

  test('POST claims a free name and persists it', async () => {
    const db = fakeCannonDb();
    const res = await POST(eventFor({ method: 'POST', db, body: { anonKey: ANON, handle: '  Gooner   Pete ' } }));
    expect(res.status).toBe(200);
    expect(((await res.json()) as { handle: string }).handle).toBe('Gooner Pete'); // normalized
    expect(db.handles).toHaveLength(1);
  });

  test('POST returns 409 when another key holds the name', async () => {
    const db = fakeCannonDb({ handles: [held('Gooner Pete', OTHER)] });
    const res = await POST(eventFor({ method: 'POST', db, body: { anonKey: ANON, handle: 'gooner pete' } }));
    expect(res.status).toBe(409);
  });

  test('POST lets a key rename itself (frees the old name)', async () => {
    const db = fakeCannonDb({ handles: [held('Gooner Pete', ANON)] });
    const res = await POST(eventFor({ method: 'POST', db, body: { anonKey: ANON, handle: 'Highbury Hero' } }));
    expect(res.status).toBe(200);
    expect(db.handles).toHaveLength(1);
    expect(db.handles[0].handle).toBe('Highbury Hero');
  });

  test('POST rejects invalid and profane names', async () => {
    const db = fakeCannonDb();
    for (const handle of ['ab', 'bad!!name', 'a retard']) {
      const res = await POST(eventFor({ method: 'POST', db, body: { anonKey: ANON, handle } }));
      expect(res.status).toBe(400);
    }
    expect(db.handles).toHaveLength(0);
  });

  test('POST rejects a bad anon key', async () => {
    const res = await POST(eventFor({ method: 'POST', body: { anonKey: 'no', handle: 'Gooner Pete' } }));
    expect(res.status).toBe(400);
  });
});
