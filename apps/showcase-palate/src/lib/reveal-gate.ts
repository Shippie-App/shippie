/**
 * One-shot reveal gate.
 *
 * A local-first app shows its UI as soon as either (a) its async backup/restore
 * init settles, or (b) a fallback timeout elapses — whichever is first — and
 * never reveals more than once. This keeps a slow or hanging network-touching
 * init from trapping the user on a loading screen (the failure mode where a
 * transient hosted 503 made palate look like a dead app).
 *
 * Pure and synchronous so the once-semantics are unit-testable without a clock.
 */
export interface RevealGate {
  /** Reveal now if not already revealed. Safe to call repeatedly. */
  fire(): void;
  /** True once `fire()` has run at least once. */
  readonly fired: boolean;
}

export function makeRevealGate(reveal: () => void): RevealGate {
  let done = false;
  return {
    fire() {
      if (done) return;
      done = true;
      reveal();
    },
    get fired() {
      return done;
    },
  };
}
