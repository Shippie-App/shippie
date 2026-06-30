// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { EntryPage } from './EntryPage';
import type { CodexEntry } from '../lib/types';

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

const entry: CodexEntry = {
  id: 'trophy:invincibles',
  kind: 'trophy',
  continuity: 'historical',
  title: 'The Invincibles',
  subtitle: 'Premier League 2003/04',
  hero: { stat: '2003' },
  lede: 'A season without defeat — thirty-eight games, twenty-six wins, twelve draws.',
  chapters: [{ title: 'Unbeaten', text: 'Arsène Wenger built a side that did not lose.' }],
  timeline: [{ year: '2004', event: 'The title sealed at White Hart Lane.' }],
  facts: [{ label: 'Record', value: 'P38 W26 D12 L0' }],
  links: [],
  tags: ['invincibles'],
  claims: [],
};

describe('EntryPage — cream editorial head, no red player-hero', () => {
  it('renders the cream .player-head rhythm (kicker + Barlow title + watermark)', () => {
    render(<EntryPage entry={entry} onOpen={() => {}} onBack={() => {}} />);
    // The unified cream head, not the retired red .player-hero cover.
    expect(container.querySelector('.player-head')).not.toBeNull();
    expect(container.querySelector('.player-hero')).toBeNull();
    expect(container.querySelector('.player-kicker')?.textContent).toBe('Premier League 2003/04');
    expect(container.querySelector('.player-title')?.textContent).toBe('The Invincibles');
    // The hero stat becomes the faint stroked watermark number.
    expect(container.querySelector('.player-head-num')?.textContent).toBe('2003');
    // The lede + chapters still render.
    expect(container.textContent).toContain('A season without defeat');
    expect(container.textContent).toContain('Unbeaten');
  });

  it('badges a sanctioned-fiction entry without the old red cover', () => {
    render(
      <EntryPage
        entry={{ ...entry, continuity: 'sanctioned-fiction' }}
        onOpen={() => {}}
        onBack={() => {}}
      />,
    );
    expect(container.querySelector('.player-head--fiction')).not.toBeNull();
    expect(container.querySelector('.fiction-pill')).not.toBeNull();
    expect(container.querySelector('.player-hero')).toBeNull();
  });
});
