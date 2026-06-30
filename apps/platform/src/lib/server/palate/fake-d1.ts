/**
 * In-memory fake of the D1 surface the /api/apps/palate/* routes touch.
 * Test-only: pattern-matches the exact SQL those routes issue, so a change
 * to a route's SQL must be mirrored here (the route tests will fail loudly
 * if a statement goes unrecognised).
 *
 * Operations implemented as real JS logic (not SQL execution):
 *   - UPSERT keyed on (anon_key, kind, client_id) — preserves
 *     status/report_count/import_count/created_at
 *   - Explore: filter by tag/q-substring/status, sort-aware cursor (newest =
 *     created_at, imported = import_count), id DESC tiebreaker, paged
 *   - Report: INSERT OR IGNORE, count DISTINCT IPs, auto-hide at threshold
 *   - Import: INSERT OR IGNORE into imports dedup table, bump import_count on a
 *     fresh insert only
 *   - DELETE by (anon_key, kind, client_id)
 *
 * The UPSERT tuple — (anon_key, kind, client_id) — MUST exactly equal
 * migration 0118's UNIQUE constraint. The mock cannot catch a mismatch, so
 * they are kept identical by construction (same column list, same order).
 */

export interface RecipeShareRec {
  id: string;
  anon_key: string;
  handle: string | null;
  kind: string;
  client_id: string;
  title: string;
  payload: string;
  tags: string | null;
  servings: number | null;
  status: string;
  report_count: number;
  import_count: number;
  created_at: number;
  updated_at: number;
}

export interface RecipeShareReportRec {
  share_id: string;
  anon_key: string;
  reason: string;
  created_at: number;
  reporter_ip: string | null;
}

export interface RecipeShareImportRec {
  share_id: string;
  anon_key: string;
  created_at: number;
}

