import { describe, expect, test } from 'vitest';
import { DELETE, GET, POST } from './+server';
import { fakeCannonDb, type TakeRec } from '$lib/server/cannon/fake-d1';

const ANON = 'a1b2c3d4-e5f6-7890-abcd-ef1234567890';

function seedTakes(): TakeRec[] {
  return [
    { id: 't1', handle: 'NorthBankNelson', anon_key: 'seed', thread: 'MATCH', text: 'one', up: 10, down: 1, created_at: 1000 },
    { id: 't2', handle: 'ClockEndCyrus', anon_key: 'seed', thread: 'ANALYSIS', text: 'two', up: 5, down: 9, created_at: 2000 },
    { id: 't3', handle: 'IslingtonIvan', anon_key: 'seed', thread: 'HISTORY', text: 'three', up: 7, down: 0, created_at: 3000 },
  ];
}

function eventFor({
  method = 'GET',
  url = 'https://shippie.app/api/cannon/takes',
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

describe('/api/cannon/takes', () => {
  test('GET returns takes newest first', async () => {
    const db = fakeCannonDb({ takes: seedTakes() });
    const res = await GET(eventFor({ db }));
    const body = (await res.json()) as { takes: Array<{ id: string }> };
    expect(body.takes.map((t) => t.id)).toEqual(['t3', 't2', 't1']);
  });

  test('GET filters by thread', async () => {
    const db = fakeCannonDb({ takes: seedTakes() });
    const res = await GET(
      eventFor({ db, url: 'https://shippie.app/api/cannon/takes?thread=ANALYSIS' }),
    );
    const body = (await res.json()) as { takes: Array<{ id: string }> };
    expect(body.takes.map((t) => t.id)).toEqual(['t2']);
  });

  test('GET marks my vote when anonKey supplied', async () => {
    const db = fakeCannonDb({
      takes: seedTakes(),
      votes: [{ take_id: 't1', anon_key: ANON, dir: 1, created_at: 1 }],
    });
    const res = await GET(
      eventFor({ db, url: `https://shippie.app/api/cannon/takes?anonKey=${ANON}` }),
    );
    const body = (await res.json()) as { takes: Array<{ id: string; myVote: string | null }> };
    expect(body.takes.find((t) => t.id === 't1')?.myVote).toBe('up');
    expect(body.takes.find((t) => t.id === 't2')?.myVote).toBeNull();
  });

  test('POST creates a take and it appears in GET', async () => {
    const db = fakeCannonDb();
    const res = await POST(eventFor({
      method: 'POST',
      db,
      body: { handle: 'HighburyHenry', anonKey: ANON, thread: 'MATCH', text: '  Saka is him.  ' },
    }));
    expect(res.status).toBe(201);
    const created = (await res.json()) as { take: { text: string; up: number } };
    expect(created.take.text).toBe('Saka is him.');
    expect(created.take.up).toBe(0);

    const list = await GET(eventFor({ db }));
    const body = (await list.json()) as { takes: Array<{ text: string }> };
    expect(body.takes[0].text).toBe('Saka is him.');
  });

  test('POST rejects empty text, over-280 text, bad thread, bad handle, bad key', async () => {
    const db = fakeCannonDb();
    const base = { handle: 'HighburyHenry', anonKey: ANON, thread: 'MATCH', text: 'fine' };
    const cases = [
      { ...base, text: '   ' },
      { ...base, text: 'x'.repeat(281) },
      { ...base, thread: 'GENERAL' },
      { ...base, handle: 'ab' }, // too short for a custom handle
      { ...base, handle: 'bad!!name$$' }, // illegal characters
      { ...base, anonKey: 'no' },
    ];
    for (const body of cases) {
      const res = await POST(eventFor({ method: 'POST', db, body }));
      expect(res.status).toBe(400);
    }
    expect(db.takes).toHaveLength(0);
  });

  test('POST accepts TRANSFERS and SEASON threads', async () => {
    const db = fakeCannonDb();
    const base = { handle: 'HighburyHenry', anonKey: ANON, text: 'signed!' };

    const transfersRes = await POST(eventFor({ method: 'POST', db, body: { ...base, thread: 'TRANSFERS' } }));
    expect(transfersRes.status).toBe(201);
    const transfersTake = ((await transfersRes.json()) as { take: { thread: string } }).take;
    expect(transfersTake.thread).toBe('TRANSFERS');

    const seasonRes = await POST(eventFor({
      method: 'POST', db,
      body: { ...base, anonKey: 'bbbbbbbb-cccc-dddd-eeee-ffffffffffff', thread: 'SEASON', text: 'four from four' },
    }));
    expect(seasonRes.status).toBe(201);
    const seasonTake = ((await seasonRes.json()) as { take: { thread: string } }).take;
    expect(seasonTake.thread).toBe('SEASON');
  });

  test('POST rejects an unknown thread (GENERAL, HISTORY not a room)', async () => {
    const db = fakeCannonDb();
    const base = { handle: 'HighburyHenry', anonKey: ANON, text: 'fine' };
    for (const thread of ['GENERAL', 'RANDOM', 'transfers']) {
      const res = await POST(eventFor({ method: 'POST', db, body: { ...base, thread } }));
      expect(res.status).toBe(400);
      expect(((await res.json()) as { error: string }).error).toBe('invalid-thread');
    }
    expect(db.takes).toHaveLength(0);
  });

  test('POST accepts a custom claimed-style handle', async () => {
    const db = fakeCannonDb();
    const res = await POST(eventFor({
      method: 'POST', db,
      body: { handle: 'Gooner Pete', anonKey: ANON, thread: 'MATCH', text: 'up the arsenal' },
    }));
    expect(res.status).toBe(201);
    expect(((await res.json()) as { take: { handle: string } }).take.handle).toBe('Gooner Pete');
  });

  test('POST enforces the 30s per-key cooldown', async () => {
    const db = fakeCannonDb({
      takes: [
        {
          id: 'fresh',
          handle: 'HighburyHenry',
          anon_key: ANON,
          thread: 'MATCH',
          text: 'just now',
          up: 0,
          down: 0,
          created_at: Date.now(),
        },
      ],
    });
    const res = await POST(eventFor({
      method: 'POST',
      db,
      body: { handle: 'HighburyHenry', anonKey: ANON, thread: 'MATCH', text: 'again' },
    }));
    expect(res.status).toBe(429);
  });
});

describe('/api/cannon/takes v2 (match threads + moderation)', () => {
  test('GET excludes hidden and removed takes', async () => {
    const db = fakeCannonDb({
      takes: [
        ...seedTakes(),
        { id: 't4', handle: 'NorthBankNelson', anon_key: 'seed', thread: 'MATCH', text: 'hidden', up: 0, down: 0, created_at: 4000, status: 'hidden' },
        { id: 't5', handle: 'NorthBankNelson', anon_key: 'seed', thread: 'MATCH', text: 'removed', up: 0, down: 0, created_at: 5000, status: 'removed' },
      ],
    });
    const res = await GET(eventFor({ db }));
    const body = (await res.json()) as { takes: Array<{ id: string }> };
    expect(body.takes.map((t) => t.id)).toEqual(['t3', 't2', 't1']);
  });

  test('GET scopes to a match thread via ?match=', async () => {
    const db = fakeCannonDb({
      takes: [
        ...seedTakes(),
        { id: 'm1', handle: 'NorthBankNelson', anon_key: 'seed', thread: 'MATCH', text: 'live take', match_id: 'pl-che-2026-08-30', up: 0, down: 0, created_at: 6000 },
      ],
    });
    const res = await GET(eventFor({ db, url: 'https://shippie.app/api/cannon/takes?match=pl-che-2026-08-30' }));
    const body = (await res.json()) as { takes: Array<{ id: string; matchId: string | null }> };
    expect(body.takes.map((t) => t.id)).toEqual(['m1']);
    expect(body.takes[0].matchId).toBe('pl-che-2026-08-30');
  });

  test('POST carries matchId through and rejects malformed ones', async () => {
    const db = fakeCannonDb();
    const ok = await POST(eventFor({
      method: 'POST', db,
      body: { handle: 'HighburyHenry', anonKey: ANON, thread: 'MATCH', text: 'What a goal', matchId: 'pl-che-2026-08-30' },
    }));
    expect(ok.status).toBe(201);
    expect(((await ok.json()) as { take: { matchId: string } }).take.matchId).toBe('pl-che-2026-08-30');

    const bad = await POST(eventFor({
      method: 'POST', db,
      body: { handle: 'HighburyHenry', anonKey: 'ffffffff-1111-2222-3333-444444444444', thread: 'MATCH', text: 'x', matchId: 'NOT VALID!' },
    }));
    expect(bad.status).toBe(400);
  });

  test('POST blocks slur/direct-harm language, leaves banter alone', async () => {
    const db = fakeCannonDb();
    const blocked = await POST(eventFor({
      method: 'POST', db,
      body: { handle: 'HighburyHenry', anonKey: ANON, thread: 'MATCH', text: 'ref go kill yourself' },
    }));
    expect(blocked.status).toBe(400);
    expect(((await blocked.json()) as { error: string }).error).toBe('blocked-language');
    expect(db.takes).toHaveLength(0);

    const banter = await POST(eventFor({
      method: 'POST', db,
      body: { handle: 'HighburyHenry', anonKey: ANON, thread: 'MATCH', text: 'that ref is an absolute disgrace, shocking decision' },
    }));
    expect(banter.status).toBe(201);
  });
});

function take(id: string, over: Partial<TakeRec> = {}): TakeRec {
  return { id, handle: 'NorthBankNelson', anon_key: 'seed', thread: 'MATCH', text: id, up: 0, down: 0, created_at: 1000, ...over };
}

describe('/api/cannon/takes — single-level replies', () => {
  test('POST a reply links to a top-level take and inherits its thread/match', async () => {
    const db = fakeCannonDb({ takes: [take('p1', { thread: 'MATCH', match_id: 'pl-che' })] });
    const res = await POST(eventFor({ method: 'POST', db, body: { handle: 'HighburyHal', anonKey: ANON, text: 'Building on that', parentId: 'p1' } }));
    expect(res.status).toBe(201);
    const { take: t } = (await res.json()) as { take: { parentId: string; thread: string; matchId: string } };
    expect(t.parentId).toBe('p1');
    expect(t.thread).toBe('MATCH');
    expect(t.matchId).toBe('pl-che');
  });

  test('POST rejects a reply to a reply (single level only)', async () => {
    const db = fakeCannonDb({ takes: [take('p1'), take('r1', { parent_id: 'p1' })] });
    const res = await POST(eventFor({ method: 'POST', db, body: { handle: 'HighburyHal', anonKey: ANON, text: 'no', parentId: 'r1' } }));
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe('invalid-parent');
  });

  test('GET lists top-level takes with replyCount + latest replies inlined', async () => {
    const db = fakeCannonDb({ takes: [take('p1', { created_at: 1000 }), take('r1', { parent_id: 'p1', created_at: 2000 })] });
    const res = await GET(eventFor({ db }));
    const body = (await res.json()) as { takes: Array<{ id: string; replyCount: number; replies: Array<{ id: string }> }> };
    expect(body.takes.map((t) => t.id)).toEqual(['p1']);
    expect(body.takes[0].replyCount).toBe(1);
    expect(body.takes[0].replies[0].id).toBe('r1');
  });

  test('GET ?parent= returns the full reply list ascending', async () => {
    const db = fakeCannonDb({ takes: [take('p1'), take('r1', { parent_id: 'p1', created_at: 2 }), take('r2', { parent_id: 'p1', created_at: 1 })] });
    const res = await GET(eventFor({ db, url: 'https://shippie.app/api/cannon/takes?parent=p1' }));
    const body = (await res.json()) as { replies: Array<{ id: string }> };
    expect(body.replies.map((r) => r.id)).toEqual(['r2', 'r1']);
  });

  test('GET ?parent= caps replies at 100 (keeps the newest), stays ascending', async () => {
    // 130 replies — more than D1's 100-binding cap allows in myAppreciations IN(...).
    const replies = Array.from({ length: 130 }, (_, i) => take(`r${i}`, { parent_id: 'p1', created_at: 1000 + i }));
    const db = fakeCannonDb({ takes: [take('p1'), ...replies] });
    const res = await GET(eventFor({ db, url: `https://shippie.app/api/cannon/takes?parent=p1&anonKey=${ANON}` }));
    const body = (await res.json()) as { replies: Array<{ id: string }> };
    expect(body.replies).toHaveLength(100);
    // Newest 100 retained: r30..r129, and the list is restored to ascending order.
    expect(body.replies[0].id).toBe('r30');
    expect(body.replies[99].id).toBe('r129');
  });
});

describe('/api/cannon/takes — open moderation', () => {
  test('GET surfaces a redacted stub for reported-hidden takes, nothing for removed', async () => {
    const db = fakeCannonDb({ takes: [
      take('h1', { status: 'hidden', report_count: 4, created_at: 5000 }),
      take('x1', { status: 'removed', created_at: 6000 }),
      take('v1', { created_at: 4000 }),
    ]});
    const res = await GET(eventFor({ db }));
    const body = (await res.json()) as { takes: Array<{ id: string; status?: string; text?: string; reportCount?: number }> };
    const stub = body.takes.find((t) => t.id === 'h1');
    expect(stub?.status).toBe('hidden');
    expect(stub?.text).toBeUndefined();
    expect(stub?.reportCount).toBe(4);
    expect(body.takes.find((t) => t.id === 'x1')).toBeUndefined();
    expect(body.takes.find((t) => t.id === 'v1')).toBeDefined();
  });
});

describe('/api/cannon/takes — pile-on dampener', () => {
  const MATCH = 'pl-che-2026-08-30';
  function heatedDb() {
    const now = Date.now();
    const takes: TakeRec[] = [];
    for (let i = 0; i < 6; i++) {
      takes.push(take(`s${i}`, { match_id: MATCH, text: `Saka was poor here ${i}`, anon_key: `k${i}`, created_at: now - i * 1000 }));
    }
    return fakeCannonDb({ takes });
  }

  test('GET surfaces dampener.player when one player draws a burst', async () => {
    const db = heatedDb();
    const res = await GET(eventFor({ db, url: `https://shippie.app/api/cannon/takes?match=${MATCH}` }));
    const body = (await res.json()) as { dampener?: { player: string } };
    expect(body.dampener?.player).toBe('Saka');
  });

  test('POST naming the hot player again from the same key within cooldown → 429', async () => {
    const now = Date.now();
    const takes: TakeRec[] = [];
    for (let i = 0; i < 5; i++) takes.push(take(`s${i}`, { match_id: MATCH, text: `Saka poor ${i}`, anon_key: `k${i}`, created_at: now - i * 1000 }));
    // ANON posted about Saka 35s ago — past the 30s compose cooldown, but inside
    // the 45s player-cooldown, and the 6th mention tipping Saka under heat.
    takes.push(take('mine', { match_id: MATCH, text: 'Saka hooked it wide', anon_key: ANON, created_at: now - 35_000 }));
    const db = fakeCannonDb({ takes });
    const res = await POST(eventFor({ method: 'POST', db, body: { handle: 'HighburyHal', anonKey: ANON, thread: 'MATCH', text: 'Saka again, poor', matchId: MATCH } }));
    expect(res.status).toBe(429);
    expect(((await res.json()) as { error: string }).error).toBe('player-cooldown');
  });

  test('a take NOT naming the hot player is unaffected', async () => {
    const db = heatedDb();
    const res = await POST(eventFor({ method: 'POST', db, body: { handle: 'HighburyHal', anonKey: 'fresh-key-9999', thread: 'MATCH', text: 'Rice is bossing midfield', matchId: MATCH } }));
    expect(res.status).toBe(201);
  });
});

describe('/api/cannon/takes — delete your own', () => {
  test('the author can delete their take; it then leaves the feed', async () => {
    const db = fakeCannonDb({ takes: [take('t1', { anon_key: ANON })] });
    const res = await DELETE(eventFor({ method: 'DELETE', db, body: { takeId: 't1', anonKey: ANON } }));
    expect(res.status).toBe(200);
    expect(((await res.json()) as { ok: boolean }).ok).toBe(true);
    const list = await GET(eventFor({ db }));
    expect(((await list.json()) as { takes: Array<{ id: string }> }).takes.find((t) => t.id === 't1')).toBeUndefined();
  });

  test('a non-owner cannot delete it (403)', async () => {
    const db = fakeCannonDb({ takes: [take('t1', { anon_key: 'someone-else-key-0001' })] });
    const res = await DELETE(eventFor({ method: 'DELETE', db, body: { takeId: 't1', anonKey: ANON } }));
    expect(res.status).toBe(403);
    // still present
    const list = await GET(eventFor({ db }));
    expect(((await list.json()) as { takes: Array<{ id: string }> }).takes.find((t) => t.id === 't1')).toBeDefined();
  });

  test('deleting a missing take is 404; a bad key is 400', async () => {
    const db = fakeCannonDb({ takes: [take('t1', { anon_key: ANON })] });
    expect((await DELETE(eventFor({ method: 'DELETE', db, body: { takeId: 'nope', anonKey: ANON } }))).status).toBe(404);
    expect((await DELETE(eventFor({ method: 'DELETE', db, body: { takeId: 't1', anonKey: 'no' } }))).status).toBe(400);
  });
});

describe('/api/cannon/takes — match-lore archive lifecycle', () => {
  const MATCH = 'pl-tot-2026-09-20';

  test('GET excludes archived takes from the live thread (rows still exist)', async () => {
    const db = fakeCannonDb({
      takes: [
        take('live', { match_id: MATCH, created_at: 2000 }),
        take('booked', { match_id: MATCH, created_at: 1000, archived_at: 1_700_000_000_000 }),
      ],
    });
    const res = await GET(eventFor({ db, url: `https://shippie.app/api/cannon/takes?match=${MATCH}` }));
    const body = (await res.json()) as { takes: Array<{ id: string }> };
    expect(body.takes.map((t) => t.id)).toEqual(['live']);
    // The archived row is still present in D1 — archive, not destroy.
    expect(db.takes.find((t) => t.id === 'booked')).toBeDefined();
  });

  test('GET ?parent= excludes archived replies', async () => {
    const db = fakeCannonDb({
      takes: [
        take('p1', { match_id: MATCH }),
        take('r-live', { parent_id: 'p1', created_at: 1 }),
        take('r-booked', { parent_id: 'p1', created_at: 2, archived_at: 1_700_000_000_000 }),
      ],
    });
    const res = await GET(eventFor({ db, url: 'https://shippie.app/api/cannon/takes?parent=p1' }));
    const body = (await res.json()) as { replies: Array<{ id: string }> };
    expect(body.replies.map((r) => r.id)).toEqual(['r-live']);
  });

  test('POST to an archived (in-the-book) match → 409 match-closed, no row inserted', async () => {
    const db = fakeCannonDb({
      takes: [take('booked', { match_id: MATCH, archived_at: 1_700_000_000_000 })],
    });
    const before = db.takes.length;
    const res = await POST(eventFor({
      method: 'POST', db,
      body: { handle: 'HighburyHenry', anonKey: ANON, thread: 'MATCH', text: 'late take', matchId: MATCH },
    }));
    expect(res.status).toBe(409);
    expect(((await res.json()) as { error: string }).error).toBe('match-closed');
    expect(db.takes.length).toBe(before);
  });

  test('POST a reply to a closed match → 409 (the parent inherits the closed match)', async () => {
    const db = fakeCannonDb({
      takes: [
        take('p1', { match_id: MATCH }),
        take('archived-anchor', { match_id: MATCH, archived_at: 1_700_000_000_000 }),
      ],
    });
    const res = await POST(eventFor({
      method: 'POST', db,
      body: { handle: 'HighburyHal', anonKey: ANON, text: 'still going?', parentId: 'p1' },
    }));
    expect(res.status).toBe(409);
  });

  test('POST to an open match (no archived takes) still works', async () => {
    const db = fakeCannonDb({ takes: [take('live', { match_id: MATCH })] });
    const res = await POST(eventFor({
      method: 'POST', db,
      body: { handle: 'HighburyHenry', anonKey: ANON, thread: 'MATCH', text: 'come on you gunners', matchId: MATCH },
    }));
    expect(res.status).toBe(201);
  });
});

describe('/api/cannon/takes rate limiting (per-IP)', () => {
  function ipEvent(ip: string, db = fakeCannonDb()) {
    return {
      request: new Request('https://shippie.app/api/cannon/takes', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'cf-connecting-ip': ip },
        body: JSON.stringify({ handle: 'HighburyHenry', anonKey: ANON, thread: 'MATCH', text: 'spam' }),
      }),
      platform: { env: { DB: db } },
    } as unknown as Parameters<typeof POST>[0];
  }
  test('a real IP is throttled after the per-minute take limit', async () => {
    const ip = '203.0.113.7';
    let got429 = false;
    // limit is 8/min; fire 12 and expect at least one 429.
    for (let i = 0; i < 12; i++) {
      const res = await POST(ipEvent(ip));
      if (res.status === 429) got429 = true;
    }
    expect(got429).toBe(true);
  });
});
