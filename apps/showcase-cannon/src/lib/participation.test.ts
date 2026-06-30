// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import { markParticipated, wasParticipated, PARTICIPATION_KEY } from './participation';

describe('participation', () => {
  beforeEach(() => localStorage.clear());

  it('records and recalls a match you took part in', () => {
    expect(wasParticipated('m1')).toBe(false);
    markParticipated('m1');
    expect(wasParticipated('m1')).toBe(true);
  });

  it('is idempotent and isolates match ids', () => {
    markParticipated('m1');
    markParticipated('m1');
    markParticipated('m2');
    expect(wasParticipated('m2')).toBe(true);
    expect(JSON.parse(localStorage.getItem(PARTICIPATION_KEY)!)).toEqual(['m1', 'm2']);
  });

  it('never throws when storage is unavailable', () => {
    expect(() => markParticipated('m1')).not.toThrow();
    expect(() => wasParticipated('m1')).not.toThrow();
  });
});
