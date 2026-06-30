/**
 * Server-side product feature flags.
 *
 * Flags here are compile-time constants, not per-request config: they gate
 * whole product surfaces so the public UI, APIs, and docs present a single,
 * coherent story. Flip one to re-enable a surface; leave it off to keep the
 * feature out of the public product entirely.
 */

/**
 * Remix (fork/clone another maker's app into your own deploy).
 *
 * OFF by default. Shippie is presented as an open-source *platform*; the apps
 * built on it are private/proprietary unless a maker explicitly opts in. With
 * Remix off, no app is surfaced as remixable, the remix CTA/filter are hidden,
 * and the remix APIs return 404. The remix engine code is retained behind this
 * flag for future use but must not be exposed publicly while it is off.
 *
 * This does NOT affect editing content *inside* an app you own (e.g. editing a
 * recipe in a cooking app) — that is not app remixing.
 */
export const REMIX_ENABLED = false;