export function fakePalateDb(
  seed: {
    shares?: RecipeShareRec[];
    reports?: RecipeShareReportRec[];
    imports?: RecipeShareImportRec[];
  } = {},
) {
  const shares: RecipeShareRec[] = [...(seed.shares ?? [])];
  const reports: RecipeShareReportRec[] = [...(seed.reports ?? [])];
  const imports: RecipeShareImportRec[] = [...(seed.imports ?? [])];

  function all(sql: string, args: unknown[]): unknown[] {
    // Explore query: status='visible', optional filters, sort-aware cursor, paged.
    // Two sort markers — newest (created_at) and imported (import_count). The
    // cursor compares against whichever column the active sort uses, id DESC tie.
    const byNewest = sql.includes('ORDER BY created_at DESC, id DESC');
    const byImported = sql.includes('ORDER BY import_count DESC, id DESC');
    if (byNewest || byImported) {
      const [filterTag, filterQ, cursorVal, cursorId, limit] = args as [
        string | null, string | null, number | null, string | null, number,
      ];

      let rows = shares.filter((s) => s.status === 'visible');

      if (filterTag !== null) {
        rows = rows.filter((s) => (s.tags ?? '').toLowerCase().includes(filterTag));
      }
      if (filterQ !== null) {
        const q = filterQ.toLowerCase();
        rows = rows.filter(
          (s) =>
            s.title.toLowerCase().includes(q) || (s.tags ?? '').toLowerCase().includes(q),
        );
      }

      const sortVal = (s: RecipeShareRec) => (byImported ? s.import_count : s.created_at);

      // Cursor: items strictly before (sortValue, id) in DESC order.
      if (cursorVal !== null && cursorId !== null) {
        rows = rows.filter(
          (s) => sortVal(s) < cursorVal || (sortVal(s) === cursorVal && s.id < cursorId),
        );
      }

      // Sort by the active column DESC, id DESC tiebreaker.
      rows = rows.sort((a, b) =>
        sortVal(b) !== sortVal(a) ? sortVal(b) - sortVal(a) : b.id < a.id ? -1 : 1,
      );

      return rows.slice(0, limit);
    }

    throw new Error(`fakePalateDb: unrecognised all() SQL: ${sql}`);
  }

  function first(sql: string, args: unknown[]): unknown {
    // SELECT id FROM palate_recipe_shares WHERE anon_key = ?1 AND kind = ?2 AND client_id = ?3
    if (sql.includes('SELECT id FROM palate_recipe_shares WHERE anon_key')) {
      const s = shares.find(
        (s) => s.anon_key === args[0] && s.kind === args[1] && s.client_id === args[2],
      );
      return s ? { id: s.id } : null;
    }

    // SELECT id, status FROM palate_recipe_shares WHERE id = ?1
    if (sql.includes('SELECT id, status FROM palate_recipe_shares WHERE id')) {
      const s = shares.find((s) => s.id === args[0]);
      return s ? { id: s.id, status: s.status } : null;
    }

    // SELECT COUNT(DISTINCT reporter_ip) AS n FROM palate_recipe_share_reports WHERE share_id = ?1
    if (sql.includes('COUNT(DISTINCT reporter_ip)')) {
      const ips = new Set(
        reports
          .filter((r) => r.share_id === args[0] && (r.reporter_ip ?? null) !== null)
          .map((r) => r.reporter_ip),
      );
      return { n: ips.size };
    }

    // SELECT import_count FROM palate_recipe_shares WHERE id = ?1
    if (sql.includes('SELECT import_count FROM palate_recipe_shares WHERE id')) {
      const s = shares.find((s) => s.id === args[0]);
      return s ? { import_count: s.import_count } : null;
    }

    throw new Error(`fakePalateDb: unrecognised first() SQL: ${sql}`);
  }

  function run(sql: string, args: unknown[]): number {
    // UPSERT: INSERT ... ON CONFLICT(anon_key, kind, client_id) DO UPDATE SET ...
    // Preserves status, report_count, import_count, created_at on conflict.
    if (sql.includes('ON CONFLICT(anon_key, kind, client_id)')) {
      const [id, anon_key, handle, kind, client_id, title, payload, tags, servings, , , , created_at, updated_at] =
        args as [
          string, string, string | null, string, string, string, string,
          string | null, number | null, string, number, number, number, number,
        ];
      const existing = shares.findIndex(
        (s) => s.anon_key === anon_key && s.kind === kind && s.client_id === client_id,
      );
      if (existing >= 0) {
        // Update content fields only — preserve status, report_count, import_count, created_at.
        shares[existing].handle = handle;
        shares[existing].title = title;
        shares[existing].payload = payload;
        shares[existing].tags = tags;
        shares[existing].servings = servings;
        shares[existing].updated_at = updated_at;
      } else {
        shares.push({
          id,
          anon_key,
          handle,
          kind,
          client_id,
          title,
          payload,
          tags,
          servings,
          status: 'visible',
          report_count: 0,
          import_count: 0,
          created_at,
          updated_at,
        });
      }
      return 1;
    }

    // DELETE FROM palate_recipe_shares WHERE anon_key = ?1 AND kind = ?2 AND client_id = ?3
    if (sql.includes('DELETE FROM palate_recipe_shares WHERE anon_key')) {
      const i = shares.findIndex(
        (s) => s.anon_key === args[0] && s.kind === args[1] && s.client_id === args[2],
      );
      if (i >= 0) {
        shares.splice(i, 1);
        return 1;
      }
      return 0;
    }

    // INSERT OR IGNORE INTO palate_recipe_share_reports (share_id, anon_key, reason, created_at, reporter_ip)
    if (sql.includes('INSERT OR IGNORE INTO palate_recipe_share_reports')) {
      const exists = reports.some((r) => r.share_id === args[0] && r.anon_key === args[1]);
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

    // INSERT OR IGNORE INTO palate_recipe_share_imports (share_id, anon_key, created_at)
    if (sql.includes('INSERT OR IGNORE INTO palate_recipe_share_imports')) {
      const exists = imports.some((r) => r.share_id === args[0] && r.anon_key === args[1]);
      if (!exists) {
        imports.push({
          share_id: args[0] as string,
          anon_key: args[1] as string,
          created_at: args[2] as number,
        });
        return 1;
      }
      return 0;
    }

    // UPDATE palate_recipe_shares SET import_count = import_count + 1 WHERE id = ?1
    if (sql.includes('UPDATE palate_recipe_shares SET import_count = import_count + 1')) {
      const s = shares.find((s) => s.id === args[0]);
      if (s) {
        s.import_count += 1;
        return 1;
      }
      return 0;
    }

    // UPDATE palate_recipe_shares SET report_count = (...)[, status = 'hidden'] WHERE id = ?1
    if (sql.includes('UPDATE palate_recipe_shares SET report_count')) {
      const s = shares.find((s) => s.id === args[0]);
      if (s) {
        s.report_count = reports.filter((r) => r.share_id === args[0]).length;
        if (sql.includes("status = 'hidden'")) s.status = 'hidden';
      }
      return 0;
    }

    throw new Error(`fakePalateDb: unrecognised run() SQL: ${sql}`);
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
    imports,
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
