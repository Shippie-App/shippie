import { describe, expect, it } from 'vitest';
import {
  FT_HOLD_MS,
  cannonIngest,
  cannonRollup,
  mergeFixtures,
  planCannonNews,
  planMatchLive,
  type FixturesPayload,
  type MatchLivePayload,
  type NewsPayload,
} from './cannon-ingest';
import type { NewsGateway, RawCandidate } from '../cannon/news/types';
import {
  cannonFixtureId,
  mapMatchToFixture,
  mapMatchToLive,
} from '../cannon/providers/football-data';
import { fakeCannonDb, type GaugeRec, type PredictionRec, type TakeRec } from '../cannon/fake-d1';
import type { LoreEntry } from '../cannon/lore';
import type { CannonFixture, FootballDataProvider } from '../cannon/providers/types';

const KO = Date.parse('2026-08-16T14:00:00Z');
const H = 3_600_000;
const M = 60_000;

function fixture(over: Partial<CannonFixture> = {}): CannonFixture {
  return {
    id: 'cs-mci-2026-08-16',
    kickoffUtc: '2026-08-16T14:00:00Z',
    comp: 'Community Shield',
    opponent: 'Man City',
    opponentShort: 'MCI',
    venue: 'N',
    ground: 'Principality Stadium, Cardiff',
    tv: null,
    status: 'scheduled',
    score: null,
    difficulty: 'hard',
    ...over,
  };
}

function payload(fixtures: CannonFixture[]): FixturesPayload {
  return { season: '2026/27', fixtures };
}

describe('planMatchLive — the schedule-only phase machine (manual mode)', () => {
  it('is idle well before a match, pointing at the next fixture', () => {
    const out = planMatchLive({ nowMs: KO - 48 * H, fixtures: payload([fixture()]), current: null, live: null });
    expect(out?.phase).toBe('idle');
    expect(out?.matchId).toBe('cs-mci-2026-08-16');
    expect(out?.score).toBeNull();
  });

  it('enters pre inside the 6h window', () => {
    const out = planMatchLive({ nowMs: KO - 2 * H, fixtures: payload([fixture()]), current: null, live: null });
    expect(out?.phase).toBe('pre');
  });

  it('goes live at kickoff with an honest null score (no provider)', () => {
    const out = planMatchLive({ nowMs: KO + 10 * M, fixtures: payload([fixture()]), current: null, live: null });
    expect(out?.phase).toBe('live');
    expect(out?.score).toBeNull();
    expect(out?.minute).toBeNull();
  });

  it('falls back to idle after the live window when no result ever arrives', () => {
    const out = planMatchLive({ nowMs: KO + 4 * H, fixtures: payload([fixture()]), current: null, live: null });
    expect(out?.phase).toBe('idle');
  });

  it('never touches a locked payload', () => {
    const current = { phase: 'live', matchId: 'x', kickoffUtc: 'y', opponent: 'z', score: null, minute: null, events: [], lock: true } as MatchLivePayload;
    expect(planMatchLive({ nowMs: KO, fixtures: payload([fixture()]), current, live: null })).toBeNull();
  });
});

describe('planMatchLive — provider-driven live window', () => {
  const live = {
    fixtureId: 'cs-mci-2026-08-16',
    phase: 'live' as const,
    score: { home: 2, away: 1 },
    minute: 67,
    events: [{ min: 12, type: 'goal' as const, player: 'Saka', ours: true }],
  };

  it('carries provider score, minute, and events', () => {
    const out = planMatchLive({ nowMs: KO + 67 * M, fixtures: payload([fixture()]), current: null, live });
    expect(out?.phase).toBe('live');
    expect(out?.score).toEqual({ home: 2, away: 1 });
    expect(out?.minute).toBe(67);
    expect(out?.events).toHaveLength(1);
  });

  it('maps half-time and full-time phases', () => {
    const ht = planMatchLive({ nowMs: KO + 50 * M, fixtures: payload([fixture()]), current: null, live: { ...live, phase: 'ht' } });
    expect(ht?.phase).toBe('ht');

    const ft = planMatchLive({ nowMs: KO + 110 * M, fixtures: payload([fixture()]), current: null, live: { ...live, phase: 'ft' } });
    expect(ft?.phase).toBe('ft');
    expect(ft?.lastResult).toMatchObject({ matchId: 'cs-mci-2026-08-16', score: { home: 2, away: 1 } });
  });

  it('holds ft on the Now surface, then returns to idle for the next fixture', () => {
    const finished = fixture({ status: 'ft', score: { home: 2, away: 1 } });
    const nextUp = fixture({ id: 'pl-ful-2026-08-22', kickoffUtc: '2026-08-22T14:00:00Z', opponent: 'Fulham', opponentShort: 'FUL', venue: 'H', status: 'scheduled', score: null });

    const held = planMatchLive({ nowMs: KO + 12 * H, fixtures: payload([finished, nextUp]), current: null, live: null });
    expect(held?.phase).toBe('ft');
    expect(held?.matchId).toBe('cs-mci-2026-08-16');

    const after = planMatchLive({ nowMs: KO + FT_HOLD_MS + H, fixtures: payload([finished, nextUp]), current: null, live: null });
    expect(after?.phase).toBe('idle');
    expect(after?.matchId).toBe('pl-ful-2026-08-22');
    expect(after?.lastResult).toMatchObject({ matchId: 'cs-mci-2026-08-16' });
  });
});

