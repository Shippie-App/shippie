import { describe, expect, it } from 'vitest';

import { commandScore, rankCommands } from './command-score';

describe('commandScore', () => {
  it('matches with skipped letters ("opn" → "Open")', () => {
    expect(commandScore('Open', 'opn')).toBeGreaterThan(0);
  });

  it('tolerates a transposition ("oepn" → "Open")', () => {
    expect(commandScore('Open', 'oepn')).toBeGreaterThan(0);
  });

  it('ranks a prefix/exact match above a mid-string match', () => {
    expect(commandScore('Open File', 'open')).toBeGreaterThan(
      commandScore('Reopen', 'open')
    );
  });

  it('returns 0 when there is no match', () => {
    expect(commandScore('Settings', 'xyz')).toBe(0);
  });

  it('returns a small positive base for an empty query', () => {
    expect(commandScore('Settings', '')).toBeGreaterThan(0);
  });

  it('matches via a keyword/alias', () => {
    expect(commandScore('Archive', 'done', ['done', 'complete'])).toBeGreaterThan(
      0
    );
  });

  it('does not match an alias that is absent from text and keywords', () => {
    expect(commandScore('Archive', 'done')).toBe(0);
  });
});

describe('rankCommands', () => {
  const items = [
    { id: 'open', label: 'Open File' },
    { id: 'reopen', label: 'Reopen' },
    { id: 'settings', label: 'Settings' },
  ];
  const getText = (i: { label: string }) => i.label;

  it('preserves input order for an empty query', () => {
    const ranked = rankCommands(items, getText, '');
    expect(ranked.map((i) => i.id)).toEqual(['open', 'reopen', 'settings']);
  });

  it('drops zero-score items and orders by score for a non-empty query', () => {
    const ranked = rankCommands(items, getText, 'open');
    // "Settings" does not contain o-p-e-n in order → dropped.
    expect(ranked.map((i) => i.id)).toEqual(['open', 'reopen']);
  });

  it('folds keywords into ranking', () => {
    const aliased = [
      { id: 'archive', label: 'Archive' },
      { id: 'trash', label: 'Trash' },
    ];
    const ranked = rankCommands(aliased, (i) => i.label, 'done', {
      getKeywords: (i) => (i.id === 'archive' ? ['done', 'complete'] : undefined),
    });
    expect(ranked.map((i) => i.id)).toEqual(['archive']);
  });
});
