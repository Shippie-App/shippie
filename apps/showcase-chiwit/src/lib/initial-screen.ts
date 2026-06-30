// Which screen a session opens on — pure, no React, unit-tested.
//
// Mood-first first run: a brand-new user (nothing logged, no path chosen)
// lands on the daily check-in (`today`), never on path/persona setup. The
// only thing that safely gates "open on path" is having ALREADY chosen a
// path — sending a path-less user to the Path screen would show them the
// onboarding flow, which *is* the disruption we're removing.
//
//   - new user (no path)            → 'today'  (the check-in)
//   - returning user with a path    → 'path'   (their coach home, undisrupted)
//   - returning user, only ever
//     checked in (no path)          → 'today'  (the check-in is their home)

import type { ChiwitState } from './store';
import { hasPath } from './coach';

export function initialScreen(state: ChiwitState): 'path' | 'today' {
  return hasPath(state) ? 'path' : 'today';
}
