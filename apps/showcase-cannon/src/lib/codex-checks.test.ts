import { describe, expect, it } from 'vitest';
import { runCodexChecks, contentHash, type CheckFailure } from './codex-checks';
import type { CodexEntry, CodexFeed } from './types';

function entry(over: Partial<CodexEntry> = {}): CodexEntry {
  return {
    id: 'trophy:pl-2003-04',
    kind: 'trophy',
    continuity: 'historical',
    title: 'The Invincibles',
    subtitle: 'Premier League 2003/04',
    lede: 'Unbeaten across the league season.',
    chapters: [{ title: 'The run', text: 'Played 38, won 26, drew 12, lost 0.', claim: 'c1' }],
    timeline: [{ year: '2004', event: 'Title sealed', claim: 'c1' }],
    facts: [{ label: 'Record', value: '26-12-0', claim: 'c1' }],
    links: [{ id: 'season:2003-04', label: '2003/04' }],
    tags: ['invincibles'],
    claims: [{ id: 'c1', text: 'Arsenal went unbeaten: 26-12-0 across 38 games in 2003/04', sources: ['record'] }],
    ...over,
  };
}
function season(): CodexEntry {
  return entry({
    id: 'season:2003-04',
    kind: 'season',
    title: '2003/04',
    subtitle: 'Premier League',
    links: [{ id: 'trophy:pl-2003-04', label: 'The Invincibles' }],
    tags: ['season'],
  });
}
const feed = (entries: CodexEntry[], redirects = {}): CodexFeed => ({ entries, redirects });
const names = (fs: CheckFailure[]) => fs.map((f) => f.check);

describe('runCodexChecks — graph', () => {
  it('passes a clean two-entry graph', () => {
    expect(runCodexChecks(feed([entry(), season()]), [])).toEqual([]);
  });
  it('flags a dangling link', () => {
    const e = entry({ links: [{ id: 'legend:nobody', label: 'Nobody' }] });
    expect(names(runCodexChecks(feed([e, season()]), []))).toContain('graph');
  });
  it('resolves a link through the redirect map', () => {
    const e = entry({ links: [{ id: 'season:old', label: '2003/04' }] });
    expect(runCodexChecks(feed([e, season()], { 'season:old': 'season:2003-04' }), [])).toEqual([]);
  });
  it('flags a duplicate id', () => {
    expect(names(runCodexChecks(feed([entry(), entry()]), []))).toContain('graph');
  });
  it('resolves a person link to a squad player', () => {
    const e = entry({ links: [{ id: 'person:bukayo-saka', label: 'Saka' }] });
    const players = [{ id: 'saka', personId: 'person:bukayo-saka' }];
    expect(runCodexChecks(feed([e, season()]), players)).toEqual([]);
  });
});

describe('runCodexChecks — claim-backing', () => {
  it('flags a date in prose not covered by any claim', () => {
    const e = entry({
      chapters: [{ title: 'x', text: 'Signed in 1999 for £14m.' }],
      timeline: [],
      facts: [],
      claims: [{ id: 'c1', text: 'won the league', sources: ['x'] }],
    });
    expect(names(runCodexChecks(feed([e, season()]), []))).toContain('claim-backing');
  });
  it('passes when the figure appears in a claim', () => {
    const e = entry({ chapters: [{ title: 'x', text: 'A 26-12-0 record.' }], timeline: [], facts: [] });
    expect(names(runCodexChecks(feed([e, season()]), []))).not.toContain('claim-backing');
  });
});

describe('runCodexChecks — temporal', () => {
  it('flags a future-dated historical year', () => {
    const e = entry({ timeline: [{ year: '2031', event: 'x', claim: 'c1' }] });
    expect(names(runCodexChecks(feed([e, season()]), []))).toContain('temporal');
  });
});

describe('runCodexChecks — current title-season stale claims', () => {
  it('flags stale 91-point title claims in any entry', () => {
    const e = entry({ lede: 'Champions of England 2025/26, the 91-point season.' });
    expect(names(runCodexChecks(feed([e, season()]), []))).toContain('tally');
  });
  it('allows the verified current title entry as historical when the tally is checked', () => {
    const e = entry({
      id: 'season:2025-26',
      continuity: 'historical',
      hero: { stat: '85', label: 'Points' },
      lede: 'Champions of England 2025/26, the 85-point season.',
      chapters: [],
      timeline: [],
      facts: [],
      links: [],
      claims: [{ id: 'c1', text: '2025/26 title, 85 points', sources: ['cannon'] }],
    });
    expect(names(runCodexChecks(feed([e]), []))).not.toContain('tally');
  });
});

describe('contentHash', () => {
  it('is stable and ignores any verification field', () => {
    const a = entry();
    const b = { ...entry(), verification: { status: 'verified', contentHash: 'x', checks: [] } } as CodexEntry;
    expect(contentHash(a)).toBe(contentHash(b));
  });
  it('changes when authored content changes', () => {
    expect(contentHash(entry())).not.toBe(contentHash(entry({ lede: 'different' })));
  });
});
