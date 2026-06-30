/**
 * Wayfarer feedback — "flag as incorrect" affordance.
 *
 * The Shippie iframe SDK has no sdk.feedback.submit() method.
 * Fallback strategy (in order):
 *   1. POST to /__shippie/feedback?slug=wayfarer  (the platform's standard
 *      app-scoped feedback endpoint, same one the Dock's FeedbackSheet uses).
 *      Sends type="other", title="Flag: incorrect", body with the context.
 *   2. Store a local "flags" record in localStorage so nothing is lost if
 *      the platform POST fails (outside container, offline, etc.).
 *
 * Never throws — any failure silently no-ops so the UI stays clean.
 */

export interface FlagArgs {
  city: string;
  kind: 'gem' | 'food' | 'tip' | 'language' | string;
  title: string;
  detail?: string;
}

const LOCAL_FLAGS_KEY = 'wayfarer:incorrect_flags';

function storeLocalFlag(args: FlagArgs): void {
  try {
    const existing: FlagArgs[] = JSON.parse(localStorage.getItem(LOCAL_FLAGS_KEY) ?? '[]') as FlagArgs[];
    existing.push(args);
    // Keep at most 50 local flags
    localStorage.setItem(LOCAL_FLAGS_KEY, JSON.stringify(existing.slice(-50)));
  } catch {
    /* localStorage may not be available */
  }
}

/**
 * Submit a "flag as incorrect" report for the given guide item.
 *
 * NOTE: The Shippie iframe SDK does not expose a feedback.submit() method
 * as of the current SDK version. This function falls back to:
 *   - Platform POST /__shippie/feedback?slug=wayfarer
 *   - Local localStorage record as an offline/out-of-container safety net
 *
 * If a native SDK feedback method is added to @shippie/iframe-sdk in future,
 * replace the fetch call below with sdk.feedback.submit(...).
 */
export async function flagIncorrect(args: FlagArgs): Promise<void> {
  const body = [
    `City: ${args.city}`,
    `Kind: ${args.kind}`,
    `Item: ${args.title}`,
    args.detail ? `Detail: ${args.detail}` : null,
  ].filter(Boolean).join('\n');

  // Always store locally first as a safety net
  storeLocalFlag(args);

  // Attempt the platform feedback endpoint
  try {
    const res = await fetch('/__shippie/feedback?slug=wayfarer', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        type: 'other',
        title: `Flag: ${args.title} (${args.kind})`,
        body,
      }),
    });
    if (res.ok) return;
    // On non-ok response, local flag already stored — no-op
  } catch {
    // Network error or outside iframe container — local flag already stored
  }
}
