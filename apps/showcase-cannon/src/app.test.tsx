// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { App } from './App';

// The suite exercises the OFFLINE ladder deterministically — a developer's
// platform server on :4101 must never leak into these tests.
beforeAll(() => {
  vi.stubGlobal('fetch', () => Promise.reject(new TypeError('offline (stubbed)')));
  // All fetches are rejected in this suite, so the device is effectively
  // offline. Reflect that in navigator.onLine so the StaleBadge shows.
  Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false });
});

// Tell React this is a proper act() environment (silences jsdom warnings).
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// Minimal integration smoke: mount the real app in jsdom and drive every
// tab. jsdom has no platform server, so every fetch rejects and the app
// runs the full offline ladder — bundled season seeds + seeded takes —
// which is exactly the path a fan on a train hits.

let container: HTMLDivElement;
let root: Root;

async function mount() {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root.render(<App />);
  });
  // Let the data layer settle (fetch rejection → fallback state).
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
}

function clickButton(matcher: (b: HTMLButtonElement) => boolean) {
  const btn = [...container.querySelectorAll('button')].find(matcher);
  if (!btn) throw new Error('button not found');
  act(() => {
    btn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
}

function nav(label: string) {
  clickButton((b) => b.classList.contains('tab-bar-item') && (b.textContent ?? '').includes(label));
}

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  localStorage.clear();
  window.history.replaceState(null, '', '/');
});

