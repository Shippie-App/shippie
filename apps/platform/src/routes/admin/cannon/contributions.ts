/**
 * Cannon contributions — admin moderation helpers (sibling non-route module).
 *
 * These are the testable pure functions for /admin/cannon. They live here, NOT
 * in +page.server.ts, because a SvelteKit route module may only export the
 * framework's allowed symbols (load/actions/…) — a bare helper export there
 * passes typecheck + vitest but dies at `bun run build` with `Invalid export`.
 *
 * The moderation surface mirrors the fan-contributions contract
 * (cannon_contributions, migration 0083): every row lands PENDING and is never
 * shown publicly until a human flips it to verified. The three contribution
 * kinds — match-report / vault-edit / glossary — share one store, so the queue
 * groups by kind for the moderator.
 */

/** The three contribution paths that share the cannon_contributions store. */
export const CONTRIBUTION_KINDS = ['match-report', 'vault-edit', 'glossary'] as const;
export type ContributionKind = (typeof CONTRIBUTION_KINDS)[number];

export function isContributionKind(k: unknown): k is ContributionKind {
  return typeof k === 'string' && (CONTRIBUTION_KINDS as readonly string[]).includes(k);
}

/** Sentence-case label for a kind (no uppercase-mono in the admin UI). */
export function kindLabel(kind: string): string {
  switch (kind) {
    case 'match-report':
      return 'Match report';
    case 'vault-edit':
      return 'Vault edit';
    case 'glossary':
      return 'Glossary';
    default:
      return kind;
  }
}

/** A pending/recent contribution row as the queue surfaces it. */
export interface ContributionRow {
  id: string;
  kind: string;
  subjectId: string;
  body: string;
  status: string;
  createdAt: string;
}

export interface KindGroup {
  kind: ContributionKind;
  label: string;
  rows: ContributionRow[];
}

/**
 * Group pending rows by their kind, in the canonical CONTRIBUTION_KINDS order.
 * Unknown kinds (shouldn't happen — the submit gate validates) are appended
 * under their raw label so nothing is silently dropped from the queue.
 */
export function groupByKind(rows: ContributionRow[]): KindGroup[] {
  const groups: KindGroup[] = CONTRIBUTION_KINDS.map((kind) => ({
    kind,
    label: kindLabel(kind),
    rows: [],
  }));
  const byKind = new Map(groups.map((g) => [g.kind as string, g]));
  const extras = new Map<string, KindGroup>();

  for (const row of rows) {
    const target = byKind.get(row.kind);
    if (target) {
      target.rows.push(row);
    } else {
      let bucket = extras.get(row.kind);
      if (!bucket) {
        bucket = { kind: row.kind as ContributionKind, label: kindLabel(row.kind), rows: [] };
        extras.set(row.kind, bucket);
      }
      bucket.rows.push(row);
    }
  }
  return [...groups, ...extras.values()];
}

/** Per-kind pending counts plus the total, for the queue header. */
export interface PendingCounts {
  total: number;
  byKind: Record<string, number>;
}

export function countByKind(rows: ContributionRow[]): PendingCounts {
  const byKind: Record<string, number> = {};
  for (const kind of CONTRIBUTION_KINDS) byKind[kind] = 0;
  for (const row of rows) {
    byKind[row.kind] = (byKind[row.kind] ?? 0) + 1;
  }
  return { total: rows.length, byKind };
}

/** A legacy/editorial news item — the human "manual card" path. */
export interface EditorialItem {
  id: string;
  title: string;
  summary: string;
  url: string;
  source: string;
  publishedAt: string;
  tag?: string;
}

/**
 * Build a legacy editorial news item for the cannon `news` feed.
 *
 * The news render accepts items with an outbound `url` + `source` as the
 * editorial path (cannon.news.v1: url is optional, http(s) only; verified
 * cards from the AI gate carry NO url). This is the human manual card, so it
 * NEVER stamps `verified` — only the multi-source gate may claim that.
 *
 * Returns { item } on success or { error } describing the first failure, so
 * the action can map it to a 400.
 */
export function buildEditorialItem(input: {
  title?: unknown;
  summary?: unknown;
  url?: unknown;
  source?: unknown;
  tag?: unknown;
  publishedAt?: string;
  id?: string;
}): { item: EditorialItem } | { error: string } {
  const title = typeof input.title === 'string' ? input.title.trim() : '';
  const summary = typeof input.summary === 'string' ? input.summary.trim() : '';
  const url = typeof input.url === 'string' ? input.url.trim() : '';
  const source = typeof input.source === 'string' ? input.source.trim() : '';
  const tag = typeof input.tag === 'string' ? input.tag.trim() : '';

  if (!title) return { error: 'title is required' };
  if (!summary) return { error: 'summary is required' };
  if (!source) return { error: 'source is required' };
  // url is required for an EDITORIAL card specifically: it's what distinguishes
  // a human manual item from a gate verified card, and the cron preserves
  // exactly the url-bearing items. http(s) only — never a script: URI.
  if (!url) return { error: 'url is required' };
  if (!/^https?:\/\//.test(url)) return { error: 'url must be an http(s) link' };

  const publishedAt = input.publishedAt ?? new Date().toISOString();
  const id = input.id ?? `editorial-${crypto.randomUUID()}`;

  return {
    item: {
      id,
      title,
      summary,
      url,
      source,
      publishedAt,
      ...(tag ? { tag } : {}),
    },
  };
}

/**
 * Prepend an editorial item to the existing news items, de-duping by id (the
 * new item wins). Newest editorial cards lead, mirroring the cron which keeps
 * vetted cards ahead of preserved editorial ones.
 */
export function mergeEditorial(existing: EditorialItem[], item: EditorialItem): EditorialItem[] {
  const rest = existing.filter((it) => it.id !== item.id);
  return [item, ...rest];
}