describe('mergeFixtures', () => {
  it('provider owns facts, manual owns editorial, manual-only fixtures survive', () => {
    const manual = payload([
      fixture({ tv: 'TNT Sports', difficulty: 'hard' }),
      fixture({ id: 'cs-extra-2026-08-01', kickoffUtc: '2026-08-01T14:00:00Z', opponent: 'Friendly XI', comp: 'Friendly' }),
    ]);
    const provided = [
      fixture({ kickoffUtc: '2026-08-16T16:30:00Z', status: 'scheduled', tv: null, difficulty: undefined, ground: null }),
      fixture({ id: 'pl-ful-2026-08-22', kickoffUtc: '2026-08-22T14:00:00Z', opponent: 'Fulham', difficulty: undefined }),
    ];
    const merged = mergeFixtures(manual, provided);
    const shield = merged.fixtures.find((f) => f.id === 'cs-mci-2026-08-16');
    expect(shield?.kickoffUtc).toBe('2026-08-16T16:30:00Z'); // provider fact wins
    expect(shield?.tv).toBe('TNT Sports'); // manual editorial wins
    expect(shield?.ground).toBe('Principality Stadium, Cardiff');
    expect(merged.fixtures.some((f) => f.id === 'cs-extra-2026-08-01')).toBe(true); // manual-only kept
    expect(merged.fixtures.find((f) => f.id === 'pl-ful-2026-08-22')?.difficulty).toBe('mid'); // default
    // sorted by kickoff
    expect(merged.fixtures[0].id).toBe('cs-extra-2026-08-01');
  });
});

describe('football-data.org mappers', () => {
  const fdMatch = {
    id: 12345,
    utcDate: '2026-08-16T14:00:00Z',
    status: 'IN_PLAY',
    minute: 67,
    competition: { name: 'Community Shield' },
    homeTeam: { id: 65, name: 'Manchester City FC', shortName: 'Man City', tla: 'MCI' },
    awayTeam: { id: 57, name: 'Arsenal FC', shortName: 'Arsenal', tla: 'ARS' },
    score: { fullTime: { home: 1, away: 2 } },
    goals: [
      { minute: 12, team: { id: 57 }, scorer: { name: 'Bukayo Saka' }, type: 'REGULAR' },
      { minute: 40, team: { id: 65 }, scorer: { name: 'Erling Haaland' }, type: 'REGULAR' },
    ],
  };

  it('maps an away match from Arsenal POV (score flipped, venue A)', () => {
    const f = mapMatchToFixture(fdMatch);
    expect(f.venue).toBe('A');
    expect(f.opponent).toBe('Man City');
    expect(f.score).toEqual({ home: 2, away: 1 }); // Arsenal first
    expect(f.status).toBe('live');
    expect(f.id).toBe(cannonFixtureId('Community Shield', 'Man City', '2026-08-16T14:00:00Z'));
  });

  it('maps live state with our-goal attribution and PAUSED → ht', () => {
    const live = mapMatchToLive(fdMatch);
    expect(live.phase).toBe('live');
    expect(live.minute).toBe(67);
    expect(live.events[0]).toMatchObject({ min: 12, type: 'goal', player: 'Bukayo Saka', ours: true });
    expect(live.events[1].ours).toBe(false);
    expect(mapMatchToLive({ ...fdMatch, status: 'PAUSED' }).phase).toBe('ht');
  });
});

