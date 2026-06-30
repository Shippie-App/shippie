import { describe, expect, it } from 'vitest';
import { buildYearView, resolveEntry } from './codex';
import seedCodex from '../season/codex.json';
import type { CodexFeed, SquadFeed } from './types';

const seed = seedCodex as unknown as CodexFeed;

const codex: CodexFeed = {
  entries: [
    {
      id: 'trophy:pl-2003-04',
      kind: 'trophy',
      continuity: 'historical',
      title: 'The Invincibles',
      lede: 'x',
      chapters: [],
      timeline: [],
      facts: [],
      links: [],
      tags: [],
      claims: [],
      verification: { status: 'verified', contentHash: 'x', checks: [] },
    },
  ],
  redirects: { 'trophy:old': 'trophy:pl-2003-04' },
};
const squad = {
  season: '26/27',
  players: [{ id: 'saka', personId: 'person:bukayo-saka', name: 'Saka' }],
} as unknown as SquadFeed;

describe('resolveEntry', () => {
  it('resolves a codex id to an entry', () => {
    expect(resolveEntry('trophy:pl-2003-04', codex, squad)?.kind).toBe('codex');
  });
  it('resolves a person id to a squad player', () => {
    expect(resolveEntry('person:bukayo-saka', codex, squad)?.kind).toBe('player');
  });
  it('follows a redirect', () => {
    expect(resolveEntry('trophy:old', codex, squad)?.kind).toBe('codex');
  });
  it('returns null for an unknown id', () => {
    expect(resolveEntry('legend:nobody', codex, squad)).toBeNull();
  });
});

describe('buildYearView', () => {
  it('folds the real seed: 2004 is a notable year carrying the Invincibles', () => {
    const view = buildYearView('2004', seed);
    expect(view.year).toBe('2004');
    expect(view.quiet).toBe(false);
    expect(view.highlights.length).toBeGreaterThan(0);
    // The Invincibles entry contributed a 2004 timeline event.
    expect(view.relatedEntryIds).toContain('trophy:pl-2003-04');
    expect(view.highlights.some((h) => h.entryId === 'trophy:pl-2003-04')).toBe(true);
    // Every highlight carries its source entry's title (no orphan events).
    expect(view.highlights.every((h) => h.entryTitle.length > 0)).toBe(true);
    expect(view.summary.length).toBeGreaterThan(0);
  });

  it('a quiet year with nothing in the data folds to a clean stub', () => {
    const view = buildYearView('1850', seed);
    expect(view.quiet).toBe(true);
    expect(view.highlights).toEqual([]);
    expect(view.relatedEntryIds).toEqual([]);
    expect(view.summary).toBe('');
  });

  it('relatedEntryIds are unique — one entry contributing twice appears once', () => {
    const view = buildYearView('2004', seed);
    expect(new Set(view.relatedEntryIds).size).toBe(view.relatedEntryIds.length);
  });
});
