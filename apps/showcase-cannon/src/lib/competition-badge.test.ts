import { describe, it, expect } from 'vitest';
import { competitionBadge } from './matchday';

describe('competitionBadge', () => {
  it('maps Premier League to a league badge', () => {
    expect(competitionBadge('Premier League')).toEqual({ short: 'PL', kind: 'league', available: true });
  });
  it('marks Champions League not available yet', () => {
    const b = competitionBadge('Champions League');
    expect(b.kind).toBe('ucl');
    expect(b.available).toBe(false);
  });
  it('tags cups, shield and friendlies', () => {
    expect(competitionBadge('FA Cup').kind).toBe('cup');
    expect(competitionBadge('EFL Cup').kind).toBe('cup');
    expect(competitionBadge('Community Shield').kind).toBe('shield');
    expect(competitionBadge('Friendly').kind).toBe('friendly');
  });
});
