import { describe, expect, test } from 'vitest';
import { GET, POST } from './+server';
import { fakeCannonDb, type ContribRec } from '$lib/server/cannon/fake-d1';
import { CONTRIBUTION_KINDS, MAX_CONTRIBUTION_BODY } from '$lib/server/cannon';

const ANON = 'a1b2c3d4-e5f6-7890-abcd-ef1234567890';
const OTHER = 'ffffffff-1111-2222-3333-444444444444';

function eventFor({
  method = 'GET',
  url = 'https://shippie.app/api/cannon/contribute',
  body,
  ip,
  db = fakeCannonDb(),
}: {
  method?: string;
  url?: string;
  body?: unknown;
  ip?: string;
  db?: ReturnType<typeof fakeCannonDb>;
} = {}) {
  const headers: Record<string, string> = {};
  if (body != null) headers['content-type'] = 'application/json';
  if (ip) headers['cf-connecting-ip'] = ip;
  return {
    request: new Request(url, {
      method,
      body: body == null ? undefined : JSON.stringify(body),
      headers,
    }),
    url: new URL(url),
    platform: { env: { DB: db } },
  } as unknown as Parameters<typeof GET>[0] & Parameters<typeof POST>[0];
}

describe('/api/cannon/contribute — submit', () => {
  test('POST a valid match-report stores it pending and returns {status:pending}', async () => {
    const db = fakeCannonDb();
    const res = await POST(eventFor({
      method: 'POST',
      db,
      body: { kind: 'match-report', subjectId: 'pl-che-2026-08-30', anonKey: ANON, body: '  Saka opened the scoring on 12 mins.  ' },
    }));
    expect(res.status).toBe(200);
    const out = (await res.json()) as { ok: boolean; status: string };
    expect(out).toEqual({ ok: true, status: 'pending' });
    expect(db.contributions).toHaveLength(1);
    const row = db.contributions[0];
    expect(row.kind).toBe('match-report');
    expect(row.subject_id).toBe('pl-che-2026-08-30');
    expect(row.status).toBe('pending');
    expect(row.body).toBe('Saka opened the scoring on 12 mins.'); // trimmed
    expect(row.anon_key).toBe(ANON);
  });

  test('POST accepts every declared contribution kind', async () => {
    for (const kind of CONTRIBUTION_KINDS) {
      const db = fakeCannonDb();
      const res = await POST(eventFor({
        method: 'POST', db,
        body: { kind, subjectId: 'subject-1', anonKey: ANON, body: 'a contribution' },
      }));
      expect(res.status).toBe(200);
      expect(db.contributions[0].kind).toBe(kind);
    }
  });

  test('POST rejects an invalid kind (400), nothing stored', async () => {
    const db = fakeCannonDb();
    const res = await POST(eventFor({
      method: 'POST', db,
      body: { kind: 'rumour', subjectId: 's1', anonKey: ANON, body: 'hi' },
    }));
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe('invalid-kind');
    expect(db.contributions).toHaveLength(0);
  });

  test('POST rejects an empty body (400)', async () => {
    const db = fakeCannonDb();
    const res = await POST(eventFor({
      method: 'POST', db,
      body: { kind: 'glossary', subjectId: 'tifo', anonKey: ANON, body: '   ' },
    }));
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe('empty-body');
    expect(db.contributions).toHaveLength(0);
  });

  test('POST rejects an oversize body (400)', async () => {
    const db = fakeCannonDb();
    const res = await POST(eventFor({
      method: 'POST', db,
      body: { kind: 'vault-edit', subjectId: 'trophy:pl-2025-26', anonKey: ANON, body: 'x'.repeat(MAX_CONTRIBUTION_BODY + 1) },
    }));
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe('body-too-long');
    expect(db.contributions).toHaveLength(0);
  });

  test('POST rejects a bad anonKey (400) and an empty/oversize subjectId (400)', async () => {
    const db = fakeCannonDb();
    const badKey = await POST(eventFor({
      method: 'POST', db,
      body: { kind: 'match-report', subjectId: 's1', anonKey: 'no', body: 'hi' },
    }));
    expect(badKey.status).toBe(400);
    expect(((await badKey.json()) as { error: string }).error).toBe('invalid-anon-key');

    const emptySubject = await POST(eventFor({
      method: 'POST', db,
      body: { kind: 'match-report', subjectId: '', anonKey: ANON, body: 'hi' },
    }));
    expect(emptySubject.status).toBe(400);

    const bigSubject = await POST(eventFor({
      method: 'POST', db,
      body: { kind: 'match-report', subjectId: 's'.repeat(121), anonKey: ANON, body: 'hi' },
    }));
    expect(bigSubject.status).toBe(400);

    expect(db.contributions).toHaveLength(0);
  });

  test('a real IP is rate-limited after the contribute bucket (6/min)', async () => {
    const ip = '203.0.113.42';
    let got429 = false;
    for (let i = 0; i < 10; i++) {
      const res = await POST(eventFor({
        method: 'POST', ip,
        body: { kind: 'glossary', subjectId: 'term', anonKey: ANON, body: `entry ${i}` },
      }));
      if (res.status === 429) got429 = true;
    }
    expect(got429).toBe(true);
  });
});

