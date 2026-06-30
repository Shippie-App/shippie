import { describe, expect, it } from 'bun:test';
import {
  DEFAULT_PRACTICES,
  allPractices,
  practiceById,
  upsertPractice,
  removePractice,
  logPractice,
  setGratitude,
  momentToPractice,
} from './practices';
import { emptyState } from './store';

describe('default practices', () => {
  it('ships meditate, breathe, ground as the spirit-practice chips', () => {
    const ids = DEFAULT_PRACTICES.map((p) => p.id);
    expect(ids).toEqual(['meditate', 'breathe', 'ground']);
    for (const p of DEFAULT_PRACTICES) {
      expect(p.lane).toBe('spirit');
      expect(p.kind.length).toBeGreaterThan(0);
    }
  });

  it('does NOT ship prayer/scripture by default (no faith assumption)', () => {
    const kinds = DEFAULT_PRACTICES.map((p) => p.kind);
    expect(kinds).not.toContain('prayer');
    expect(kinds).not.toContain('scripture');
  });

  it('keeps gratitude out of the chips (it has its own one-liner)', () => {
    expect(DEFAULT_PRACTICES.map((p) => p.id)).not.toContain('gratitude');
  });

  it('lists defaults then custom practices', () => {
    const s = upsertPractice(emptyState(), { id: 'p1', lane: 'spirit', label: 'morning prayer', kind: 'prayer' });
    const all = allPractices(s);
    expect(all[0]?.id).toBe('meditate');
    expect(all[all.length - 1]?.id).toBe('p1');
  });
});

describe('practice mutators', () => {
  it('upserts a custom practice and finds it by id', () => {
    const next = upsertPractice(emptyState(), { id: 'p1', lane: 'spirit', label: 'morning prayer', kind: 'prayer' });
    expect(practiceById(next, 'p1')?.label).toBe('morning prayer');
  });

  it('removes a practice', () => {
    const added = upsertPractice(emptyState(), { id: 'p1', lane: 'spirit', label: 'x', kind: 'ritual' });
    expect(practiceById(removePractice(added, 'p1'), 'p1')).toBeUndefined();
  });

  it('logs a practice onto a day without guilt — idempotent toggle off', () => {
    const s1 = logPractice(emptyState(), '2026-06-25', 'meditate', 1000);
    expect(s1.days['2026-06-25']?.practices?.['meditate']?.at).toBe(1000);
    const s2 = logPractice(s1, '2026-06-25', 'meditate', 2000);
    expect(s2.days['2026-06-25']?.practices?.['meditate']).toBeUndefined();
  });

  it('sets and clears a gratitude line', () => {
    const s1 = setGratitude(emptyState(), '2026-06-25', 'sunlight');
    expect(s1.days['2026-06-25']?.gratitude).toBe('sunlight');
    const s2 = setGratitude(s1, '2026-06-25', '   ');
    expect(s2.days['2026-06-25']?.gratitude).toBeUndefined();
  });
});

describe('momentToPractice', () => {
  it('maps each moment mode to a practice id + mindful kind', () => {
    expect(momentToPractice('breathe')).toEqual({ practiceId: 'breathe', kind: 'breathwork' });
    expect(momentToPractice('five')).toEqual({ practiceId: 'ground', kind: 'grounding' });
    expect(momentToPractice('winddown')).toEqual({ practiceId: 'meditate', kind: 'meditation' });
  });
});