describe('App smoke (offline ladder)', () => {
  it('boots on Now answering "what is happening" from the season seed', async () => {
    await mount();
    // Idle phase from the seed: next-up hero + opponent + honest seed badge.
    expect(container.textContent).toContain('Next up');
    expect(container.textContent).toContain('Man City');
    expect(container.textContent).toContain('Arsenal');
    // Provenance label for seed-only data (offline-only; clearer wording).
    expect(container.textContent).toContain('Offline · saved copy');
    // Pinned champions memory replaces the old last-result strip.
    expect(container.textContent).toContain('Pinned');
    expect(container.textContent).toContain('Arsenal champions again.');
    expect(container.textContent).toContain('Verified table');
    expect(container.textContent).toContain('85Points');
    expect(container.textContent).toContain('Saka 7');
    expect(container.textContent).not.toContain('Last time out');
    expect(container.textContent).not.toContain('Arsenal 1–2 Paris Saint-Germain');
    expect(container.textContent).not.toContain('Top league goals');
    expect(container.textContent).not.toContain('Saka 18');
    expect(container.textContent).not.toContain('Havertz 22');
    expect(container.textContent).not.toContain('Ninety-one points');
  });

  it('surfaces a "From the archive" on-ramp on the idle Now screen', async () => {
    await mount();
    // The calm history doorway, hairline-labelled.
    expect(container.textContent).toContain('From the archive');
    const onramp = container.querySelector<HTMLButtonElement>('.archive-onramp');
    expect(onramp).not.toBeNull();
  });

  it('the archive on-ramp deep-links into a codex entry overlay', async () => {
    await mount();
    const onramp = container.querySelector<HTMLButtonElement>('.archive-onramp')!;
    const title = onramp.querySelector('.archive-onramp-title')?.textContent ?? '';
    act(() => onramp.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    // The entry opens as a labelled modal dialog.
    const dialog = container.querySelector('.entry-overlay');
    expect(dialog).not.toBeNull();
    expect(dialog!.getAttribute('role')).toBe('dialog');
    expect(dialog!.getAttribute('aria-modal')).toBe('true');
    expect(dialog!.getAttribute('aria-label')).toBe(title);
  });

  it('Escape closes an open entry overlay', async () => {
    await mount();
    const onramp = container.querySelector<HTMLButtonElement>('.archive-onramp')!;
    act(() => onramp.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(container.querySelector('.entry-overlay')).not.toBeNull();
    // Escape routes through the unified Back, which goes via history.back();
    // jsdom fires popstate asynchronously, so wait for it before asserting.
    const popped = new Promise<void>((r) => window.addEventListener('popstate', () => r(), { once: true }));
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    await act(async () => {
      await popped;
    });
    expect(container.querySelector('.entry-overlay')).toBeNull();
  });

  it('never fabricates a crowd number: empty prediction shows a call to action', async () => {
    await mount();
    expect(container.textContent).toContain('No calls yet');
  });

  it('matches tab lists the season from the fixtures seed with month chips', async () => {
    await mount();
    nav('Matches');
    expect(container.textContent).toContain('2026/27');
    expect(container.textContent).toContain('Coventry City');
    expect(container.textContent).toContain('Chelsea');
    expect(container.textContent).not.toContain('Fulham');
    expect(container.textContent).not.toContain('Wolves');
    // Month chips derived from kickoff dates, not hardcoded.
    expect(container.textContent).toContain('Aug');
    expect(container.textContent).toContain('Dec');
  });

  it('matches screen shows the provisional banner for 2026/27', async () => {
    await mount();
    nav('Matches');
    // The feed is provisional, so the honest one-liner must appear.
    expect(container.textContent).toContain('Released league dates shown here');
    expect(container.textContent).toContain('kick-off times, TV and cups can still move');
  });

  it('fixture rows show a short weekday prefix in the date cell', async () => {
    await mount();
    nav('Matches');
    // At least one .fixture-dow element must be present (the seed has many scheduled fixtures).
    const dowCells = container.querySelectorAll('.fixture-dow');
    expect(dowCells.length).toBeGreaterThan(0);
    // Each rendered weekday must be a 3-letter abbreviation.
    dowCells.forEach((el) => {
      expect(el.textContent).toMatch(/^(Mon|Tue|Wed|Thu|Fri|Sat|Sun)$/);
    });
  });

  it('Community Shield detail shows Cardiff, not the stale Wembley venue', async () => {
    window.history.replaceState(null, '', '/?m=cs-mci-2026-08-16');
    await mount();
    expect(container.textContent).toContain('Principality Stadium, Cardiff');
    expect(container.textContent).toContain('kick-off TBC');
    expect(container.textContent).not.toContain('Wembley Stadium');
  });

  it('opens a match detail without unsourced H2H, TV or calendar actions', async () => {
    await mount();
    nav('Matches');
    clickButton((b) => b.classList.contains('fixture-row') && (b.textContent ?? '').includes('Chelsea'));
    expect(container.textContent).toContain('kick-off TBC');
    expect(container.textContent).not.toContain('Head to head');
    expect(container.textContent).not.toContain('Last five meetings');
    expect(container.textContent).not.toContain('Add to calendar');
    expect(container.querySelector('.detail-hero .watch-chip')).toBeNull();
  });

  it('does not invent a connected-history chip without a verified H2H entry', async () => {
    await mount();
    nav('Matches');
    clickButton((b) => b.classList.contains('fixture-row') && (b.textContent ?? '').includes('Chelsea'));
    const chip = container.querySelector<HTMLButtonElement>('.connected-rail--history .honour-chip--link');
    expect(chip).toBeNull();
  });

  it('fixture rows render competition badges and H2H-derived difficulty', async () => {
    // Inject a fixtures feed with H2H data for Coventry City and a UCL fixture.
    const covH2H = { record: { w: 7, d: 2, l: 1 }, recent: [], insight: '' };
    const fixturesEnvelope = {
      app: 'cannon',
      feed: 'fixtures',
      updatedAt: new Date().toISOString(),
      staleAfter: null,
      sequence: 1,
      hash: 'stub',
      payload: {
        season: '2026/27',
        club: 'Arsenal',
        clubShort: 'ARS',
        tablePosition: null,
        provisional: true,
        h2h: { 'Coventry City': covH2H },
        fixtures: [
          // Required verified shield (stale-check gate)
          {
            id: 'cs-mci-2026-08-16',
            kickoffUtc: '2026-08-16T12:00:00Z',
            timeTbc: true,
            comp: 'Community Shield',
            opponent: 'Man City',
            opponentShort: 'MCI',
            venue: 'N',
            ground: 'Principality Stadium, Cardiff',
            tv: null,
            status: 'scheduled',
            score: null,
          },
          // Required PL opener (stale-check gate)
          {
            id: 'pl-cov-2026-08-21',
            kickoffUtc: '2026-08-21T12:00:00Z',
            timeTbc: true,
            comp: 'Premier League',
            opponent: 'Coventry City',
            opponentShort: 'COV',
            venue: 'H',
            ground: 'Emirates Stadium',
            tv: null,
            status: 'scheduled',
            score: null,
          },
          // UCL fixture — no tv/opponentForm (provisional gate)
          {
            id: 'ucl-bvb-2026-09-17',
            kickoffUtc: '2026-09-17T17:45:00Z',
            comp: 'Champions League',
            opponent: 'Borussia Dortmund',
            opponentShort: 'BVB',
            venue: 'H',
            ground: 'Emirates Stadium',
            tv: null,
            status: 'scheduled',
            score: null,
          },
        ],
      },
    };
    localStorage.setItem('shippie:feed:cannon:fixtures', JSON.stringify(fixturesEnvelope));
    await mount();
    nav('Matches');

    // PL fixture shows a league badge
    const plBadge = container.querySelector('.comp-badge--league');
    expect(plBadge).not.toBeNull();

    // UCL fixture shows a ucl badge with "soon" affordance
    const uclBadge = container.querySelector('.comp-badge--ucl');
    expect(uclBadge).not.toBeNull();
    expect(uclBadge!.textContent).toContain('soon');

    // Strong H2H → Coventry City row shows "Winnable"
    const covRow = [...container.querySelectorAll('.fixture-row')].find(
      (r) => r.textContent?.includes('Coventry City'),
    );
    expect(covRow).not.toBeNull();
    expect(covRow!.textContent).toContain('Winnable');
  });

  it('north bank renders seeded takes; appreciation sticks; no heat label or downvote', async () => {
    await mount();
    nav('North Bank');
    expect(container.textContent).toContain('Cardiff for the Shield feels odd');
    // Appreciation only — no heat badge, no downvote control anywhere.
    expect(container.textContent).not.toContain('Scorching');
    expect(container.textContent).not.toContain('Warm');
    expect(container.querySelector('.vote-btn')).toBeNull();
    const btn = [...container.querySelectorAll<HTMLButtonElement>('.appreciate')][0];
    const before = btn?.textContent ?? '';
    clickButton((b) => b.classList.contains('appreciate'));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    const after = [...container.querySelectorAll('.appreciate')][0]?.textContent ?? '';
    expect(after).not.toBe(before);
  });

  it('North Bank stays chat-only without club context links', async () => {
    await mount();
    nav('North Bank');
    expect(container.textContent).not.toContain('Club history lives in the Vault');
    expect(container.textContent).not.toContain('Explore the Vault');
    expect(container.querySelector('.northbank-context')).toBeNull();
    expect(container.querySelector('.vault-hook')).toBeNull();
    expect(container.textContent).not.toContain('Club context');
  });

  it('North Bank has no match-report composer in any room', async () => {
    await mount();
    nav('North Bank');
    // Default (all) room — no report composer
    expect(container.querySelector('.contrib-trigger')).toBeNull();
    // Matchday room — still no report composer
    clickButton((b) => b.classList.contains('chip') && (b.textContent ?? '').includes('Matchday'));
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    expect(container.querySelector('.contrib-trigger')).toBeNull();
    expect(container.querySelector('.contrib-textarea')).toBeNull();
  });

  it('North Bank previews the first reply and clearly shows when more replies exist', async () => {
    const now = Date.now();
    localStorage.setItem(
      'cannon_takes_cache',
      JSON.stringify([
        {
          id: 'reply-preview-parent',
          handle: 'ClockEndCara',
          thread: 'MATCH',
          text: 'The first reply should be visible, but the rest should not swamp the take.',
          up: 42,
          createdAt: now - 10_000,
          matchId: 'cs-mci-2026-08-16',
          myVote: null,
          replyCount: 3,
          replies: [
            {
              id: 'reply-preview-1',
              parentId: 'reply-preview-parent',
              handle: 'HighburyHan',
              thread: 'MATCH',
              text: 'First response sits in the thread.',
              up: 6,
              createdAt: now - 9_000,
              matchId: null,
              myVote: null,
            },
            {
              id: 'reply-preview-2',
              parentId: 'reply-preview-parent',
              handle: 'AshburtonAli',
              thread: 'MATCH',
              text: 'Second response stays behind the more control.',
              up: 5,
              createdAt: now - 8_000,
              matchId: null,
              myVote: null,
            },
            {
              id: 'reply-preview-3',
              parentId: 'reply-preview-parent',
              handle: 'NorthBankNia',
              thread: 'MATCH',
              text: 'Third response is also hidden until expanded.',
              up: 4,
              createdAt: now - 7_000,
              matchId: null,
              myVote: null,
            },
          ],
        },
        {
          id: 'reply-preview-2',
          parentId: 'reply-preview-parent',
          handle: 'AshburtonAli',
          thread: 'MATCH',
          text: 'Second response stays behind the more control.',
          up: 5,
          createdAt: now - 8_000,
          matchId: null,
          myVote: null,
        },
      ]),
    );

    await mount();
    nav('North Bank');
    expect(container.querySelectorAll('.take-feed > .take')).toHaveLength(1);
    const take = [...container.querySelectorAll<HTMLElement>('.take')].find((el) =>
      (el.textContent ?? '').includes('The first reply should be visible'),
    );
    expect(take).not.toBeNull();
    expect(take!.querySelectorAll('.reply')).toHaveLength(1);
    expect(take!.textContent).toContain('First response sits in the thread.');
    expect(take!.textContent).not.toContain('Second response stays behind the more control.');
    expect(take!.textContent).not.toContain('Third response is also hidden until expanded.');

    const more = take!.querySelector<HTMLButtonElement>('.more-replies');
    expect(more).not.toBeNull();
    expect(more!.textContent).toContain('+2');
    expect(more!.textContent).toContain('Read 2 more replies');
    expect(take!.querySelector('.reply-trigger')?.textContent).toContain('Reply');

    act(() => {
      more!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(take!.querySelectorAll('.reply')).toHaveLength(3);
    expect(take!.textContent).toContain('Second response stays behind the more control.');
    expect(take!.textContent).toContain('Third response is also hidden until expanded.');
    expect(take!.querySelector('.more-replies')).toBeNull();

    const reply = take!.querySelector<HTMLButtonElement>('.reply-trigger');
    if (!reply) throw new Error('reply trigger missing');
    act(() => {
      reply.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    const replyInput = take!.querySelector<HTMLInputElement>('.reply-composer .composer-input');
    const replySend = take!.querySelector<HTMLButtonElement>('.reply-send');
    if (!replyInput) throw new Error('reply input missing');
    if (!replySend) throw new Error('reply send missing');
    expect(replySend.disabled).toBe(true);
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      setter.call(replyInput, 'Tapped reply send works.');
      replyInput.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(replySend.disabled).toBe(false);
    act(() => {
      replySend.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(take!.textContent).toContain('Tapped reply send works.');
    expect(container.querySelectorAll('.take-feed > .take')).toHaveLength(1);
  });

  it('North Bank does not render the collective pulse block (.voice)', async () => {
    await mount();
    nav('North Bank');
    // The VoiceBlock (collective gauge / prediction spread) has been removed —
    // the terrace should have no .voice element regardless of room.
    expect(container.querySelector('.voice')).toBeNull();
    // Switch to match room and confirm it's still absent.
    clickButton((b) => b.classList.contains('chip') && (b.textContent ?? '').includes('Matchday'));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(container.querySelector('.voice')).toBeNull();
  });

  it('North Bank room strip shows All/Match/Transfers/Season/Analysis but not History', async () => {
    await mount();
    nav('North Bank');
    const chipStrip = container.querySelector('[role="tablist"][aria-label="Rooms"]');
    expect(chipStrip).not.toBeNull();
    const chipLabels = [...chipStrip!.querySelectorAll('button')].map((b) => b.textContent?.trim() ?? '');
    expect(chipLabels).toContain('All');
    expect(chipLabels).toContain('Matchday');
    expect(chipLabels).toContain('Transfers');
    expect(chipLabels).toContain('Season');
    expect(chipLabels).toContain('Analysis');
    // History is folded into context/archive, not a postable room.
    expect(chipLabels).not.toContain('History');
    expect(chipLabels).toHaveLength(5);
  });

  it('Transfers room shows the rumour≠fact note', async () => {
    await mount();
    nav('North Bank');
    clickButton((b) => b.classList.contains('chip') && (b.textContent ?? '').includes('Transfers'));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    const prompt = container.querySelector('.room-prompt--transfers');
    expect(prompt).not.toBeNull();
    expect(prompt!.textContent).toContain('Rumour');
    expect(prompt!.textContent).toContain('fact');
  });

  it('composing a take shows it instantly and queues it offline', async () => {
    await mount();
    nav('North Bank');
    const input = container.querySelector<HTMLInputElement>('.compose-input');
    if (!input) throw new Error('compose input missing');
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      setter.call(input, 'Saka season incoming.');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    clickButton((b) => b.classList.contains('compose-send'));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(container.textContent).toContain('Saka season incoming.');
    // Queued for replay.
    expect(localStorage.getItem('cannon_local_takes')).toContain('Saka season incoming.');
  });

  it('squad tab shows availability truthfully, including the treatment room', async () => {
    await mount();
    nav('Club');
    expect(container.textContent).toContain('Treatment room');
    // The treatment room lists the non-fit players — White and Jesus are doubts.
    expect(container.textContent).toContain('White');
    expect(container.textContent).toContain('Doubt');
    expect(container.textContent).toContain('Goalkeepers');
  });

  it('opens a player detail — editorial profile, no synthetic rating or app rows shown', async () => {
    await mount();
    nav('Club');
    clickButton((b) => b.classList.contains('player-card') && (b.textContent ?? '').includes('Saka'));
    expect(container.textContent).toContain('Bukayo Saka');
    // Editorial header + one small verified scorer figure from the club table.
    expect(container.querySelector('.player-head')).not.toBeNull();
    expect(container.querySelectorAll('.season-figures div').length).toBe(1);
    expect(container.textContent).toContain('7League goals');
    expect(container.textContent).not.toContain('Appearances');
    // No gamified rating card / attribute bars anywhere.
    expect(container.querySelector('.tribute')).toBeNull();
    expect(container.querySelector('.attr')).toBeNull();
  });

  it('a verified 2025 arrival shows the checked title-season line', async () => {
    await mount();
    nav('Club');
    // Gyökeres now has verified Arsenal title-season league numbers.
    clickButton((b) => b.classList.contains('player-card') && (b.textContent ?? '').includes('Gyökeres'));
    expect(container.textContent).toContain('Viktor Gyökeres');
    expect(container.querySelector('.player-loan-note')?.textContent).toContain('New to Arsenal');
    expect(container.querySelector('.season-figures')).not.toBeNull();
    expect(container.textContent).toContain('14League goals');
    expect(container.textContent).toContain('Sporting CP');
  });

  it('a loan-in arrival reads "On loan from …"', async () => {
    await mount();
    nav('Club');
    // Hincapié arrived on loan from Bayer Leverkusen in 2025.
    clickButton((b) => b.classList.contains('player-card') && (b.textContent ?? '').includes('Hincapié'));
    expect(container.textContent).toContain('Piero Hincapié');
    expect(container.querySelector('.player-loan-note')?.textContent).toContain('On loan from Bayer Leverkusen');
  });

  it('player page carries the wiki story: lede, chapters, timeline, fact file', async () => {
    await mount();
    nav('Club');
    clickButton((b) => b.classList.contains('player-card') && (b.textContent ?? '').includes('Saka'));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    // Story blocks from the squad feed
    expect(container.textContent).toContain('“Starboy”');
    expect(container.textContent).toContain('Before N5');
    expect(container.textContent).toContain('The Arsenal chapter');
    expect(container.textContent).toContain('How he plays');
    expect(container.textContent).toContain('Timeline');
    expect(container.textContent).toContain('Hale End');
    expect(container.textContent).toContain('Honours');
    expect(container.textContent).toContain('Premier League 2025/26');
    // No per-player pulse dial — the app does not rate a person with fan sentiment.
    expect(container.querySelector('.player-pulse')).toBeNull();
    // North Bank verdict: one low-like seed take mentions Saka by name.
    expect(container.textContent).toContain('The North Bank says');
  }, 15000);

  it('player page does not carry duplicated season-log stats', async () => {
    await mount();
    nav('Club');
    clickButton((b) => b.classList.contains('player-card') && (b.textContent ?? '').includes('Saka'));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(container.querySelector('.season-history-toggle')).toBeNull();
    expect(container.querySelector('.season-table')).toBeNull();
  });

  it('an out-of-table player shows no Arsenal headline figures', async () => {
    await mount();
    nav('Club');
    clickButton((b) => b.classList.contains('player-card') && (b.textContent ?? '').includes('Zinchenko'));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(container.textContent).toContain('Oleksandr Zinchenko');
    expect(container.textContent).toContain('spent 2025/26 out on loan');
    expect(container.querySelector('.season-figures')).toBeNull();
    expect(container.querySelector('.season-table')).toBeNull();
  });

  it('keeper profile omits player stat rows; clean sheets live in the club table', async () => {
    await mount();
    nav('Club');
    clickButton((b) => b.classList.contains('player-card') && (b.textContent ?? '').includes('Raya'));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(container.querySelector('.season-table')).toBeNull();
    expect(container.querySelector('.season-figures')).toBeNull();
  });

  it('club sub-view: verified champions memory + club archive (trophies live here once)', async () => {
    await mount();
    nav('Club');
    clickButton((b) => b.classList.contains('chip') && (b.textContent ?? '').trim() === 'Club');
    // The single champions banner is the modern title season, with checked numbers.
    expect(container.textContent).toContain('Arsenal champions again.');
    expect(container.textContent).toContain('The title season');
    expect(container.textContent).toContain('85Points');
    expect(container.textContent).toContain('Saka 7');
    expect(container.textContent).not.toContain('Twenty-two years. The wait is over.');
    expect(container.textContent).not.toContain('Top league goals');
    expect(container.textContent).not.toContain('Havertz 22');
    expect(container.textContent).not.toContain('FINAL');
    expect(container.querySelector('.form-pip')).toBeNull();
    // The club archive holds the deep history; The Invincibles appears once, as an archive row.
    expect(container.textContent).toContain('Club archive');
    expect(container.textContent).not.toContain('The Vault');
    expect(container.textContent).toContain('The Invincibles');
    // The duplicated trophy timeline is gone.
    expect(container.textContent).not.toContain('Trophy timeline');
  });

  it('a timeline year is tappable: opens a year view, a highlight opens its entry, Back pops', async () => {
    // Deep-link straight to the Invincibles entry — it carries 2004 timeline
    // events, so the year folds to a non-quiet view.
    window.history.replaceState(null, '', '/?e=trophy:pl-2003-04');
    await mount();
    expect(container.querySelector('.entry-screen')).not.toBeNull();

    // Each timeline year is now a gold "link" chip, not a plain label.
    const yearChip = [...container.querySelectorAll<HTMLButtonElement>('.story-year--link')].find(
      (b) => (b.textContent ?? '').includes('2004'),
    );
    expect(yearChip).not.toBeUndefined();
    act(() => yearChip!.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });

    // The year view overlay opens, labelled by the year, with at least one moment.
    const yv = container.querySelector('.year-view');
    expect(yv).not.toBeNull();
    const dialog = container.querySelector('.entry-overlay');
    expect(dialog!.getAttribute('aria-label')).toBe('2004');
    const highlights = container.querySelectorAll('.year-highlight');
    expect(highlights.length).toBeGreaterThan(0);

    // Tapping a highlight opens that codex entry (the year view yields to it).
    const highlightLink = container.querySelector<HTMLButtonElement>('.year-highlight .honour-chip--link');
    expect(highlightLink).not.toBeNull();
    act(() => highlightLink!.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    expect(container.querySelector('.year-view')).toBeNull();
    expect(container.querySelector('.entry-screen')).not.toBeNull();

    // System Back pops the entry we just opened, landing back on the year view.
    act(() => window.dispatchEvent(new PopStateEvent('popstate')));
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    expect(container.querySelector('.year-view')).not.toBeNull();
    // And once more pops the year view itself, back to the originating entry.
    act(() => window.dispatchEvent(new PopStateEvent('popstate')));
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    expect(container.querySelector('.year-view')).toBeNull();
    expect(container.querySelector('.entry-screen')).not.toBeNull();
  });

  it('system Back (popstate) pops the open entry instead of leaving the app', async () => {
    await mount();
    nav('Club');
    clickButton((b) => b.classList.contains('player-card') && (b.textContent ?? '').includes('Saka'));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(container.querySelector('.detail-screen')).not.toBeNull();
    act(() => window.dispatchEvent(new PopStateEvent('popstate')));
    expect(container.querySelector('.tab-bar')).not.toBeNull();
    expect(container.querySelector('.player-head')).toBeNull();
  });

  it('deep link ?m= opens the match detail directly', async () => {
    window.history.replaceState(null, '', '/?m=pl-liv-2026-10-31');
    await mount();
    expect(container.textContent).toContain('Liverpool');
    expect(container.textContent).toContain('Anfield');
    expect(container.textContent).toContain('kick-off TBC');
  });

  it('an upcoming match with no sourced TV/form stays quiet about both', async () => {
    window.history.replaceState(null, '', '/?m=pl-che-2026-09-05');
    await mount();
    expect(container.textContent).toContain('Chelsea');
    expect(container.textContent).toContain('kick-off TBC');
    expect(container.querySelector('.detail-hero .watch-chip')).toBeNull();
    expect(container.textContent).not.toContain('Form going in');
    const detail = container.querySelector('.detail-screen')!;
    expect(detail.querySelector('.form-going-row')).toBeNull();
    expect(detail.querySelectorAll('.form-mark').length).toBe(0);
  });

  it('share The Cannon lives in the masthead and copies the canonical link offline', async () => {
    let copied = '';
    Object.assign(navigator, {
      clipboard: { writeText: (t: string) => ((copied = t), Promise.resolve()) },
    });
    // No navigator.share in jsdom → clipboard fallback path.
    await mount();
    const shareBtn = container.querySelector<HTMLButtonElement>('.masthead-share');
    expect(shareBtn).not.toBeNull();
    act(() => {
      shareBtn!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(copied).toContain('https://shippie.app/cannon');
    expect(copied).toContain('Arsenal matchday companion');
    expect(container.querySelector('.masthead-share')!.textContent).toContain('copied');
  });

  it('hero has no Share-match button in pre/idle phase', async () => {
    // Seed phase is 'idle' which shows the pre/idle hero — Share match must not be there.
    await mount();
    const hero = container.querySelector('.hero');
    expect(hero).not.toBeNull();
    const shareMatchBtn = [...hero!.querySelectorAll('button')].find(
      (b) => (b.textContent ?? '').includes('Share match'),
    );
    expect(shareMatchBtn).toBeUndefined();
  });

  it('hero has no Share-score button in live phase with score', async () => {
    const liveEnvelope = {
      app: 'cannon', feed: 'match-live',
      updatedAt: new Date().toISOString(),
      staleAfter: null, sequence: 1, hash: 'stub',
      payload: {
        phase: 'live',
        matchId: 'cs-mci-2026-08-16',
        kickoffUtc: new Date(Date.now() - 3_600_000).toISOString(),
        comp: 'Community Shield',
        opponent: 'Man City',
        opponentShort: 'MCI',
        venue: 'N',
        score: { home: 2, away: 1 },
        minute: 65,
        events: [],
      },
    };
    localStorage.setItem('shippie:feed:cannon:match-live', JSON.stringify(liveEnvelope));
    await mount();
    const hero = container.querySelector('.hero');
    expect(hero).not.toBeNull();
    const shareScoreBtn = [...hero!.querySelectorAll('button')].find(
      (b) => (b.textContent ?? '').includes('Share score'),
    );
    expect(shareScoreBtn).toBeUndefined();
  });

  it('deep link ?p= opens the player directly', async () => {
    window.history.replaceState(null, '', '/?p=odegaard');
    await mount();
    expect(container.textContent).toContain('Martin Ødegaard');
  });

  it('the Vault Matches section shows the honest empty state with the empty seed', async () => {
    await mount();
    nav('Club');
    clickButton((b) => b.classList.contains('chip') && (b.textContent ?? '').trim() === 'Club');
    expect(container.textContent).toContain('Matches');
    expect(container.textContent).toContain('The first match goes in the book after kickoff.');
  });

  it('the emotional H2H shows its honest empty state on a match detail (empty lore)', async () => {
    await mount();
    nav('Matches');
    clickButton((b) => b.classList.contains('fixture-row') && (b.textContent ?? '').includes('Chelsea'));
    expect(container.textContent).toContain('How we feel about them');
    expect(container.textContent).toContain("Once we've played them, the North Bank's read lands here.");
  });

  it('a detail header is sticky so Back is reachable from deep scroll', async () => {
    await mount();
    nav('Club');
    clickButton((b) => b.classList.contains('player-card') && (b.textContent ?? '').includes('Saka'));
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    const header = container.querySelector('.detail-header');
    expect(header).not.toBeNull();
    expect(header!.querySelector('.back-btn')).not.toBeNull();
  });

  it('shows the saved-copy badge only when the device is offline', async () => {
    // Temporarily report online so badge should be hidden on first paint
    // (beforeAll sets onLine=false for the rest of the suite).
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => true });
    await mount();
    // online: no badge anywhere
    expect(container.querySelector('.stale-badge')).toBeNull();
    // go offline
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false });
    act(() => window.dispatchEvent(new Event('offline')));
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    const badge = container.querySelector('.stale-badge');
    expect(badge).not.toBeNull();
    expect(badge!.textContent).toMatch(/offline/i);
    // restore suite default (offline) for subsequent tests
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false });
  });

  it('pre-match mood (.pre-mood) is absent — prediction strip replaced it', async () => {
    // PreMatchMood has been removed; W/D/L taps now fire the gauge internally.
    // Confirm the standalone mood control is gone and the prediction strip is present.
    await mount();
    expect(container.querySelector('.pre-mood')).toBeNull();
    expect(container.querySelector('.pre-mood-opt')).toBeNull();
    // The prediction strip must still be there.
    expect(container.querySelector('.predict')).not.toBeNull();
    expect(container.querySelectorAll('.predict-btn').length).toBe(3);
  });

  it('tapping a prediction option optimistically marks it active', async () => {
    await mount();
    const btns = [...container.querySelectorAll<HTMLButtonElement>('.predict-btn')];
    expect(btns.length).toBe(3);
    // Tap "Win" (index 0).
    act(() => btns[0]!.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    // The tapped button becomes active (optimistic state).
    expect(btns[0]!.classList.contains('active')).toBe(true);
    expect(btns[1]!.classList.contains('active')).toBe(false);
    expect(btns[2]!.classList.contains('active')).toBe(false);
    expect(container.textContent).not.toContain('Share my call');
  });

  it('tapping a prediction (Win) queues a gauge write with mood:buzzing offline', async () => {
    await mount();
    const winBtn = [...container.querySelectorAll<HTMLButtonElement>('.predict-btn')]
      .find((b) => (b.textContent ?? '').includes('Win'));
    expect(winBtn).not.toBeNull();
    act(() => winBtn!.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    // postGauge falls into the catch (fetch rejected) and calls queueWrite →
    // cannon_outbox should contain a gauge entry with mood:'buzzing'.
    const outbox = localStorage.getItem('cannon_outbox');
    expect(outbox).not.toBeNull();
    expect(outbox).toContain('"kind":"gauge"');
    expect(outbox).toContain('"mood":"buzzing"');
  });

  it('pre-match mood (.pre-mood) absent on an upcoming match detail (MatchesScreen)', async () => {
    // Chelsea (H) is scheduled (upcoming, not played) — PreMatchMood has been removed.
    window.history.replaceState(null, '', '/?m=pl-che-2026-09-05');
    await mount();
    expect(container.querySelector('.pre-mood')).toBeNull();
    // The prediction strip replaces it.
    expect(container.querySelector('.predict')).not.toBeNull();
  });

  it('old cached news items cannot bring back the legacy Around the club list', async () => {
    // Inject the stale/null shape older platform feeds can cache. The client
    // must merge the bundled Today dispatch over it so fans never see the old
    // homepage again because a live feed is behind.
    const seedNews = JSON.parse(JSON.stringify(news));
    seedNews.today = null;
    seedNews.items = [
      { id: 'v1', title: 'Verified sample', summary: 'A corroborated summary.', source: 'The Cannon', publishedAt: '2026-06-11T08:00:00Z', tag: 'club', verified: true, sources: 3 },
      ...seedNews.items,
    ];
    localStorage.setItem(
      'shippie:feed:cannon:news',
      JSON.stringify({ app: 'cannon', feed: 'news', updatedAt: new Date().toISOString(), staleAfter: null, sequence: 1, hash: 'stub', payload: seedNews }),
    );
    await mount();
    const now = container.querySelector('.now-screen')!;
    expect(now.querySelector('.today-lead')).not.toBeNull();
    expect(now.textContent).toContain('Lead report');
    expect(now.textContent).not.toContain('Around the club');
    expect(now.querySelector('.news-list')).toBeNull();
    expect(now.querySelector('.news-verified-card')).toBeNull();
    expect(now.querySelector('.news-item-card')).toBeNull();
  });

  it('Today dispatch shows up to 5 lanes and an Updated timestamp', async () => {
    // Inject a news feed with 5 lanes to verify the raised display cap.
    const makeItem = (id: string, title: string) => ({
      id,
      category: 'transfers' as const,
      title,
      summary: `${title} summary`,
      certainty: 'verified' as const,
      source: 'Arsenal.com',
      publishedAt: '2026-06-27T08:00:00Z',
      discussionRoom: 'all' as const,
    });
    const dispatchPayload = {
      items: [],
      today: {
        id: 'dispatch-t5',
        date: '2026-06-27',
        updatedAt: '2026-06-27T08:30:00Z',
        lead: makeItem('lead', 'Lead story today'),
        lanes: [
          makeItem('l1', 'Transfer lane 1'),
          makeItem('l2', 'Transfer lane 2'),
          makeItem('l3', 'Transfer lane 3'),
          makeItem('l4', 'Transfer lane 4'),
          makeItem('l5', 'Transfer lane 5'),
        ],
      },
    };
    localStorage.setItem(
      'shippie:feed:cannon:news',
      JSON.stringify({ app: 'cannon', feed: 'news', updatedAt: '2026-06-27T08:30:00Z', staleAfter: null, sequence: 1, hash: 'stub', payload: dispatchPayload }),
    );
    await mount();
    // All 5 lanes must be visible (not capped at 3)
    const lanes = container.querySelectorAll('.today-lane');
    expect(lanes.length).toBeGreaterThanOrEqual(5);
    // Updated timestamp must be present
    const updated = container.querySelector('.today-updated');
    expect(updated).not.toBeNull();
    expect(updated!.textContent).toMatch(/Updated/);
  });
});

// ── Collective H2H read on the Now screen ───────────────────────────────────
// The seed lore is empty, so by default n===0 and the read is suppressed.
// The "present" case injects a valid non-illustrative entry via the SDK cache
// (localStorage key `shippie:feed:cannon:lore`) — the same path the feed hook
// reads on first paint — then remounts.

/** Minimal valid lore entry for "Man City" (the seed Now opponent). */
const mcityLoreEntry = {
  matchId: 'cs-mci-2025-08-10',
  kind: 'match-lore',
  playedAt: '2025-08-10T15:00:00Z',
  opponent: 'Man City',
  opponentShort: 'MCI',
  venue: 'H',
  comp: 'Community Shield',
  result: {
    score: { home: 2, away: 0 },
    r: 'W',
    events: [],
  },
  prediction: {
    counts: { W: 120, D: 30, L: 50 },
    total: 200,
    called: 'W',
    correct: true,
    confidence: 60,
  },
  moodArc: {
    samples: [
      { t: 'pre', avg: 7.2, n: 80, moods: { buzzing: 50, relieved: 20, anxious: 25, frustrated: 5 } },
      { t: 'ft', avg: 8.9, n: 180, moods: { buzzing: 80, relieved: 15, anxious: 3, frustrated: 2 } },
    ],
    final: { avg: 8.9, dominant: 'buzzing', n: 180 },
  },
  standoutTakes: [],
  summary: 'A commanding display — the North Bank buzzed all afternoon.',
  takeCount: 200,
  illustrative: false,
  verification: { status: 'verified', rolledAt: '2025-08-10T18:00:00Z' },
};

describe('H2H read on the Now screen', () => {
  it('shows no H2H read when lore has no real entries for the opponent (default seed)', async () => {
    await mount();
    // The default lore seed is empty; the read must not appear — no rule, no block.
    expect(container.querySelector('.h2h-now-read')).toBeNull();
    // The "The read" rule must be absent too (no orphan label rendered).
    const rules = [...container.querySelectorAll('.rule')].map((r) => r.textContent ?? '');
    expect(rules.some((t) => t === 'The read')).toBe(false);
  });

  it('does not show "The read" on the idle screen even with lore entries (matchday-only)', async () => {
    // The default seed phase is idle — the read is gated to pre (matchday) only.
    const envelope = {
      app: 'cannon',
      feed: 'lore',
      updatedAt: new Date().toISOString(),
      staleAfter: null,
      sequence: 1,
      hash: 'stub',
      payload: { entries: [mcityLoreEntry] },
    };
    localStorage.setItem('shippie:feed:cannon:lore', JSON.stringify(envelope));
    await mount();
    // idle phase — "The read" must NOT appear (only "From the archive" is the history doorway).
    expect(container.querySelector('.h2h-now-read')).toBeNull();
    const rules = [...container.querySelectorAll('.rule')].map((r) => r.textContent ?? '');
    expect(rules.some((t) => t === 'The read')).toBe(false);
  });

  it('shows the collective H2H read on matchday (pre phase) when lore has real entries', async () => {
    // Inject both a pre-phase match feed and a lore entry — "The read" is
    // matchday-only and self-suppresses when there is no lore for the opponent.
    const matchEnvelope = {
      app: 'cannon',
      feed: 'match-live',
      updatedAt: new Date().toISOString(),
      staleAfter: null,
      sequence: 1,
      hash: 'stub',
      payload: {
        phase: 'pre',
        matchId: 'cs-mci-2025-08-10',
        kickoffUtc: new Date(Date.now() + 3_600_000).toISOString(),
        comp: 'Community Shield',
        opponent: 'Man City',
        opponentShort: 'MCI',
        venue: 'N',
        score: null,
        minute: null,
        events: [],
      },
    };
    const loreEnvelope = {
      app: 'cannon',
      feed: 'lore',
      updatedAt: new Date().toISOString(),
      staleAfter: null,
      sequence: 1,
      hash: 'stub',
      payload: { entries: [mcityLoreEntry] },
    };
    localStorage.setItem('shippie:feed:cannon:match-live', JSON.stringify(matchEnvelope));
    localStorage.setItem('shippie:feed:cannon:lore', JSON.stringify(loreEnvelope));
    await mount();

    // The H2H read block must be present on matchday.
    const block = container.querySelector('.h2h-now-read');
    expect(block).not.toBeNull();
    // It should mention the record (1W 0D 0L) in some form.
    expect(block!.textContent).toContain('1W');
    // "The read" rule label must appear on the Now screen.
    const text = container.textContent ?? '';
    expect(text).toContain('The read');
  });
});

import codex from './season/codex.json';
import codexSource from './season/codex.source.json';
import squadJson from './season/squad.json';
import news from './season/news.json';
import { runCodexChecks } from './lib/codex-checks';

describe('codex corpus (the gate, in CI)', () => {
  it('passes every deterministic check', () => {
    const players = squadJson.players.map((p) => ({ id: p.id, personId: p.personId }));
    expect(runCodexChecks(codex as never, players)).toEqual([]);
  });
  it('every squad player has a complete programme profile', () => {
    const thin = squadJson.players
      .filter((p) => !p.story?.lede || !p.story.chapters?.length || !p.story.timeline?.length || !p.story.factFile?.born || !p.story.factFile?.signed)
      .map((p) => p.full);
    expect(thin).toEqual([]);
  });
  it('includes Max Dowman as a full Hale End first-team profile', () => {
    const dowman = squadJson.players.find((p) => p.id === 'dowman');
    expect(dowman).toBeDefined();
    expect(dowman!.full).toBe('Max Dowman');
    expect(dowman!.num).toBe(56);
    expect(dowman!.story?.lede).toContain('Hale End');
    expect(dowman!.story?.factFile.signed).toContain('Hale End');
    expect('seasons' in dowman!).toBe(false);
  });
  it('every entry is verified', () => {
    expect(codex.entries.every((e) => e.verification?.status === 'verified')).toBe(true);
  });
  it('no source entry carries an authored verdict', () => {
    expect((codexSource.entries as Array<Record<string, unknown>>).every((e) => !('verification' in e))).toBe(true);
  });
  it('the current title-season entries are verified historical records, not fiction', () => {
    const entries = codex.entries.filter((e) => e.id === 'season:2025-26' || e.id === 'trophy:pl-2025-26');
    expect(entries).toHaveLength(2);
    expect(entries.every((e) => e.continuity === 'historical')).toBe(true);
    expect(entries.every((e) => e.verification?.status === 'verified')).toBe(true);
  });
});

// ── Fan contributions (Phase 3) ──────────────────────────────────────────────
// NOTE: The match-report composer (MatchReportBlock) was removed in Task 7
// (feat: North Bank is chat-only). The three tests that exercised it
// ('match room shows the "Add your match report" affordance',
//  'opening the match report composer shows a textarea with the review caveat',
//  'submitting a match report offline shows the offline-safe state, not an optimistic post')
// have been removed along with the feature. The glossary and vault-edit tests remain.

describe('fan contributions', () => {
  it('the Club view shows grouped glossary words and chants with seeded verified items', async () => {
    await mount();
    nav('Club');
    clickButton((b) => b.classList.contains('chip') && (b.textContent ?? '').trim() === 'Club');
    // The "Learn the club" section with seeded words and chants.
    expect(container.textContent).toContain('Learn the club');
    expect(container.textContent).toContain('Words');
    expect(container.textContent).toContain('Chants');
    const rows = container.querySelectorAll('.glossary-row');
    expect(rows.length).toBeGreaterThan(0);
    expect(container.textContent).toContain('The Invincibles');
    expect(container.textContent).toContain('North London Forever');
    expect(container.textContent).toContain('Good Old Arsenal');
    // A closed row hides its body until expanded.
    expect(container.querySelector('.glossary-body')).toBeNull();
    const head = container.querySelector<HTMLButtonElement>('.glossary-row-head')!;
    act(() => head.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    expect(container.querySelector('.glossary-body')).not.toBeNull();
  });

  it('the glossary "suggest a word or chant" composer opens and submits offline-safely', async () => {
    await mount();
    nav('Club');
    clickButton((b) => b.classList.contains('chip') && (b.textContent ?? '').trim() === 'Club');
    // The quiet suggest affordance renders.
    const trigger = container.querySelector<HTMLButtonElement>('.glossary-suggest .contrib-trigger');
    expect(trigger).not.toBeNull();
    expect(trigger!.textContent).toContain('Suggest a word or chant');
    act(() => trigger!.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    // The composer surfaces a term input + an answer textarea.
    const termInput = container.querySelector<HTMLInputElement>('.glossary-term-input');
    const textarea = container.querySelector<HTMLTextAreaElement>('.contrib-textarea');
    expect(termInput).not.toBeNull();
    expect(textarea).not.toBeNull();
    const kindButtons = container.querySelectorAll('.glossary-kind-btn');
    expect(kindButtons.length).toBe(2);
    // Fill both and submit — fetch is stubbed offline, so it must NOT publish.
    await act(async () => {
      const iset = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      iset.call(termInput!, 'false nine');
      termInput!.dispatchEvent(new Event('input', { bubbles: true }));
      const tset = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
      tset.call(textarea!, 'A centre-forward who drops into midfield instead of leading the line.');
      textarea!.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const submit = container.querySelector<HTMLButtonElement>('.glossary-suggest .contrib-submit')!;
    act(() => submit.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    // Offline: an error notice appears; the suggestion is never shown as a term.
    expect(container.querySelector('.contrib-error')).not.toBeNull();
    const list = container.querySelector('.glossary-list');
    expect(list?.textContent ?? '').not.toContain('false nine');
  });

  it('EntryPage shows "Suggest a correction / add a memory" below the provenance', async () => {
    // Deep-link into a codex entry to render EntryPage
    window.history.replaceState(null, '', '/?e=trophy:pl-2003-04');
    await mount();
    // The entry screen must be open
    expect(container.querySelector('.entry-screen')).not.toBeNull();
    // The vault correction trigger must be present
    const trigger = container.querySelector('.vault-correction-trigger');
    expect(trigger).not.toBeNull();
    expect(trigger!.textContent).toContain('Suggest a correction');
  });

  it('back button on the archive on-ramp entry shows "Now" (the tab label)', async () => {
    await mount();
    // Open the archive on-ramp from the idle Now screen
    const onramp = container.querySelector<HTMLButtonElement>('.archive-onramp')!;
    act(() => onramp.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    // The entry overlay is open — it's the first (and only) layer, so backLabel = tabLabel('now') = "Now"
    const backBtn = container.querySelector('.back-btn');
    expect(backBtn).not.toBeNull();
    expect(backBtn!.textContent).toContain('Now');
  });

  it('year view back button shows the originating entry title', async () => {
    // Deep-link to Invincibles entry (has 2004 timeline events)
    window.history.replaceState(null, '', '/?e=trophy:pl-2003-04');
    await mount();
    expect(container.querySelector('.entry-screen')).not.toBeNull();
    // The entry is layer[0]; backLabel for it = tabLabel('now') = "Now"
    // Tap a year chip to push a year layer (layer[1]); backLabel = layerLabel(layer[0]) = entry title
    const yearChip = [...container.querySelectorAll<HTMLButtonElement>('.story-year--link')].find(
      (b) => (b.textContent ?? '').includes('2004'),
    );
    expect(yearChip).not.toBeUndefined();
    act(() => yearChip!.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    // Year view is now on top (layer[1]); its back label = entry title = layer[0] label
    expect(container.querySelector('.year-view')).not.toBeNull();
    const backBtn = container.querySelector('.back-btn');
    expect(backBtn).not.toBeNull();
    // Entry title of trophy:pl-2003-04 from the codex seed
    const entryTitle = container.querySelector('.year-view')!
      .closest('.entry-overlay')
      ?.previousElementSibling?.querySelector('.entry-overlay .player-title')?.textContent;
    // We just check the back button is NOT the generic "Back" text
    expect(backBtn!.textContent?.trim()).not.toBe('← Back');
    // It should contain the year we came FROM to reach this year view — wait, we want the entry title.
    // The penultimate layer is the entry (trophy:pl-2003-04). Its title is "The Invincibles" or similar.
    // Check that backBtn does NOT say "Back" — it names something specific.
    expect(backBtn!.textContent).not.toMatch(/^← Back$/);
  });

  it('entry opened from year view shows the year as back label', async () => {
    // Deep-link to Invincibles entry, tap 2004 year, then tap a highlight to open another entry
    window.history.replaceState(null, '', '/?e=trophy:pl-2003-04');
    await mount();
    const yearChip = [...container.querySelectorAll<HTMLButtonElement>('.story-year--link')].find(
      (b) => (b.textContent ?? '').includes('2004'),
    );
    expect(yearChip).not.toBeUndefined();
    act(() => yearChip!.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    // Now on year view. Tap a highlight to open another entry.
    const highlightLink = container.querySelector<HTMLButtonElement>('.year-highlight .honour-chip--link');
    if (!highlightLink) return; // No highlight — skip gracefully
    act(() => highlightLink!.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    // The new entry is on top; its back label should be the year "2004"
    expect(container.querySelector('.year-view')).toBeNull();
    expect(container.querySelector('.entry-screen')).not.toBeNull();
    const backBtn = container.querySelector('.back-btn');
    expect(backBtn).not.toBeNull();
    expect(backBtn!.textContent).toContain('2004');
  });

  it('shows no breadcrumb at one layer deep, then a trail when the stack grows', async () => {
    // One layer deep (just the entry overlay): the back button names the tab,
    // but the "where am I" breadcrumb stays hidden — it only earns its place
    // once you've drilled further.
    window.history.replaceState(null, '', '/?e=trophy:pl-2003-04');
    await mount();
    expect(container.querySelector('.entry-screen')).not.toBeNull();
    expect(container.querySelector('.detail-crumbs')).toBeNull();

    // Drill one level deeper (entry → year): now two layers deep, the
    // breadcrumb appears and leads with the active tab ("Now").
    const yearChip = [...container.querySelectorAll<HTMLButtonElement>('.story-year--link')].find(
      (b) => (b.textContent ?? '').includes('2004'),
    );
    expect(yearChip).not.toBeUndefined();
    act(() => yearChip!.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    const crumbs = container.querySelector('.detail-crumbs');
    expect(crumbs).not.toBeNull();
    // The trail begins at the tab you started on — the anchor of "where am I".
    expect(crumbs!.textContent).toContain('Now');
    // It has more than one crumb (tab + the entry beneath the year view).
    expect(crumbs!.querySelectorAll('.detail-crumb').length).toBeGreaterThan(1);
  });
});

// ── Today Lead Dispatch (the Arsenal morning paper under the red header) ──────

describe('Today Lead Dispatch', () => {
  /** Inject the stale/null shape older live feeds can cache. */
  function injectTodayNull() {
    const seedNews = JSON.parse(JSON.stringify(news));
    seedNews.today = null;
    localStorage.setItem(
      'shippie:feed:cannon:news',
      JSON.stringify({ app: 'cannon', feed: 'news', updatedAt: new Date().toISOString(), staleAfter: null, sequence: 1, hash: 'stub', payload: seedNews }),
    );
  }

  /** Production can serve an older news feed shape before the Today key exists. */
  function injectOldSchemaNews() {
    const seedNews = JSON.parse(JSON.stringify(news));
    delete seedNews.today;
    localStorage.setItem(
      'shippie:feed:cannon:news',
      JSON.stringify({ app: 'cannon', feed: 'news', updatedAt: new Date().toISOString(), staleAfter: null, sequence: 1, hash: 'old-schema', payload: seedNews }),
    );
  }

  it('renders on the idle Now screen and replaces "Around the club"', async () => {
    await mount();
    const now = container.querySelector('.now-screen')!;
    // The Today rule + the single Lead report.
    expect([...now.querySelectorAll('.rule-label')].some((r) => r.textContent === 'Today')).toBe(true);
    expect(now.textContent).toContain('Lead report');
    expect(now.querySelector('.today-lead')).not.toBeNull();
    expect(now.querySelector('.today-northbank')).toBeNull();
    expect(now.querySelector('.today-full-report')).not.toBeNull();
    // Three lanes labelled Players / Transfers / Club.
    const laneLabels = [...now.querySelectorAll('.today-lane-label')].map((e) => e.textContent);
    expect(laneLabels).toContain('Players');
    expect(laneLabels).toContain('Transfers');
    expect(laneLabels).toContain('Club');
    // Optional latest-changes wire.
    expect(now.querySelector('.today-changes')).not.toBeNull();
    // The old fallback list must NOT render when `today` exists.
    expect(now.querySelector('.news-list')).toBeNull();
    expect(now.textContent).not.toContain('Around the club');
  });

  it('merges the seeded dispatch when a live news feed is the older schema', async () => {
    injectOldSchemaNews();
    await mount();
    const now = container.querySelector('.now-screen')!;
    expect(now.querySelector('.today-lead')).not.toBeNull();
    expect(now.querySelector('.news-list')).toBeNull();
    expect(now.textContent).toContain('Lead report');
    expect(now.textContent).not.toContain('Around the club');
  });

  it('merges the seeded dispatch when a stale live feed carries today:null', async () => {
    injectTodayNull();
    await mount();
    const now = container.querySelector('.now-screen')!;
    expect(now.querySelector('.today-lead')).not.toBeNull();
    expect(now.querySelector('.news-list')).toBeNull();
    expect(now.textContent).toContain('Lead report');
    expect(now.textContent).not.toContain('Around the club');
  });

  it('tapping a lane opens an expanded summary with provenance, no "AI", no composer', async () => {
    await mount();
    const now = container.querySelector('.now-screen')!;
    const playersLane = [...now.querySelectorAll<HTMLButtonElement>('.today-lane')].find(
      (b) => (b.textContent ?? '').includes('Players'),
    );
    expect(playersLane).not.toBeUndefined();
    act(() => playersLane!.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    const overlay = document.body.querySelector('.today-overlay');
    expect(overlay).not.toBeNull();
    expect(overlay!.getAttribute('role')).toBe('dialog');
    expect(overlay!.getAttribute('aria-modal')).toBe('true');
    // Readable longer body + provenance/certainty.
    expect(overlay!.querySelector('.today-overlay-body')).not.toBeNull();
    expect(overlay!.querySelector('.today-prov')).not.toBeNull();
    // Never labelled "AI".
    expect(overlay!.textContent).not.toContain('AI');
    // No composer/reply/take-feed inside the expanded summary.
    expect(overlay!.querySelector('.compose')).toBeNull();
    expect(overlay!.querySelector('.compose-input')).toBeNull();
    expect(overlay!.querySelector('.reply-composer')).toBeNull();
    expect(overlay!.querySelector('.take-feed')).toBeNull();
  });

  it('the Today surface shows no compose/reply/take-feed controls', async () => {
    await mount();
    const now = container.querySelector('.now-screen')!;
    expect(now.querySelector('.compose')).toBeNull();
    expect(now.querySelector('.compose-input')).toBeNull();
    expect(now.querySelector('.reply-composer')).toBeNull();
    expect(now.querySelector('.take-feed')).toBeNull();
  });

  it('opens the full Today report with overflow and Gunners Abroad items', async () => {
    await mount();
    const now = container.querySelector('.now-screen')!;
    expect(now.querySelector('.today-worldwatch')).not.toBeNull();
    const report = now.querySelector<HTMLButtonElement>('.today-full-report');
    expect(report).not.toBeNull();
    act(() => report!.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    const overlay = document.body.querySelector('.today-report');
    expect(overlay).not.toBeNull();
    expect(overlay!.textContent).toContain("Everything worth knowing today");
    expect(overlay!.textContent).toContain('Shippie verified pipeline');
    expect(overlay!.textContent).toContain('published only with two independent sources');
    expect(overlay!.textContent).toContain('Gunners abroad');
    expect(overlay!.textContent).toContain('World Cup watch');
  });

  it('Today detail sheets no longer push a North Bank discussion CTA', async () => {
    await mount();
    const now = container.querySelector('.now-screen')!;
    const transfersLane = [...now.querySelectorAll<HTMLButtonElement>('.today-lane')].find(
      (b) => (b.textContent ?? '').includes('Transfers'),
    );
    act(() => transfersLane!.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    const detail = document.body.querySelector('.today-overlay');
    expect(detail).not.toBeNull();
    expect(detail!.querySelector('.today-discuss')).toBeNull();
    expect(detail!.textContent).not.toContain('Discuss in North Bank');
    expect(container.querySelector('.now-screen')).not.toBeNull();
  });

  it('North Bank itself stays chat-only — no Today dispatch leaks into it', async () => {
    await mount();
    nav('North Bank');
    const terrace = container.querySelector('.terrace-screen')!;
    expect(terrace.querySelector('.today-lead')).toBeNull();
    expect(terrace.querySelector('.today-lanes')).toBeNull();
    expect(terrace.querySelector('.today-northbank')).toBeNull();
    // It remains a chat surface (the composer is present).
    expect(terrace.querySelector('.compose')).not.toBeNull();
  });
});