function contrib(over: Partial<ContribRec> = {}): ContribRec {
  return {
    id: over.id ?? 'c1',
    kind: 'match-report',
    subject_id: 'pl-che-2026-08-30',
    anon_key: ANON,
    body: 'a contribution',
    status: 'pending',
    created_at: '2026-06-16T10:00:00.000Z',
    ...over,
  };
}

describe('/api/cannon/contribute — read (verified only + own pending)', () => {
  const SUBJECT = 'pl-che-2026-08-30';
  const baseUrl = `https://shippie.app/api/cannon/contribute?kind=match-report&subject=${SUBJECT}`;

  test('GET returns ONLY verified rows for an anonymous caller', async () => {
    const db = fakeCannonDb({
      contributions: [
        contrib({ id: 'v1', status: 'verified', body: 'verified one' }),
        contrib({ id: 'p1', status: 'pending', body: 'pending one', anon_key: OTHER }),
        contrib({ id: 'r1', status: 'rejected', body: 'rejected one', anon_key: OTHER }),
      ],
    });
    const res = await GET(eventFor({ db, url: baseUrl }));
    const body = (await res.json()) as { contributions: Array<{ id: string; status: string }> };
    expect(body.contributions.map((c) => c.id)).toEqual(['v1']);
    expect(body.contributions[0].status).toBe('verified');
  });

  test("another user's pending row is hidden, but the submitter sees their own", async () => {
    const seed = [
      contrib({ id: 'v1', status: 'verified', body: 'verified', anon_key: OTHER }),
      contrib({ id: 'mine-pending', status: 'pending', body: 'my report', anon_key: ANON }),
      contrib({ id: 'their-pending', status: 'pending', body: 'their report', anon_key: OTHER }),
    ];

    // A DIFFERENT caller (OTHER) does not see ANON's pending row.
    const dbOther = fakeCannonDb({ contributions: seed });
    const otherRes = await GET(eventFor({ db: dbOther, url: `${baseUrl}&anonKey=${OTHER}` }));
    const otherBody = (await otherRes.json()) as { contributions: Array<{ id: string }> };
    expect(otherBody.contributions.map((c) => c.id).sort()).toEqual(['their-pending', 'v1']);
    expect(otherBody.contributions.find((c) => c.id === 'mine-pending')).toBeUndefined();

    // The submitter (ANON) sees verified + their own pending, not OTHER's pending.
    const dbMine = fakeCannonDb({ contributions: seed });
    const mineRes = await GET(eventFor({ db: dbMine, url: `${baseUrl}&anonKey=${ANON}` }));
    const mineBody = (await mineRes.json()) as { contributions: Array<{ id: string; mine?: boolean }> };
    const ids = mineBody.contributions.map((c) => c.id).sort();
    expect(ids).toEqual(['mine-pending', 'v1']);
    expect(mineBody.contributions.find((c) => c.id === 'mine-pending')?.mine).toBe(true);
    expect(mineBody.contributions.find((c) => c.id === 'their-pending')).toBeUndefined();
  });

  test("GET does not double-list a caller's own verified row", async () => {
    const db = fakeCannonDb({
      contributions: [contrib({ id: 'v-mine', status: 'verified', anon_key: ANON })],
    });
    const res = await GET(eventFor({ db, url: `${baseUrl}&anonKey=${ANON}` }));
    const body = (await res.json()) as { contributions: Array<{ id: string }> };
    expect(body.contributions.map((c) => c.id)).toEqual(['v-mine']);
  });

  test('GET rejects an invalid kind or missing subject (400)', async () => {
    const db = fakeCannonDb();
    const badKind = await GET(eventFor({ db, url: 'https://shippie.app/api/cannon/contribute?kind=nope&subject=s' }));
    expect(badKind.status).toBe(400);
    const noSubject = await GET(eventFor({ db, url: 'https://shippie.app/api/cannon/contribute?kind=match-report' }));
    expect(noSubject.status).toBe(400);
  });

  test('GET never exposes anon_key in the response', async () => {
    const db = fakeCannonDb({ contributions: [contrib({ id: 'v1', status: 'verified' })] });
    const res = await GET(eventFor({ db, url: `${baseUrl}&anonKey=${ANON}` }));
    const text = await res.text();
    expect(text).not.toContain(ANON);
    expect(text).not.toContain('anon_key');
  });
});
