// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { H2HFeel, InTheBookCard, LoreEntryPage, LoreRow } from './Lore';
import type { LoreEntry } from '../lib/types';

beforeAll(() => {
  vi.stubGlobal('fetch', () => Promise.reject(new TypeError('offline (stubbed)')));
});
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

function render(node: ReactNode) {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root.render(node as never));
}

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

// A real-shaped entry — a conceded-first comeback derby win, so every surface
// has data to render (the shipped seed is empty by design).
const entry: LoreEntry = {
  matchId: 'pl-tot-2026-09-20',
  kind: 'match-lore',
  playedAt: '2026-09-20T13:00:00Z',
  opponent: 'Spurs',
  opponentShort: 'TOT',
  venue: 'H',
  comp: 'Premier League',
  result: {
    score: { home: 4, away: 1 },
    r: 'W',
    events: [
      { min: 12, type: 'goal', ours: false },
      { min: 30, type: 'goal', ours: true },
      { min: 70, type: 'goal', ours: true },
    ],
  },
  prediction: { counts: { W: 812, D: 190, L: 64 }, total: 1066, called: 'W', correct: true, confidence: 76 },
  moodArc: {
    samples: [
      { t: 'pre', avg: 7.1, moods: { buzzing: 61, relieved: 8, anxious: 28, frustrated: 3 }, n: 240 },
      { t: 'ht', avg: 6.4, moods: { buzzing: 20, relieved: 10, anxious: 55, frustrated: 15 }, n: 410 },
      { t: 'ft', avg: 8.2, moods: { buzzing: 78, relieved: 12, anxious: 7, frustrated: 3 }, n: 1204 },
    ],
    final: { avg: 8.2, dominant: 'buzzing', n: 1204 },
  },
  standoutTakes: [{ id: 's1', handle: 'ClockEndCyrus', text: 'Four-one, four on the spin.', up: 312 }],
  summary: 'Four-one, four derby wins on the spin. The North Bank called it (76% backed the win).',
  takeCount: 487,
  verification: { status: 'verified', contentHash: 'fnv1a:x', rolledAt: '2026-09-20T15:05:00Z', checks: [] },
};

describe('LoreEntryPage — renders real captured data', () => {
  it('shows the result hero, mood arc, prediction read, standout takes, summary', () => {
    render(<LoreEntryPage entry={entry} onBack={() => {}} />);
    const t = container.textContent ?? '';
    expect(t).toContain('Arsenal');
    expect(t).toContain('Spurs');
    expect(t).toContain('4'); // score
    // Mood arc phases captured kickoff→FT
    expect(t).toContain('Kickoff');
    expect(t).toContain('Half-time');
    expect(t).toContain('Full-time');
    // Prediction read: it was called right
    expect(t).toContain('called it');
    expect(t).toContain('1,066 calls');
    // Standout take frozen copy
    expect(t).toContain('ClockEndCyrus');
    expect(t).toContain('Four-one, four on the spin.');
    // Summary + verified provenance
    expect(t).toContain('four derby wins on the spin');
    expect(t).toContain('verified');
  });

  it('renders "quiet", not a phantom "buzzing", for an all-zero (0-fan) mood sample', () => {
    const zeroFans: LoreEntry = {
      ...entry,
      moodArc: {
        samples: [{ t: 'ft', avg: 0, moods: { buzzing: 0, relieved: 0, anxious: 0, frustrated: 0 }, n: 0 }],
        final: { avg: 0, dominant: 'buzzing', n: 0 },
      },
    };
    render(<LoreEntryPage entry={zeroFans} onBack={() => {}} />);
    const step = container.querySelector('.mood-arc-step')!;
    expect(step.textContent).toContain('0 fans');
    expect(step.textContent).toContain('quiet');
    expect(step.querySelector('.mood--buzzing')).toBeNull();
  });

  it('badges an illustrative entry as a sample', () => {
    render(<LoreEntryPage entry={{ ...entry, illustrative: true }} onBack={() => {}} />);
    expect(container.querySelector('.lore-sample')).not.toBeNull();
  });

  it('uses the unified cream editorial head, not the red detail-hero cover', () => {
    render(<LoreEntryPage entry={entry} onBack={() => {}} />);
    // Migrated to the same .player-head rhythm as the player + codex pages.
    expect(container.querySelector('.player-head.lore-head')).not.toBeNull();
    expect(container.querySelector('.detail-hero')).toBeNull();
    expect(container.querySelector('.player-kicker')?.textContent).toBe('Premier League');
    expect(container.querySelector('.player-title')?.textContent).toContain('Spurs');
    // The result tints only the score figure (red stays ink, not a fill).
    expect(container.querySelector('.lore-head-score.res-w')).not.toBeNull();
  });
});

