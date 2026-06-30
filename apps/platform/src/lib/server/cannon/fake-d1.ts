/**
 * In-memory fake of the D1 surface the /api/cannon/* routes touch.
 * Test-only: pattern-matches the exact SQL those routes issue, so a change
 * to a route's SQL must be mirrored here (the route tests will fail loudly
 * if a statement goes unrecognised).
 */

export interface TakeRec {
  id: string;
  handle: string;
  anon_key: string;
  thread: string;
  text: string;
  match_id?: string | null;
  parent_id?: string | null;
  status?: string;
  report_count?: number;
  up: number;
  down: number;
  created_at: number;
  archived_at?: number | null;
}

export interface VoteRec {
  take_id: string;
  anon_key: string;
  dir: number;
  created_at: number;
}

export interface GaugeRec {
  match_id: string;
  anon_key: string;
  rating: number | null;
  mood: string | null;
  moment: string | null;
  updated_at: number;
}

export interface ReportRec {
  take_id: string;
  anon_key: string;
  reason: string;
  created_at: number;
  reporter_ip?: string | null;
}

export interface PredictionRec {
  match_id: string;
  anon_key: string;
  pick: string;
  created_at: number;
}

export interface GaugeArcRec {
  match_id: string;
  phase: string;
  avg: number | null;
  moods_json: string | null;
  n: number;
  at: number;
}

export interface HandleRec {
  anon_key: string;
  handle: string;
  handle_lower: string;
  created_at: number;
  updated_at: number;
}

export interface ContribRec {
  id: string;
  kind: string;
  subject_id: string;
  anon_key: string;
  body: string;
  status?: string;
  created_at: string;
}