describe('cannonIngest orchestration', () => {
  /** Minimal D1 fake — the statements store.ts issues. */
  function fakeDb(rows: Map<string, Record<string, unknown>>) {
    return {
      prepare(sql: string) {
        let args: unknown[] = [];
        const stmt = {
          bind(...a: unknown[]) { args = a; return stmt; },
          // The rollup's cannon_* reads run against this minimal fake too; with
          // no community data seeded they all return empty, so the rollup is a
          // no-op for these match-live-only orchestration tests.
          async all() { return { results: [] }; },
          async first() {
            if (sql.includes('SELECT * FROM app_feeds WHERE app_slug')) {
              for (const r of rows.values()) if (r.app_slug === args[0] && r.feed_id === args[1]) return r;
              return null;
            }
            if (sql.includes('SELECT sequence, hash')) {
              const r = rows.get(String(args[0]));
              return r ? { sequence: r.sequence, hash: r.hash } : null;
            }
            return null;
          },
          async run() {
            if (sql.includes('app_feeds')) {
              const keys = ['id', 'app_slug', 'feed_id', 'data_schema', 'sequence', 'updated_at', 'stale_after', 'hash', 'source_kind', 'source_name', 'payload', 'created_at'];
              const row: Record<string, unknown> = {};
              keys.forEach((k, i) => (row[k] = args[i]));
              rows.set(String(row.id), row);
              return { success: true };
            }
            // cannon_* writes (gauge_arc snapshot, archive) — no-op for these tests.
            return { success: true, meta: { changes: 0 } };
          },
        };
        return stmt;
      },
    } as never;
  }

  function seedRows(nowMs: number, fixtures: FixturesPayload): Map<string, Record<string, unknown>> {
    const rows = new Map<string, Record<string, unknown>>();
    rows.set('cannon:fixtures', {
      id: 'cannon:fixtures', app_slug: 'cannon', feed_id: 'fixtures', data_schema: 'cannon.fixtures.v1',
      sequence: 1, updated_at: new Date(nowMs - 10 * M).toISOString(), stale_after: null,
      hash: 'fnv1a:00000000', source_kind: 'manual', source_name: 'seed', payload: JSON.stringify(fixtures), created_at: nowMs,
    });
    return rows;
  }

  it('publishes a pre-phase snapshot inside the window without any provider', async () => {
    const nowMs = KO - 2 * H;
    const rows = seedRows(nowMs, payload([fixture()]));
    const res = await cannonIngest({ DB: fakeDb(rows), CACHE: {} as never }, { provider: null, nowMs });
    expect(res.matchPublished).toBe(true);
    const live = rows.get('cannon:match-live');
    expect(live).toBeDefined();
    expect(JSON.parse(String(live!.payload)).phase).toBe('pre');
    expect(live!.source_name).toBe('schedule-machine');
  });

  it('uses the provider during the live window and stamps external-api provenance', async () => {
    const nowMs = KO + 30 * M;
    const rows = seedRows(nowMs, payload([fixture()]));
    const provider: FootballDataProvider = {
      name: 'fake-provider',
      fixtures: async () => null,
      liveMatch: async () => ({
        fixtureId: 'cs-mci-2026-08-16', phase: 'live', score: { home: 1, away: 0 }, minute: 31, events: [],
      }),
    };
    const res = await cannonIngest({ DB: fakeDb(rows), CACHE: {} as never }, { provider, nowMs });
    expect(res.matchPublished).toBe(true);
    const live = rows.get('cannon:match-live')!;
    expect(live.source_kind).toBe('external-api');
    const body = JSON.parse(String(live.payload));
    expect(body.score).toEqual({ home: 1, away: 0 });
    expect(body.minute).toBe(31);
  });

  it('re-running with identical state publishes nothing new (idempotent)', async () => {
    const nowMs = KO - 2 * H;
    const rows = seedRows(nowMs, payload([fixture()]));
    await cannonIngest({ DB: fakeDb(rows), CACHE: {} as never }, { provider: null, nowMs });
    const second = await cannonIngest({ DB: fakeDb(rows), CACHE: {} as never }, { provider: null, nowMs: nowMs + M });
    expect(second.matchPublished).toBe(false);
  });
});

// ── Match-lore rollup (FT) ───────────────────────────────────────────────────

