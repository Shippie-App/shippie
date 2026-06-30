/**
 * Master switch for cross-app permissions + functionality (intents, transfers).
 *
 * OFF for now — Shippie focuses on individual apps. Reintroduction is intended
 * via the vault later; flip the shipped default to `true` to restore prior behavior.
 *
 * Architecture note: every cross-app handler MUST call `crossAppEnabled()` (never
 * import the raw `CROSS_APP_ENABLED` const directly) so the test-only setter
 * can toggle the live value and reversibility tests remain valid.
 */

/** Documented shipped default — false means cross-app is off. */
export const CROSS_APP_ENABLED = false;

/** Mutable runtime value; starts at the shipped default. */
let runtimeEnabled = CROSS_APP_ENABLED;

/** The live gate every cross-app handler reads. */
export const crossAppEnabled = (): boolean => runtimeEnabled;

/**
 * Test-only: toggle the gate to verify both the gated default and the
 * bring-back path. Always pair with `afterEach(() => __setCrossAppEnabled(false))`
 * to restore the off-by-default state between tests.
 */
export const __setCrossAppEnabled = (v: boolean): void => {
  runtimeEnabled = v;
};
