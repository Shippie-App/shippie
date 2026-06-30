import type { Take } from '../lib/types';

/**
 * A tiny offline floor: fictional low-like fan comments so the terrace does not
 * feel abandoned before the first live posts arrive.
 */
const NOW = Date.now();
const MIN = 60_000;

export const SEED_TAKES: Take[] = [
  {
    id: 'seed-1',
    handle: 'CardiffCal',
    thread: 'MATCH',
    text: 'Cardiff for the Shield feels odd in a good way. Train tabs open already, just need the kick-off time to stop being mysterious.',
    up: 12,
    down: 0,
    createdAt: NOW - 2 * MIN,
    matchId: 'cs-mci-2026-08-16',
    myVote: null,
  },
  {
    id: 'seed-2',
    handle: 'N5Maya',
    thread: 'SEASON',
    text: 'Coventry first under the lights would be lovely, but also exactly the sort of opener where everyone expects champions to make it boring. Please make it boring.',
    up: 9,
    down: 1,
    createdAt: NOW - 8 * MIN,
    matchId: 'pl-cov-2026-08-21',
    myVote: null,
  },
  {
    id: 'seed-3',
    handle: 'AshburtonJules',
    thread: 'ANALYSIS',
    text: "If the Saka extension lands before Cardiff I may become unbearable for a week. He's the one I keep refreshing for.",
    up: 7,
    down: 0,
    createdAt: NOW - 15 * MIN,
    matchId: null,
    myVote: null,
  },
];