describe('cannonRollup — FT match-lore', () => {
  const MATCH = 'pl-tot-2026-09-20';

  /**
   * A combined fake: app_feeds statements use a tiny in-memory feed store; every
   * cannon_* statement delegates to the real fakeCannonDb double (so the rollup's
   * takes/gauge/predictions/gauge_arc SQL is mirrored exactly, per CLAUDE.md).
   */
  function rollupDb(opts: {
    matchLive: MatchLivePayload;
    lore?: LoreEntry[];
    takes?: TakeRec[];
    gauge?: GaugeRec[];
    predictions?: PredictionRec[];
  }) {
    const cannon = fakeCannonDb({
      takes: opts.takes ?? [],
      gauge: opts.gauge ?? [],
      predictions: opts.predictions ?? [],
    });
    const feeds = new Map<string, Record<string, unknown>>();
    const setFeed = (feedId: string, schema: string, payload: unknown) => {
      const id = `cannon:${feedId}`;
      feeds.set(id, {
        id, app_slug: 'cannon', feed_id: feedId, data_schema: schema, sequence: 1,
        updated_at: new Date(0).toISOString(), stale_after: null, hash: `fnv1a:${feedId}`,
        source_kind: 'manual', source_name: 'seed', payload: JSON.stringify(payload), created_at: 0,
      });
    };
    setFeed('match-live', 'cannon.match.v1', opts.matchLive);
    if (opts.lore) setFeed('lore', 'cannon.lore.v1', { entries: opts.lore });

    const db = {
      // expose the cannon arrays for assertions
      takes: cannon.takes,
      gaugeArc: cannon.gaugeArc,
      feeds,
      prepare(sql: string) {
        if (sql.includes('app_feeds')) {
          let args: unknown[] = [];
          const stmt = {
            bind(...a: unknown[]) { args = a; return stmt; },
            async first() {
              if (sql.includes('SELECT * FROM app_feeds WHERE app_slug')) {
                for (const r of feeds.values()) if (r.app_slug === args[0] && r.feed_id === args[1]) return r;
                return null;
              }
              if (sql.includes('SELECT sequence, hash')) {
                const r = feeds.get(String(args[0]));
                return r ? { sequence: r.sequence, hash: r.hash } : null;
              }
              return null;
            },
            async run() {
              const keys = ['id', 'app_slug', 'feed_id', 'data_schema', 'sequence', 'updated_at', 'stale_after', 'hash', 'source_kind', 'source_name', 'payload', 'created_at'];
              const row: Record<string, unknown> = {};
              keys.forEach((k, i) => (row[k] = args[i]));
              feeds.set(String(row.id), row);
              return { meta: { changes: 1 } };
            },
          };
          return stmt;
        }
        return cannon.prepare(sql);
      },
    };
    return db as unknown as Parameters<typeof cannonRollup>[0] & { takes: TakeRec[]; gaugeArc: typeof cannon.gaugeArc; feeds: Map<string, Record<string, unknown>> };
  }

  function ftMatch(over: Partial<MatchLivePayload> = {}): MatchLivePayload {
    return {
      phase: 'ft', matchId: MATCH, kickoffUtc: '2026-09-20T13:00:00Z', comp: 'Premier League',
      opponent: 'Spurs', opponentShort: 'TOT', venue: 'H', score: { home: 4, away: 1 }, minute: null, events: [],
      ...over,
    };
  }

  function seedTakes(): TakeRec[] {
    return [
      { id: 'm1', handle: 'ClockEndCyrus', anon_key: 'k1', thread: 'MATCH', text: 'What a derby', match_id: MATCH, up: 312, down: 0, created_at: 1000 },
      { id: 'm2', handle: 'NorthBankNelson', anon_key: 'k2', thread: 'MATCH', text: 'Saka unreal', match_id: MATCH, up: 90, down: 0, created_at: 2000 },
    ];
  }
  function seedPreds(): PredictionRec[] {
    return [
      ...Array.from({ length: 8 }, (_, i) => ({ match_id: MATCH, anon_key: `w${i}`, pick: 'W', created_at: 1 })),
      { match_id: MATCH, anon_key: 'd1', pick: 'D', created_at: 1 },
      { match_id: MATCH, anon_key: 'l1', pick: 'L', created_at: 1 },
    ];
  }
  function seedGauge(): GaugeRec[] {
    return [
      { match_id: MATCH, anon_key: 'g1', rating: 9, mood: 'buzzing', moment: null, updated_at: 1 },
      { match_id: MATCH, anon_key: 'g2', rating: 8, mood: 'buzzing', moment: null, updated_at: 1 },
    ];
  }

  const lore = (db: ReturnType<typeof rollupDb>): LoreEntry[] =>
    (JSON.parse(String(db.feeds.get('cannon:lore')?.payload ?? '{"entries":[]}')) as { entries: LoreEntry[] }).entries;

  it('produces exactly one lore entry and archives the thread', async () => {
    const db = rollupDb({ matchLive: ftMatch(), takes: seedTakes(), predictions: seedPreds(), gauge: seedGauge() });
    const res = await cannonRollup(db, 1_700_000_000_000);
    expect(res.lorePublished).toBe(true);
    expect(res.archived).toBe(true);

    const entries = lore(db);
    expect(entries).toHaveLength(1);
    expect(entries[0].matchId).toBe(MATCH);
    expect(entries[0].result.r).toBe('W');
    expect(entries[0].prediction.called).toBe('W');
    expect(entries[0].verification.status).toBe('verified');
    // Every take for the match is archived.
    expect(db.takes.every((t) => t.archived_at != null)).toBe(true);
  });

  it('re-running FT is idempotent — one entry, archive touches zero the 2nd time', async () => {
    const db = rollupDb({ matchLive: ftMatch(), takes: seedTakes(), predictions: seedPreds(), gauge: seedGauge() });
    await cannonRollup(db, 1_700_000_000_000);
    const second = await cannonRollup(db, 1_700_000_100_000);
    expect(second.lorePublished).toBe(false);
    expect(second.archived).toBe(false);
    expect(lore(db)).toHaveLength(1);
  });

  it('self-heals a publish-ok/archive-fail crash on the next run', async () => {
    // Simulate the crash window: lore already exists, but the takes are still
    // un-archived. The next run must NOT rebuild, but MUST archive.
    const existing = await (async () => {
      const seed = rollupDb({ matchLive: ftMatch(), takes: seedTakes(), predictions: seedPreds(), gauge: seedGauge() });
      await cannonRollup(seed, 1_700_000_000_000);
      return lore(seed)[0];
    })();
    const db = rollupDb({ matchLive: ftMatch(), lore: [existing], takes: seedTakes(), predictions: seedPreds(), gauge: seedGauge() });
    const res = await cannonRollup(db, 1_700_000_200_000);
    expect(res.lorePublished).toBe(false); // not rebuilt
    expect(res.archived).toBe(true); // archive ran unconditionally
    expect(lore(db)).toHaveLength(1);
    expect(db.takes.every((t) => t.archived_at != null)).toBe(true);
  });

  it('manual-mode null score does NOT roll up', async () => {
    const db = rollupDb({ matchLive: ftMatch({ score: null }), takes: seedTakes(), predictions: seedPreds() });
    const res = await cannonRollup(db, 1_700_000_000_000);
    expect(res.lorePublished).toBe(false);
    expect(res.archived).toBe(false);
    expect(lore(db)).toHaveLength(0);
    expect(db.takes.every((t) => t.archived_at == null)).toBe(true);
  });

  it('captures a gauge-arc snapshot once per phase (idempotent)', async () => {
    // ht phase, no score yet — only the arc snapshot fires.
    const db = rollupDb({ matchLive: ftMatch({ phase: 'ht', score: null }), gauge: seedGauge() });
    await cannonRollup(db, 1_700_000_000_000);
    await cannonRollup(db, 1_700_000_050_000); // same phase, must no-op
    const htRows = db.gaugeArc.filter((a) => a.phase === 'ht');
    expect(htRows).toHaveLength(1);
    expect(htRows[0].n).toBe(2);
  });

  it('rollup reads the arc snapshots into the lore moodArc', async () => {
    const db = rollupDb({
      matchLive: ftMatch(), takes: seedTakes(), predictions: seedPreds(), gauge: seedGauge(),
    });
    // Pre-seed an ht arc snapshot, then roll up at ft.
    await cannonRollup(rollupDb({ matchLive: ftMatch({ phase: 'ht', score: null }), gauge: seedGauge() }), 1);
    const res = await cannonRollup(db, 1_700_000_000_000);
    expect(res.lorePublished).toBe(true);
    const entry = lore(db)[0];
    // The ft snapshot is captured by the rollup's own captureGaugeArc.
    expect(entry.moodArc.samples.some((s) => s.t === 'ft')).toBe(true);
  });
});

