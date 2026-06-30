import { describe, expect, it } from 'vitest';
import { openEventPredicate } from './open-predicate';

describe('openEventPredicate', () => {
  it('excludes shell UI open events from app-open metrics', () => {
    const predicate = openEventPredicate('event_name');

    expect(predicate).toContain("lower(event_name) NOT LIKE '%drops_opened%'");
    expect(predicate).toContain("lower(event_name) NOT LIKE '%ship_opened%'");
  });

  it('keeps broad open and launch matching for app events', () => {
    const predicate = openEventPredicate('e.event_name');

    expect(predicate).toContain("lower(e.event_name) LIKE '%open%'");
    expect(predicate).toContain("lower(e.event_name) LIKE '%launch%'");
  });
});
