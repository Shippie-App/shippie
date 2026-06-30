/**
 * Deterministic codex correctness checks (spec §4.3/§4.4). Pure — runs in
 * vitest and in the verify-codex build step. Every factual token in prose must
 * trace to a claim; links must resolve; history can't be future-dated; the
 * stale title-season claims cannot slip back in.
 */
import type { CodexEntry, CodexFeed } from './types';

export interface CheckFailure {
  check: 'graph' | 'claim-backing' | 'temporal' | 'trophy-season' | 'tally' | 'fiction';
  entryId: string;
  message: string;
}

/** Minimal squad shape the resolver needs (avoids importing the full Player). */
interface PersonRef {
  id: string;
  personId?: string;
}

const VERIFIED_TITLE_ENTRY_IDS = new Set(['season:2025-26', 'trophy:pl-2025-26']);
const STALE_TITLE_CLAIM = /\b91[\s-]?points?\b|\b22[\s-]?years?\b|22-year|twenty-two/i;
const TITLE_CONTEXT = /2025\/26|first since 2004|champions again|title season|champions of england/i;

/** FNV-1a over the authored fields only (verification excluded), keys sorted. */
export function contentHash(entry: CodexEntry): string {
  const { verification, ...authored } = entry;
  void verification;
  const str = JSON.stringify(sortDeep(authored));
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `fnv1a:${(h >>> 0).toString(16).padStart(8, '0')}`;
}
function sortDeep(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(sortDeep);
  if (v && typeof v === 'object') {
    const o: Record<string, unknown> = {};
    for (const k of Object.keys(v as Record<string, unknown>).sort()) o[k] = sortDeep((v as Record<string, unknown>)[k]);
    return o;
  }
  return v;
}

/** Tokens that demand a claim: 4-digit years, scores (1–0, 26-12-0), fees (£14m), counts. */
const FACT_TOKEN = /\b(\d{4}|\d+[–-]\d+(?:[–-]\d+)?|£\d+(?:\.\d+)?m|\d+\s?(?:goals|assists|points|caps|games|appearances))\b/gi;

function proseOf(e: CodexEntry): string {
  return [e.lede, ...e.chapters.map((c) => c.text), ...e.timeline.map((t) => t.event), ...e.facts.map((f) => f.value)].join(' ');
}
function claimsBlob(e: CodexEntry): string {
  return e.claims.map((c) => c.text).join(' ').toLowerCase();
}

export function runCodexChecks(feed: CodexFeed, players: PersonRef[]): CheckFailure[] {
  const failures: CheckFailure[] = [];
  const ids = new Set(feed.entries.map((e) => e.id));
  const aliasIds = new Set(feed.entries.flatMap((e) => e.aliases ?? []));
  const personIds = new Set(players.map((p) => p.personId).filter(Boolean) as string[]);
  const redirects = feed.redirects ?? {};
  const seen = new Set<string>();

  const resolves = (id: string): boolean => {
    const target = redirects[id] ?? id;
    return ids.has(target) || aliasIds.has(target) || personIds.has(target);
  };

  for (const e of feed.entries) {
    // uniqueness
    if (seen.has(e.id)) failures.push({ check: 'graph', entryId: e.id, message: 'duplicate id' });
    seen.add(e.id);

    // graph: links + claim refs resolve
    for (const l of e.links) {
      if (!resolves(l.id)) failures.push({ check: 'graph', entryId: e.id, message: `dangling link ${l.id}` });
    }
    const claimIds = new Set(e.claims.map((c) => c.id));
    for (const ref of [...e.chapters, ...e.timeline, ...e.facts]) {
      if (ref.claim && !claimIds.has(ref.claim)) {
        failures.push({ check: 'graph', entryId: e.id, message: `unknown claim ref ${ref.claim}` });
      }
    }

    // claim-backing: every fact token in prose must appear in some claim
    const blob = claimsBlob(e);
    for (const m of proseOf(e).matchAll(FACT_TOKEN)) {
      const tok = m[0].toLowerCase();
      if (!blob.includes(tok)) {
        failures.push({ check: 'claim-backing', entryId: e.id, message: `unbacked fact "${m[0]}"` });
      }
    }

    // temporal: historical years ≤ 2026
    if (e.continuity === 'historical') {
      for (const t of e.timeline) {
        const y = Number(t.year);
        if (Number.isFinite(y) && y > 2026) failures.push({ check: 'temporal', entryId: e.id, message: `future year ${t.year}` });
      }
    }

    const text = `${e.title} ${e.subtitle ?? ''} ${proseOf(e)}`;
    const titleBlob = `${text} ${claimsBlob(e)}`;
    if (TITLE_CONTEXT.test(titleBlob) && STALE_TITLE_CLAIM.test(titleBlob)) {
      failures.push({ check: 'tally', entryId: e.id, message: 'stale 91-point / 22-year title-season claim present' });
    }

    // The live pinned title-season entry must stay on the verified snapshot.
    if (VERIFIED_TITLE_ENTRY_IDS.has(e.id)) {
      if (e.hero?.stat !== '85') {
        failures.push({ check: 'tally', entryId: e.id, message: `title-season hero stat ${e.hero?.stat ?? 'missing'} ≠ 85` });
      }
    }
  }

  // trophy↔season agreement: a trophy linking a season shares its year token
  for (const e of feed.entries.filter((x) => x.kind === 'trophy')) {
    const yr = (e.subtitle ?? e.title).match(/\b(19|20)\d{2}\b/)?.[0];
    const seasonLink = e.links.find((l) => l.id.startsWith('season:'));
    if (yr && seasonLink) {
      const s = feed.entries.find((x) => x.id === (redirects[seasonLink.id] ?? seasonLink.id));
      if (s && !`${s.title} ${s.subtitle ?? ''}`.includes(yr)) {
        failures.push({ check: 'trophy-season', entryId: e.id, message: `trophy year ${yr} not in linked season` });
      }
    }
  }

  return failures;
}