// ── Phase 4: AI-verified news gate (cron step) ───────────────────────────────

describe('planCannonNews — config-gated news step', () => {
  /** A tiny app_feeds-only fake (the news step only touches app_feeds). */
  function newsDb(seedNews?: NewsPayload) {
    const feeds = new Map<string, Record<string, unknown>>();
    if (seedNews) {
      feeds.set('cannon:news', {
        id: 'cannon:news', app_slug: 'cannon', feed_id: 'news', data_schema: 'cannon.news.v1',
        sequence: 1, updated_at: new Date(0).toISOString(), stale_after: null, hash: 'fnv1a:seed',
        source_kind: 'manual', source_name: 'seed', payload: JSON.stringify(seedNews), created_at: 0,
      });
    }
    const db = {
      feeds,
      prepare(sql: string) {
        let args: unknown[] = [];
        const stmt = {
          bind(...a: unknown[]) { args = a; return stmt; },
          async all() { return { results: [] }; },
          async first() {
            if (sql.includes('SELECT * FROM app_feeds WHERE app_slug')) {
              for (const r of feeds.values()) if (r.app_slug === args[0] && r.feed_id === args[1]) return r;
              return null;
            }
            if (sql.includes('SELECT sequence, hash')) {
              const r = feeds.get(String(args[0]));
              return r ? { sequence: r.sequence, hash: r.hash } : null;
            }
            return null;
          },
          async run() {
            const keys = ['id', 'app_slug', 'feed_id', 'data_schema', 'sequence', 'updated_at', 'stale_after', 'hash', 'source_kind', 'source_name', 'payload', 'created_at'];
            const row: Record<string, unknown> = {};
            keys.forEach((k, i) => (row[k] = args[i]));
            feeds.set(String(row.id), row);
            return { meta: { changes: 1 } };
          },
        };
        return stmt;
      },
    };
    return db as unknown as Parameters<typeof planCannonNews>[0] & { feeds: Map<string, Record<string, unknown>> };
  }

  function rawCandidate(over: Partial<RawCandidate> = {}): RawCandidate {
    return {
      id: 'c1', sourceName: 'BBC Sport', url: 'https://bbc.co.uk/x',
      title: 'Arsenal sign midfielder on five-year deal',
      text: 'Arsenal complete a signing.', publishedAt: '2026-06-10T09:00:00Z', ...over,
    };
  }

  const mockGateway: NewsGateway = {
    summarise: async (c) => ({ title: c.title, body: `Summary: ${c.title}` }),
    verify: async (_s, corroborating) => ({
      confidence: 0.95,
      corroboratingSources: corroborating.map((c) => c.sourceName),
      faithful: true,
    }),
  };

  const news = (db: ReturnType<typeof newsDb>): NewsPayload =>
    JSON.parse(String(db.feeds.get('cannon:news')?.payload ?? '{"items":[]}')) as NewsPayload;

  it('no-ops in manual mode (gateway null) — publishes nothing', async () => {
    const db = newsDb();
    const res = await planCannonNews(db, 1_700_000_000_000, { gateway: null, candidates: [rawCandidate()] });
    expect(res.published).toBe(false);
    expect(res.cards).toBe(0);
    expect(db.feeds.has('cannon:news')).toBe(false);
  });

  it('no-ops when there are no candidates even with a gateway', async () => {
    const db = newsDb();
    const res = await planCannonNews(db, 1_700_000_000_000, { gateway: mockGateway, candidates: [] });
    expect(res.published).toBe(false);
    expect(db.feeds.has('cannon:news')).toBe(false);
  });

  it('rebuilds a missing Today dispatch from existing verified cards', async () => {
    const seed: NewsPayload = {
      items: [
        {
          id: 'verified-world-cup',
          title: 'Arsenal players start World Cup opener',
          summary: 'Two independent reports say Arsenal players were named in the matchday squad.',
          source: 'BBC Sport, The Guardian',
          sources: 2,
          verified: true,
          publishedAt: '2026-06-25T08:00:00Z',
        } as unknown as NewsPayload['items'][number],
      ],
      today: null,
    };
    const db = newsDb(seed);

    const res = await planCannonNews(db, 1_782_374_400_000, { gateway: mockGateway, candidates: [] });

    expect(res.published).toBe(true);
    expect(news(db).today?.id).toBe('today-live-2026-06-25');
    expect(news(db).today?.lead.id).toBe('live-verified-world-cup');
    expect(news(db).today?.lead.category).toBe('lead');
    expect(news(db).today?.changes).toEqual([]);
  });

  it('publishes vetted cards when a gateway + 2-source story are supplied', async () => {
    const db = newsDb();
    const res = await planCannonNews(db, 1_700_000_000_000, {
      gateway: mockGateway,
      candidates: [
        rawCandidate({ id: 'a', sourceName: 'BBC Sport', url: 'https://bbc.co.uk/x', text: 'Arsenal have completed the transfer for a reported fee.' }),
        // Distinct outlet (different registered domain) + independently-written
        // body so de-syndication counts it as a genuinely independent source.
        rawCandidate({ id: 'b', sourceName: 'The Athletic', url: 'https://theathletic.com/y', title: 'Arsenal sign a midfielder on five-year deal', text: 'Arteta confirmed the midfielder passed a medical at the training ground.' }),
      ],
    });
    expect(res.published).toBe(true);
    expect(res.cards).toBe(1);
    const items = news(db).items;
    expect(items).toHaveLength(1);
    expect(items[0].verified).toBe(true);
    expect(items[0].sources).toBe(2);
    expect(items[0]).not.toHaveProperty('url');
    expect(news(db).today?.lead.title).toContain('Arsenal sign');
    expect(news(db).today?.lead.source).toContain('BBC Sport');
  });

  it('publishes a one-source daily card as reported, never verified', async () => {
    const db = newsDb();
    const res = await planCannonNews(db, 1_700_000_000_000, {
      gateway: mockGateway,
      candidates: [
        rawCandidate({
          id: 'world-cup-havertz',
          sourceName: 'BBC Sport',
          url: 'https://bbc.co.uk/sport/world-cup',
          title: 'Havertz starts Germany World Cup opener',
          text: 'Arsenal forward Kai Havertz is named in Germany’s starting XI at the World Cup.',
        }),
      ],
    });

    expect(res.published).toBe(true);
    expect(res.cards).toBe(1);
    const item = news(db).items[0];
    expect(item.sources).toBe(1);
    expect(item.verified).toBe(false);
    expect(news(db).today?.lead.certainty).toBe('reported');
    expect(news(db).today?.lead.category).toBe('lead');
  });

  it('preserves legacy editorial (url-carrying) items alongside vetted cards', async () => {
    const seed: NewsPayload = {
      items: [
        // an editorial item with a url (manual) must survive
        { id: 'ed1', title: 'Editorial', summary: 'A linked piece', source: 'Club site',
          publishedAt: '2026-06-01T00:00:00Z', url: 'https://arsenal.com/x' } as unknown as NewsPayload['items'][number],
      ],
    };
    const db = newsDb(seed);
    await planCannonNews(db, 1_700_000_000_000, {
      gateway: mockGateway,
      candidates: [
        rawCandidate({ id: 'a', sourceName: 'BBC Sport', url: 'https://bbc.co.uk/x', text: 'Arsenal have completed the transfer for a reported fee.' }),
        rawCandidate({ id: 'b', sourceName: 'The Athletic', url: 'https://theathletic.com/y', title: 'Arsenal sign a midfielder on five-year deal', text: 'Arteta confirmed the midfielder passed a medical at the training ground.' }),
      ],
    });
    const items = news(db).items;
    expect(items.some((i) => i.id === 'ed1')).toBe(true); // editorial kept
    expect(items.some((i) => i.verified === true)).toBe(true); // vetted card added
    expect(news(db).today?.lead.certainty).toBe('verified');
  });

  it('publishes a conservative reported fallback when the AI gate holds every current item', async () => {
    const db = newsDb();
    const faithlessGateway: NewsGateway = {
      summarise: async (c) => ({ title: c.title, body: `Summary: ${c.title}` }),
      verify: async () => ({ confidence: 0.95, corroboratingSources: ['BBC Sport'], faithful: false }),
    };
    const res = await planCannonNews(db, 1_700_000_000_000, {
      gateway: faithlessGateway,
      candidates: [rawCandidate({ id: 'solo', sourceName: 'BBC Sport' })], // single source
    });
    expect(res.published).toBe(true);
    expect(res.cards).toBe(1);
    expect(news(db).items[0]).toMatchObject({
      id: 'reported-solo',
      source: 'BBC Sport',
      sources: 1,
      verified: false,
    });
    expect(news(db).today?.lead.certainty).toBe('unconfirmed');
  });
});

