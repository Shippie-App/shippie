import { describe, expect, it } from 'vitest';

import {
  buildPaletteView,
  moveActiveIndex,
  defaultSuggestedActions,
  type PaletteItem,
} from './palette-model';

const items: PaletteItem[] = [
  { id: 't1', label: 'Notes', section: 'app', keywords: ['memo'] },
  { id: 't2', label: 'Calculator', section: 'app' },
  { id: 'd1', label: 'Ship something', section: 'ship', action: 'new-drop', keywords: ['publish'] },
  { id: 'a1', label: 'Browse apps', section: 'action', href: '/apps' },
];

describe('buildPaletteView — empty query', () => {
  it('shows recents then suggested and no top result', () => {
    const recents: PaletteItem[] = [{ id: 'r1', label: 'Recent app', section: 'app' }];
    const suggested = defaultSuggestedActions();
    const view = buildPaletteView({ items, query: '', recents, suggested });

    expect(view.isEmptyQuery).toBe(true);
    expect(view.topResult).toBeNull();
    expect(view.groups[0].label).toBe('Recent');
    expect(view.groups[1].label).toBe('Suggested');
    // Recents come first in the flat index space (so ↑/↓ start there).
    expect(view.flat[0].id).toBe('r1');
    expect(view.flat.some((i) => i.id === 'new-drop')).toBe(true);
  });
});

describe('buildPaletteView — fuzzy filter + ordering', () => {
  it('pins the strongest match as the top result', () => {
    const view = buildPaletteView({ items, query: 'note' });
    expect(view.topResult?.id).toBe('t1');
    expect(view.isNoMatch).toBe(false);
    // Top result is not duplicated inside the groups.
    const inGroups = view.groups.flatMap((g) => g.items).map((i) => i.id);
    expect(inGroups).not.toContain('t1');
  });

  it('orders a prefix match above a mid-string match', () => {
    const view = buildPaletteView({
      items: [
        { id: 'a', label: 'Open file', section: 'app' },
        { id: 'b', label: 'Reopen', section: 'app' },
      ],
      query: 'open',
    });
    expect(view.flat[0].id).toBe('a');
  });

  it('matches via a keyword alias', () => {
    const view = buildPaletteView({ items, query: 'publish' });
    expect(view.flat.some((i) => i.id === 'd1')).toBe(true);
  });

  it('groups remaining results under Apps / Ship / Actions in order', () => {
    const view = buildPaletteView({ items, query: 'o' });
    const labels = view.groups.map((g) => g.label);
    // Whatever subset matched, the order is canonical.
    const expectedOrder = ['Apps', 'Ship', 'Actions'];
    const filtered = expectedOrder.filter((l) => labels.includes(l));
    expect(labels).toEqual(filtered);
  });
});

describe('buildPaletteView — never dead-ends', () => {
  it('a no-match query still yields an Ask-AI row carrying the query', () => {
    const view = buildPaletteView({ items, query: 'zzzzzz' });
    expect(view.isNoMatch).toBe(true);
    expect(view.flat).toHaveLength(1);
    expect(view.flat[0].action).toBe('ask-ai');
    expect(view.flat[0].label).toBe('Ask AI: "zzzzzz"');
  });

  it('appends Ask-AI to the Actions group even when there are matches', () => {
    const view = buildPaletteView({ items, query: 'o' });
    const actions = view.groups.find((g) => g.label === 'Actions');
    expect(actions?.items.some((i) => i.action === 'ask-ai')).toBe(true);
  });
});

describe('moveActiveIndex', () => {
  it('wraps forward past the end', () => {
    expect(moveActiveIndex(2, 1, 3)).toBe(0);
  });
  it('wraps backward past the start', () => {
    expect(moveActiveIndex(0, -1, 3)).toBe(2);
  });
  it('starts at 0 going down / last going up from no selection', () => {
    expect(moveActiveIndex(-1, 1, 3)).toBe(0);
    expect(moveActiveIndex(-1, -1, 3)).toBe(2);
  });
  it('returns -1 for an empty list', () => {
    expect(moveActiveIndex(0, 1, 0)).toBe(-1);
  });
});
