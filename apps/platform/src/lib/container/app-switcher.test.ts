import { describe, expect, it } from 'vitest';
import type { RailGroups, RailApp } from './rail-groups';
import { buildAppSwitcherSections } from './app-switcher';

const app = (slug: string, category = 'tools'): RailApp => ({
  slug,
  name: slug[0]!.toUpperCase() + slug.slice(1),
  icon: slug.slice(0, 2).toUpperCase(),
  accent: '#E8603C',
  category,
});

const groups: RailGroups = {
  open: [app('palate', 'cooking')],
  saved: [app('journal', 'personal')],
  recent: [app('lift', 'fitness')],
};

describe('buildAppSwitcherSections', () => {
  it('shows only personal switcher context', () => {
    const sections = buildAppSwitcherSections({
      groups,
      allApps: [app('palate'), app('journal'), app('lift'), app('sleep')],
    });
    expect(sections.map((s) => s.id)).toEqual(['open', 'saved', 'recent']);
    expect(sections[1]?.label).toBe('Saved');
    expect(sections.flatMap((s) => s.apps.map((t) => t.slug))).not.toContain('sleep');
  });

  it('searches running, saved, and recent tools only', () => {
    const sections = buildAppSwitcherSections({
      groups,
      allApps: [app('palate'), app('journal'), app('lift'), app('coffee', 'cooking')],
      query: 'cook',
    });
    expect(sections).toHaveLength(1);
    expect(sections[0]?.id).toBe('results');
    expect(sections[0]?.apps.map((t) => t.slug)).toEqual(['palate']);
  });

  it('caps large sections and reports hidden count', () => {
    const many = Array.from({ length: 120 }, (_, i) => app(`app-${i}`));
    const sections = buildAppSwitcherSections({
      groups: { open: many, saved: [], recent: [] },
      allApps: many,
      maxPerSection: 40,
    });
    expect(sections).toHaveLength(1);
    expect(sections[0]?.apps).toHaveLength(40);
    expect(sections[0]?.hidden).toBe(80);
  });
});
