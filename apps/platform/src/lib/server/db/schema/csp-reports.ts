import { index, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { sql } from 'drizzle-orm';

/**
 * Persisted Content-Security-Policy violation reports (see /api/csp-report).
 *
 * A violation on a hardened Drop sandbox is a primary abuse signal — it usually
 * means an artefact attempted something the policy forbids (exfiltration fetch,
 * unexpected frame, inline-script injection). We keep only the metadata needed
 * to triage a spike: the directive that fired, the offending/blocked URIs, the
 * drop id (parsed from `document_uri` when it matches `drp-[a-f0-9]{12}`), and a
 * hashed reporter IP for rate-limiting. NEVER any request body / drop content.
 */
export const cspReports = sqliteTable(
  'csp_reports',
  {
    id: text('id').primaryKey(),
    documentUri: text('document_uri'),
    blockedUri: text('blocked_uri'),
    violatedDirective: text('violated_directive'),
    dropId: text('drop_id'),
    reporterIpHash: text('reporter_ip_hash'),
    createdAt: text('created_at').default(sql`(datetime('now'))`).notNull(),
  },
  (t) => [
    index('csp_reports_created_idx').on(t.createdAt),
    index('csp_reports_document_idx').on(t.documentUri),
  ],
);

export type CspReport = typeof cspReports.$inferSelect;
export type NewCspReport = typeof cspReports.$inferInsert;
