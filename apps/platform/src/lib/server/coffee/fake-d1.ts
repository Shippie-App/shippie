/**
 * In-memory fake of the D1 surface the /api/apps/coffee/* routes touch.
 * Test-only: pattern-matches the exact SQL those routes issue, so a change
 * to a route's SQL must be mirrored here (the route tests will fail loudly
 * if a statement goes unrecognised).
 *
 * Operations implemented as real JS logic (not SQL execution):
 *   - UPSERT keyed on (anon_key, kind, client_id) — preserves status/report_count/created_at
 *   - Explore: filter by process/origin/q-substring/kind/status, cursor-paged newest-first
 *   - Report: INSERT OR IGNORE, count DISTINCT IPs, auto-hide at threshold
 *   - DELETE by (anon_key, kind, client_id)
 *
 * The UPSERT tuple — (anon_key, kind, client_id) — MUST exactly equal
 * migration 0117's UNIQUE constraint. The mock cannot catch a mismatch, so
 * they are kept identical by construction (same column list, same order).
 */

import { COFFEE_REPORT_HIDE_THRESHOLD } from './index';

export interface ShareRec {
  id: string;
  anon_key: string;
  handle: string | null;
  kind: string;
  client_id: string;
  title: string;
  process: string | null;
  origin: string | null;
  payload: string;
  status: string;
  report_count: number;
  created_at: number;
  updated_at: number;
}

export interface ShareReportRec {
  share_id: string;
  anon_key: string;
  reason: string;
  created_at: number;
  reporter_ip: string | null;
}