describe('cannonIngest — news step wiring', () => {
  function fakeDb(rows: Map<string, Record<string, unknown>>) {
    return {
      prepare(sql: string) {
        let args: unknown[] = [];
        const stmt = {
          bind(...a: unknown[]) { args = a; return stmt; },
          async all() { return { results: [] }; },
          async first() {
            if (sql.includes('SELECT * FROM app_feeds WHERE app_slug')) {
              for (const r of rows.values()) if (r.app_slug === args[0] && r.feed_id === args[1]) return r;
              return null;
            }
            if (sql.includes('SELECT sequence, hash')) {
              const r = rows.get(String(args[0]));
              return r ? { sequence: r.sequence, hash: r.hash } : null;
            }
            return null;
          },
          async run() {
            if (sql.includes('app_feeds')) {
              const keys = ['id', 'app_slug', 'feed_id', 'data_schema', 'sequence', 'updated_at', 'stale_after', 'hash', 'source_kind', 'source_name', 'payload', 'created_at'];
              const row: Record<string, unknown> = {};
              keys.forEach((k, i) => (row[k] = args[i]));
              rows.set(String(row.id), row);
              return { success: true };
            }
            return { success: true, meta: { changes: 0 } };
          },
        };
        return stmt;
      },
    } as never;
  }

  function seedFixtures(nowMs: number): Map<string, Record<string, unknown>> {
    const fixtures: FixturesPayload = { season: '2026/27', fixtures: [fixture()] };
    const rows = new Map<string, Record<string, unknown>>();
    rows.set('cannon:fixtures', {
      id: 'cannon:fixtures', app_slug: 'cannon', feed_id: 'fixtures', data_schema: 'cannon.fixtures.v1',
      sequence: 1, updated_at: new Date(nowMs - 10 * M).toISOString(), stale_after: null,
      hash: 'fnv1a:seed', source_kind: 'manual', source_name: 'seed', payload: JSON.stringify(fixtures), created_at: nowMs,
    });
    return rows;
  }

  const mockGateway: NewsGateway = {
    summarise: async (c) => ({ title: c.title, body: `Summary: ${c.title}` }),
    verify: async (_s, corroborating) => ({
      confidence: 0.95,
      corroboratingSources: corroborating.map((c) => c.sourceName),
      faithful: true,
    }),
  };

  it('manual mode (gateway null) publishes no news feed', async () => {
    const nowMs = KO - 2 * H;
    const rows = seedFixtures(nowMs);
    const res = await cannonIngest(
      { DB: fakeDb(rows), CACHE: {} as never },
      { provider: null, nowMs, newsGateway: null, newsCandidates: [{ id: 'x', sourceName: 'BBC', title: 'T', text: 't', publishedAt: '2026-06-10T09:00:00Z' }] },
    );
    expect(res.newsPublished).toBe(false);
    expect(rows.has('cannon:news')).toBe(false);
  });

  it('publishes vetted news when a gateway + candidates are supplied', async () => {
    const nowMs = KO - 2 * H;
    const rows = seedFixtures(nowMs);
    const res = await cannonIngest(
      { DB: fakeDb(rows), CACHE: {} as never },
      {
        provider: null,
        nowMs,
        newsGateway: mockGateway,
        newsCandidates: [
          { id: 'a', sourceName: 'BBC Sport', title: 'Arsenal sign midfielder', text: 't', publishedAt: '2026-06-10T09:00:00Z' },
          { id: 'b', sourceName: 'The Athletic', title: 'Arsenal sign a midfielder', text: 't', publishedAt: '2026-06-10T10:00:00Z' },
        ],
      },
    );
    expect(res.newsPublished).toBe(true);
    const newsRow = rows.get('cannon:news');
    expect(newsRow).toBeDefined();
    const payload = JSON.parse(String(newsRow!.payload)) as NewsPayload;
    expect(payload.items[0].verified).toBe(true);
    expect(payload.items[0].sources).toBe(2);
    expect(payload.today?.lead.title).toContain('Arsenal sign');
    expect(payload.today?.lead.certainty).toBe('verified');
  });

  it('records an AI usage event per summarise/verify call (central ledger wiring)', async () => {
    const nowMs = KO - 2 * H;
    const rows = seedFixtures(nowMs);
    const usages: Array<{ taskKey: string }> = [];
    await cannonIngest(
      { DB: fakeDb(rows), CACHE: {} as never },
      {
        provider: null,
        nowMs,
        newsGateway: mockGateway,
        newsCandidates: [
          { id: 'a', sourceName: 'BBC Sport', url: 'https://bbc.co.uk/x', title: 'Arsenal sign midfielder', text: 'Arsenal complete the transfer for a fee.', publishedAt: '2026-06-10T09:00:00Z' },
          { id: 'b', sourceName: 'The Athletic', url: 'https://theathletic.com/y', title: 'Arsenal sign a midfielder', text: 'Arteta confirmed the midfielder passed a medical.', publishedAt: '2026-06-10T10:00:00Z' },
        ],
        recordAiUsage: (u) => { usages.push(u); },
      },
    );
    expect(usages.length).toBeGreaterThan(0);
    expect(usages.some((u) => u.taskKey === 'summarise')).toBe(true);
    expect(usages.some((u) => u.taskKey === 'verify')).toBe(true);
  });
});