export function fakeCannonDb(seed: {
  takes?: TakeRec[];
  votes?: VoteRec[];
  gauge?: GaugeRec[];
  reports?: ReportRec[];
  predictions?: PredictionRec[];
  handles?: HandleRec[];
  gaugeArc?: GaugeArcRec[];
  contributions?: ContribRec[];
} = {}) {
  const takes: TakeRec[] = [...(seed.takes ?? [])];
  const votes: VoteRec[] = [...(seed.votes ?? [])];
  const gauge: GaugeRec[] = [...(seed.gauge ?? [])];
  const reports: ReportRec[] = [...(seed.reports ?? [])];
  const predictions: PredictionRec[] = [...(seed.predictions ?? [])];
  const handles: HandleRec[] = [...(seed.handles ?? [])];
  const gaugeArc: GaugeArcRec[] = [...(seed.gaugeArc ?? [])];
  const contributions: ContribRec[] = [...(seed.contributions ?? [])];

  const statusOf = (t: TakeRec) => t.status ?? 'visible';

  function all(sql: string, args: unknown[]): unknown[] {
    const notArchived = (t: TakeRec) => (t.archived_at ?? null) === null;
    // Standout takes for the lore rollup: match_id=?1 AND parent_id IS NULL AND
    // status='visible' ORDER BY up DESC, created_at ASC LIMIT ?2
    if (sql.includes('ORDER BY up DESC')) {
      const limit = args[1] as number;
      return takes
        .filter((t) => t.match_id === args[0] && t.parent_id == null && statusOf(t) === 'visible')
        .sort((a, b) => (b.up - a.up) || (a.created_at - b.created_at))
        .slice(0, limit)
        .map((t) => ({ id: t.id, handle: t.handle, text: t.text, up: t.up }));
    }
    // Gauge-arc rows for the rollup: phase, avg, moods_json, n WHERE match_id=?1
    if (sql.includes('FROM cannon_gauge_arc')) {
      return gaugeArc
        .filter((a) => a.match_id === args[0])
        .map((a) => ({ phase: a.phase, avg: a.avg, moods_json: a.moods_json, n: a.n }));
    }
    // Replies for a parent: status='visible' AND archived_at IS NULL AND parent_id = ?1
    // ORDER BY created_at DESC LIMIT ?2 (newest-first; the route reverses to ascending).
    if (sql.includes('parent_id = ?1')) {
      const limit = (args[1] as number) ?? Infinity;
      return takes
        .filter((t) => statusOf(t) === 'visible' && notArchived(t) && t.parent_id === args[0])
        .sort((a, b) => b.created_at - a.created_at)
        .slice(0, limit);
    }
    // Batched replies: status='visible' AND archived_at IS NULL AND parent_id IN (?1,?2,…)
    // ORDER BY created_at DESC (no LIMIT — the route caps per-parent + reverses).
    if (sql.includes('parent_id IN (')) {
      const parentIds = new Set(args.map((a) => String(a)));
      return takes
        .filter(
          (t) =>
            statusOf(t) === 'visible' &&
            notArchived(t) &&
            t.parent_id != null &&
            parentIds.has(String(t.parent_id)),
        )
        .sort((a, b) => b.created_at - a.created_at);
    }
    // Reported-hidden stubs: status='hidden' AND parent_id IS NULL AND report_count >= ? [thread][match] LIMIT
    if (sql.includes("status = 'hidden'") && sql.includes('report_count >=')) {
      let i = 0;
      const threshold = args[i++] as number;
      let rows = takes.filter(
        (t) => statusOf(t) === 'hidden' && notArchived(t) && t.parent_id == null && (t.report_count ?? 0) >= threshold,
      );
      if (sql.includes('thread = ?')) {
        const th = args[i++];
        rows = rows.filter((t) => t.thread === th);
      }
      if (sql.includes('match_id = ?')) {
        const m = args[i++];
        rows = rows.filter((t) => t.match_id === m);
      }
      const limit = args[i] as number;
      return rows
        .sort((a, b) => b.created_at - a.created_at)
        .slice(0, limit)
        .map((t) => ({ id: t.id, report_count: t.report_count ?? 0, created_at: t.created_at }));
    }
    // Pile-on dampener window: match_id = ?1 AND created_at >= ?2
    if (sql.includes('created_at >= ?2')) {
      const m = args[0];
      const since = args[1] as number;
      return takes
        .filter((t) => t.match_id === m && t.created_at >= since)
        .sort((a, b) => b.created_at - a.created_at)
        .slice(0, 200)
        .map((t) => ({ text: t.text, created_at: t.created_at, anon_key: t.anon_key }));
    }
    // Visible top-level list: status='visible' AND parent_id IS NULL [thread][match] LIMIT
    if (sql.includes("status = 'visible'") && sql.includes('parent_id IS NULL')) {
      let rows = takes.filter((t) => statusOf(t) === 'visible' && notArchived(t) && t.parent_id == null);
      let i = 0;
      if (sql.includes('thread = ?')) {
        const th = args[i++];
        rows = rows.filter((t) => t.thread === th);
      }
      if (sql.includes('match_id = ?')) {
        const m = args[i++];
        rows = rows.filter((t) => t.match_id === m);
      }
      const limit = args[i] as number;
      return rows.sort((a, b) => b.created_at - a.created_at).slice(0, limit);
    }
    if (sql.includes('SELECT take_id, dir FROM cannon_votes')) {
      const ids = new Set(args.slice(1) as string[]);
      return votes
        .filter((v) => v.anon_key === args[0] && ids.has(v.take_id))
        .map((v) => ({ take_id: v.take_id, dir: v.dir }));
    }
    if (sql.includes('SELECT mood, COUNT(*)')) {
      const counts = new Map<string, number>();
      for (const g of gauge) {
        if (g.match_id === args[0] && g.mood != null) {
          counts.set(g.mood, (counts.get(g.mood) ?? 0) + 1);
        }
      }
      return [...counts.entries()].map(([mood, n]) => ({ mood, n }));
    }
    if (sql.includes('SELECT pick, COUNT(*)')) {
      const counts = new Map<string, number>();
      for (const p of predictions) {
        if (p.match_id === args[0]) counts.set(p.pick, (counts.get(p.pick) ?? 0) + 1);
      }
      return [...counts.entries()].map(([pick, n]) => ({ pick, n }));
    }
    // Contributions — own rows: kind=?1 AND subject_id=?2 AND anon_key=?3
    // (checked BEFORE the verified-only branch since this SQL also names kind+subject_id).
    if (sql.includes('FROM cannon_contributions') && sql.includes('anon_key = ?3')) {
      const statusOfC = (c: ContribRec) => c.status ?? 'pending';
      return contributions
        .filter((c) => c.kind === args[0] && c.subject_id === args[1] && c.anon_key === args[2])
        .sort((a, b) => (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : 0))
        .map((c) => ({
          id: c.id,
          kind: c.kind,
          subject_id: c.subject_id,
          body: c.body,
          status: statusOfC(c),
          created_at: c.created_at,
        }));
    }
    // Contributions — public view: kind=?1 AND subject_id=?2 AND status='verified'
    if (sql.includes('FROM cannon_contributions') && sql.includes("status = 'verified'")) {
      return contributions
        .filter((c) => c.kind === args[0] && c.subject_id === args[1] && (c.status ?? 'pending') === 'verified')
        .sort((a, b) => (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : 0))
        .map((c) => ({
          id: c.id,
          kind: c.kind,
          subject_id: c.subject_id,
          body: c.body,
          status: c.status ?? 'pending',
          created_at: c.created_at,
        }));
    }
    throw new Error(`fakeCannonDb: unrecognised all() SQL: ${sql}`);
  }

  function first(sql: string, args: unknown[]): unknown {
    // Match-closed guard: SELECT 1 ... WHERE match_id=?1 AND archived_at IS NOT NULL LIMIT 1
    if (sql.includes('archived_at IS NOT NULL')) {
      const closed = takes.some((t) => t.match_id === args[0] && (t.archived_at ?? null) !== null);
      return closed ? { closed: 1 } : null;
    }
    // Rollup take count: COUNT(*) AS n FROM cannon_takes WHERE match_id=?1 AND parent_id IS NULL AND status='visible'
    if (sql.includes('SELECT COUNT(*) AS n FROM cannon_takes')) {
      const n = takes.filter(
        (t) => t.match_id === args[0] && t.parent_id == null && statusOf(t) === 'visible',
      ).length;
      return { n };
    }
    if (sql.includes('SELECT created_at FROM cannon_takes WHERE anon_key')) {
      const mine = takes
        .filter((t) => t.anon_key === args[0])
        .sort((a, b) => b.created_at - a.created_at);
      return mine.length > 0 ? { created_at: mine[0].created_at } : null;
    }
    if (sql.includes('SELECT id, status, parent_id, thread, match_id FROM cannon_takes WHERE id')) {
      const t = takes.find((t) => t.id === args[0]);
      return t
        ? { id: t.id, status: statusOf(t), parent_id: t.parent_id ?? null, thread: t.thread, match_id: t.match_id ?? null }
        : null;
    }
    if (sql.includes('SELECT id, anon_key, status FROM cannon_takes WHERE id')) {
      const t = takes.find((t) => t.id === args[0]);
      return t ? { id: t.id, anon_key: t.anon_key, status: statusOf(t) } : null;
    }
    if (sql.includes('SELECT id, status FROM cannon_takes WHERE id')) {
      const t = takes.find((t) => t.id === args[0]);
      return t ? { id: t.id, status: statusOf(t) } : null;
    }
    if (sql.includes('SELECT up, down FROM cannon_takes WHERE id')) {
      const t = takes.find((t) => t.id === args[0]);
      return t ? { up: t.up, down: t.down } : null;
    }
    if (sql.includes('SELECT dir FROM cannon_votes')) {
      const v = votes.find((v) => v.take_id === args[0] && v.anon_key === args[1]);
      return v ? { dir: v.dir } : null;
    }
    if (sql.includes('ROUND(AVG(rating)')) {
      const rated = gauge.filter((g) => g.match_id === args[0] && g.rating != null);
      if (rated.length === 0) return { avg: null, count: 0 };
      const avg =
        Math.round((rated.reduce((s, g) => s + (g.rating as number), 0) / rated.length) * 10) / 10;
      return { avg, count: rated.length };
    }
    if (sql.includes('SELECT rating, mood, moment FROM cannon_gauge')) {
      const g = gauge.find((g) => g.match_id === args[0] && g.anon_key === args[1]);
      return g ? { rating: g.rating, mood: g.mood, moment: g.moment } : null;
    }
    if (sql.includes('SELECT COUNT(DISTINCT reporter_ip) AS n FROM cannon_reports')) {
      // SQL COUNT(DISTINCT x) ignores NULLs; mirror that.
      const ips = new Set(
        reports
          .filter((r) => r.take_id === args[0] && (r.reporter_ip ?? null) !== null)
          .map((r) => r.reporter_ip),
      );
      return { n: ips.size };
    }
    if (sql.includes('SELECT COUNT(*) AS n FROM cannon_reports')) {
      return { n: reports.filter((r) => r.take_id === args[0]).length };
    }
    if (sql.includes('SELECT pick FROM cannon_predictions')) {
      const p = predictions.find((p) => p.match_id === args[0] && p.anon_key === args[1]);
      return p ? { pick: p.pick } : null;
    }
    if (sql.includes('SELECT anon_key FROM cannon_handles WHERE handle_lower')) {
      const h = handles.find((h) => h.handle_lower === args[0]);
      return h ? { anon_key: h.anon_key } : null;
    }
    if (sql.includes('SELECT handle FROM cannon_handles WHERE anon_key')) {
      const h = handles.find((h) => h.anon_key === args[0]);
      return h ? { handle: h.handle } : null;
    }
    throw new Error(`fakeCannonDb: unrecognised first() SQL: ${sql}`);
  }

  function run(sql: string, args: unknown[]): number {
    // FT-rollup archive: UPDATE cannon_takes SET archived_at=?1 WHERE match_id=?2 AND archived_at IS NULL
    if (sql.includes('SET archived_at')) {
      let changes = 0;
      for (const t of takes) {
        if (t.match_id === args[1] && (t.archived_at ?? null) === null) {
          t.archived_at = args[0] as number;
          changes++;
        }
      }
      return changes;
    }
    // Gauge-arc snapshot: INSERT ... ON CONFLICT(match_id, phase) DO NOTHING
    if (sql.includes('INSERT INTO cannon_gauge_arc')) {
      const exists = gaugeArc.some((a) => a.match_id === args[0] && a.phase === args[1]);
      if (!exists) {
        gaugeArc.push({
          match_id: args[0] as string,
          phase: args[1] as string,
          avg: (args[2] as number | null) ?? null,
          moods_json: (args[3] as string | null) ?? null,
          n: args[4] as number,
          at: args[5] as number,
        });
      }
      return 0;
    }
    if (sql.includes('INSERT INTO cannon_takes')) {
      takes.push({
        id: args[0] as string,
        handle: args[1] as string,
        anon_key: args[2] as string,
        thread: args[3] as string,
        text: args[4] as string,
        match_id: (args[5] as string | null) ?? null,
        parent_id: (args[6] as string | null) ?? null,
        status: 'visible',
        report_count: 0,
        up: 0,
        down: 0,
        created_at: args[7] as number,
        archived_at: null,
      });
      return 0;
    }
    if (sql.includes('DELETE FROM cannon_votes')) {
      const i = votes.findIndex((v) => v.take_id === args[0] && v.anon_key === args[1]);
      if (i >= 0) votes.splice(i, 1);
      return 0;
    }
    if (sql.includes('INSERT INTO cannon_votes')) {
      const existing = votes.find((v) => v.take_id === args[0] && v.anon_key === args[1]);
      if (existing) {
        existing.dir = args[2] as number;
        existing.created_at = args[3] as number;
      } else {
        votes.push({
          take_id: args[0] as string,
          anon_key: args[1] as string,
          dir: args[2] as number,
          created_at: args[3] as number,
        });
      }
      return 0;
    }
    if (sql.includes('UPDATE cannon_takes SET up = MAX')) {
      const t = takes.find((t) => t.id === args[0]);
      if (t) {
        t.up = Math.max(0, t.up + (args[1] as number));
        t.down = Math.max(0, t.down + (args[2] as number));
      }
      return 0;
    }
    if (sql.includes('INSERT INTO cannon_gauge')) {
      const existing = gauge.find((g) => g.match_id === args[0] && g.anon_key === args[1]);
      if (existing) {
        existing.rating = args[2] as number | null;
        existing.mood = args[3] as string | null;
        existing.moment = args[4] as string | null;
        existing.updated_at = args[5] as number;
      } else {
        gauge.push({
          match_id: args[0] as string,
          anon_key: args[1] as string,
          rating: args[2] as number | null,
          mood: args[3] as string | null,
          moment: args[4] as string | null,
          updated_at: args[5] as number,
        });
      }
      return 0;
    }
    if (sql.includes('INSERT OR IGNORE INTO cannon_reports')) {
      // (take_id, anon_key) PRIMARY KEY: one report per key, like real D1.
      const exists = reports.some((r) => r.take_id === args[0] && r.anon_key === args[1]);
      if (!exists) {
        reports.push({
          take_id: args[0] as string,
          anon_key: args[1] as string,
          reason: args[2] as string,
          created_at: args[3] as number,
          reporter_ip: (args[4] as string | null) ?? null,
        });
      }
      return 0;
    }
    if (sql.includes("UPDATE cannon_takes SET status = 'removed'")) {
      const t = takes.find((t) => t.id === args[0]);
      if (t) t.status = 'removed';
      return 0;
    }
    if (sql.includes('UPDATE cannon_takes SET report_count')) {
      const t = takes.find((t) => t.id === args[0]);
      if (t) {
        // The handler now derives report_count via a subquery (COUNT(*) of the
        // take's reports) rather than a bound value — mirror that here.
        t.report_count = reports.filter((r) => r.take_id === args[0]).length;
        if (sql.includes("status = 'hidden'")) t.status = 'hidden';
      }
      return 0;
    }
    if (sql.includes('DELETE FROM cannon_predictions')) {
      const i = predictions.findIndex((p) => p.match_id === args[0] && p.anon_key === args[1]);
      if (i >= 0) predictions.splice(i, 1);
      return 0;
    }
    if (sql.includes('INSERT INTO cannon_predictions')) {
      const existing = predictions.find((p) => p.match_id === args[0] && p.anon_key === args[1]);
      if (existing) {
        existing.pick = args[2] as string;
        existing.created_at = args[3] as number;
      } else {
        predictions.push({
          match_id: args[0] as string,
          anon_key: args[1] as string,
          pick: args[2] as string,
          created_at: args[3] as number,
        });
      }
      return 0;
    }
    if (sql.includes('INSERT INTO cannon_handles')) {
      // Enforce the UNIQUE(handle_lower) backstop, like real D1.
      const lower = args[2] as string;
      const clash = handles.find((h) => h.handle_lower === lower && h.anon_key !== args[0]);
      if (clash) throw new Error('UNIQUE constraint failed: cannon_handles.handle_lower');
      const existing = handles.find((h) => h.anon_key === args[0]);
      if (existing) {
        existing.handle = args[1] as string;
        existing.handle_lower = lower;
        existing.updated_at = args[3] as number;
      } else {
        handles.push({
          anon_key: args[0] as string,
          handle: args[1] as string,
          handle_lower: lower,
          created_at: args[3] as number,
          updated_at: args[3] as number,
        });
      }
      return 0;
    }
    // Contributions: INSERT INTO cannon_contributions (id, kind, subject_id, anon_key, body, status, created_at)
    if (sql.includes('INSERT INTO cannon_contributions')) {
      contributions.push({
        id: args[0] as string,
        kind: args[1] as string,
        subject_id: args[2] as string,
        anon_key: args[3] as string,
        body: args[4] as string,
        status: 'pending',
        created_at: args[5] as string,
      });
      return 0;
    }
    throw new Error(`fakeCannonDb: unrecognised run() SQL: ${sql}`);
  }

  function statement(sql: string, args: unknown[]) {
    return {
      all: async () => ({ results: all(sql, args) }),
      first: async () => first(sql, args),
      run: async () => {
        const changes = run(sql, args);
        return { meta: { changes } };
      },
    };
  }

  return {
    takes,
    votes,
    gauge,
    reports,
    predictions,
    handles,
    gaugeArc,
    contributions,
    prepare(sql: string) {
      return {
        ...statement(sql, []),
        bind: (...args: unknown[]) => statement(sql, args),
      };
    },
    async batch(stmts: Array<{ run: () => Promise<unknown> }>) {
      for (const s of stmts) await s.run();
      return [];
    },
  };
}