export function fakeCoffeeDb(
  seed: { shares?: ShareRec[]; reports?: ShareReportRec[] } = {},
) {
  const shares: ShareRec[] = [...(seed.shares ?? [])];
  const reports: ShareReportRec[] = [...(seed.reports ?? [])];

  function all(sql: string, args: unknown[]): unknown[] {
    // Explore query: status='visible', optional filters, cursor, newest-first paged.
    // Unique marker: ORDER BY created_at DESC, id DESC
    if (sql.includes('ORDER BY created_at DESC, id DESC')) {
      const [filterProcess, filterOrigin, filterKind, filterQ, cursorTs, cursorId, limit] = args as [
        string | null, string | null, string | null, string | null,
        number | null, string | null, number,
      ];

      let rows = shares.filter((s) => s.status === 'visible');

      if (filterProcess !== null) rows = rows.filter((s) => s.process === filterProcess);
      if (filterOrigin !== null) rows = rows.filter((s) => s.origin === filterOrigin);
      if (filterKind !== null) rows = rows.filter((s) => s.kind === filterKind);
      if (filterQ !== null) {
        const q = filterQ.toLowerCase();
        rows = rows.filter(
          (s) =>
            s.title.toLowerCase().includes(q) ||
            (s.process ?? '').toLowerCase().includes(q) ||
            (s.origin ?? '').toLowerCase().includes(q),
        );
      }

      // Cursor: items strictly before (created_at, id) in DESC order.
      if (cursorTs !== null && cursorId !== null) {
        rows = rows.filter(
          (s) => s.created_at < cursorTs || (s.created_at === cursorTs && s.id < cursorId),
        );
      }

      // Sort newest-first, id DESC as tiebreaker.
      rows = rows.sort((a, b) =>
        b.created_at !== a.created_at ? b.created_at - a.created_at : b.id < a.id ? -1 : 1,
      );

      return rows.slice(0, limit);
    }

    throw new Error(`fakeCoffeeDb: unrecognised all() SQL: ${sql}`);
  }

  function first(sql: string, args: unknown[]): unknown {
    // SELECT id FROM coffee_shares WHERE anon_key = ?1 AND kind = ?2 AND client_id = ?3
    // Used before UPSERT to recover the stable id of an existing row.
    if (sql.includes('SELECT id FROM coffee_shares WHERE anon_key')) {
      const s = shares.find(
        (s) => s.anon_key === args[0] && s.kind === args[1] && s.client_id === args[2],
      );
      return s ? { id: s.id } : null;
    }

    // SELECT id, status FROM coffee_shares WHERE id = ?1
    // Used by the report route to verify the share exists.
    if (sql.includes('SELECT id, status FROM coffee_shares WHERE id')) {
      const s = shares.find((s) => s.id === args[0]);
      return s ? { id: s.id, status: s.status } : null;
    }

    // SELECT COUNT(DISTINCT reporter_ip) AS n FROM coffee_share_reports WHERE share_id = ?1
    if (sql.includes('COUNT(DISTINCT reporter_ip)')) {
      // NULL reporter_ip is excluded from DISTINCT COUNT (SQL semantics).
      const ips = new Set(
        reports
          .filter((r) => r.share_id === args[0] && (r.reporter_ip ?? null) !== null)
          .map((r) => r.reporter_ip),
      );
      return { n: ips.size };
    }

    throw new Error(`fakeCoffeeDb: unrecognised first() SQL: ${sql}`);
  }

  function run(sql: string, args: unknown[]): number {
    // UPSERT: INSERT ... ON CONFLICT(anon_key, kind, client_id) DO UPDATE SET ...
    // Preserves status, report_count, created_at on conflict (update fields only).
    if (sql.includes('ON CONFLICT(anon_key, kind, client_id)')) {
      const [id, anon_key, handle, kind, client_id, title, process, origin, payload, , , created_at, updated_at] =
        args as [string, string, string | null, string, string, string, string | null, string | null, string, string, number, number, number];
      const existing = shares.findIndex(
        (s) => s.anon_key === anon_key && s.kind === kind && s.client_id === client_id,
      );
      if (existing >= 0) {
        // Update content fields only — preserve status, report_count, created_at.
        shares[existing].handle = handle;
        shares[existing].title = title;
        shares[existing].process = process;
        shares[existing].origin = origin;
        shares[existing].payload = payload;
        shares[existing].updated_at = updated_at;
      } else {
        shares.push({
          id,
          anon_key,
          handle,
          kind,
          client_id,
          title,
          process,
          origin,
          payload,
          status: 'visible',
          report_count: 0,
          created_at,
          updated_at,
        });
      }
      return 1;
    }

    // DELETE FROM coffee_shares WHERE anon_key = ?1 AND kind = ?2 AND client_id = ?3
    if (sql.includes('DELETE FROM coffee_shares WHERE anon_key')) {
      const i = shares.findIndex(
        (s) => s.anon_key === args[0] && s.kind === args[1] && s.client_id === args[2],
      );
      if (i >= 0) {
        shares.splice(i, 1);
        return 1;
      }
      return 0;
    }

    // INSERT OR IGNORE INTO coffee_share_reports (share_id, anon_key, reason, created_at, reporter_ip)
    // PK (share_id, anon_key): idempotent, one report per key per share.
    if (sql.includes('INSERT OR IGNORE INTO coffee_share_reports')) {
      const exists = reports.some(
        (r) => r.share_id === args[0] && r.anon_key === args[1],
      );
      if (!exists) {
        reports.push({
          share_id: args[0] as string,
          anon_key: args[1] as string,
          reason: args[2] as string,
          created_at: args[3] as number,
          reporter_ip: (args[4] as string | null) ?? null,
        });
        return 1;
      }
      return 0;
    }

    // UPDATE coffee_shares SET report_count = (SELECT COUNT(*) FROM coffee_share_reports WHERE share_id = ?1)[, status = 'hidden'] WHERE id = ?1
    if (sql.includes('UPDATE coffee_shares SET report_count')) {
      const s = shares.find((s) => s.id === args[0]);
      if (s) {
        s.report_count = reports.filter((r) => r.share_id === args[0]).length;
        if (sql.includes("status = 'hidden'")) s.status = 'hidden';
      }
      return 0;
    }

    throw new Error(`fakeCoffeeDb: unrecognised run() SQL: ${sql}`);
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
    shares,
    reports,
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