describe('LoreRow', () => {
  it('renders a tappable archived-match row', () => {
    let opened = '';
    render(<LoreRow entry={entry} onOpen={(id) => (opened = id)} />);
    const btn = container.querySelector<HTMLButtonElement>('.lore-row')!;
    expect(btn.textContent).toContain('Arsenal 4–1 Spurs');
    act(() => btn.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    expect(opened).toBe('pl-tot-2026-09-20');
  });
});

describe('H2HFeel — renders the emotional H2H from real lore', () => {
  it('shows calibration (raw fraction for n<3), mood signature, and reaction', () => {
    render(<H2HFeel entries={[entry]} opponent="Spurs" />);
    const t = container.textContent ?? '';
    expect(t).toContain('How we feel about them');
    // n=1 → calibration shows a raw fraction, never a bare trend percent.
    expect(t).toContain('1 of 1');
    expect(t).toContain('too early to call a trend');
    // Mood signature (home).
    expect(t).toContain('At home');
    expect(t).toContain('buzzing');
    // Reaction curve: conceded first (min 12), recovered to a win.
    expect(t).toContain('When they score first');
    expect(t).toContain('1 of 1'); // recovery fraction
  });

  it('shows the honest empty state for an unseen opponent', () => {
    render(<H2HFeel entries={[]} opponent="Brentford" />);
    expect(container.textContent).toContain("Once we've played them, the North Bank's read lands here.");
  });

  it('gates the reaction curve OFF when there are no events (manual mode)', () => {
    const noEvents: LoreEntry = { ...entry, result: { ...entry.result, events: [] } };
    render(<H2HFeel entries={[noEvents]} opponent="Spurs" />);
    expect(container.textContent).toContain('Available once live timing is on.');
  });
});

describe('MoodArcSpark — SVG sparkline above the mood arc rows', () => {
  it('renders a polyline with one coordinate pair per sample when samples.length >= 2', () => {
    render(<LoreEntryPage entry={entry} onBack={() => {}} />);
    const polyline = container.querySelector<SVGPolylineElement>('.mood-arc-spark polyline');
    expect(polyline).not.toBeNull();
    // points attr has N space-separated "x,y" pairs — one per sample
    const pairs = (polyline!.getAttribute('points') ?? '').trim().split(/\s+/);
    expect(pairs).toHaveLength(entry.moodArc.samples.length);
  });

  it('suppresses the sparkline when samples.length < 2', () => {
    const singleSample: LoreEntry = {
      ...entry,
      moodArc: {
        samples: [{ t: 'ft', avg: 8.2, moods: { buzzing: 78, relieved: 12, anxious: 7, frustrated: 3 }, n: 1204 }],
        final: { avg: 8.2, dominant: 'buzzing', n: 1204 },
      },
    };
    render(<LoreEntryPage entry={singleSample} onBack={() => {}} />);
    expect(container.querySelector('.mood-arc-spark')).toBeNull();
  });
});

describe('InTheBookCard — the post-FT bridge', () => {
  it('links the closed thread to its lore entry', () => {
    let opened = '';
    render(<InTheBookCard entry={entry} onOpenLore={(id) => (opened = id)} />);
    expect(container.textContent).toContain('This match is in the book');
    act(() => container.querySelector('button')!.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    expect(opened).toBe('pl-tot-2026-09-20');
  });
});

describe('LoreEntryPage — "you were there" participation line', () => {
  beforeEach(() => localStorage.clear());

  it('shows the line when the fan participated in this match', () => {
    localStorage.setItem('cannon_participated', JSON.stringify([entry.matchId]));
    render(<LoreEntryPage entry={entry} onBack={() => {}} />);
    expect(container.querySelector('.lore-you-were-there')).not.toBeNull();
    expect(container.querySelector('.lore-you-were-there')?.textContent).toContain('North Bank');
  });

  it('hides the line when the fan has not participated', () => {
    render(<LoreEntryPage entry={entry} onBack={() => {}} />);
    expect(container.querySelector('.lore-you-were-there')).toBeNull();
  });
});
