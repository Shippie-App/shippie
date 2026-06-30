/**
 * Cards — RSVP client logic (Sealed-Collection W3).
 *
 * This is the *delivery-reliability* layer for a wedding invite. A lost RSVP is
 * not a dropped analytics ping — it is a person turned away at the door, or an
 * empty chair the couple paid for. So `submitRsvp` retries hard on transient
 * failures and, when it genuinely cannot deliver, returns a clear permanent
 * failure the UI is obliged to surface (never a silent success).
 *
 * Collection endpoint contract (built by a separate track — target exactly):
 *   POST /api/collections/{id}
 *     anonymous; body { "blob": "<text>" } (here blob = JSON.stringify(rsvp))
 *     -> 201 { ok: true, receiptId }
 *     rejects: 410 out-of-window, over-cap, oversized (>64KB)
 *   GET /api/collections/{id}
 *     collector-only; header x-collection-read-token: <token>
 *     -> { submissions: [{ id, blob, createdAt }] }
 */

export type Attending = 'accept' | 'decline';

export interface Rsvp {
  name: string;
  attending: Attending;
  dietary?: string;
  message?: string;
}

export interface SubmitOk {
  ok: true;
  receiptId: string;
}

/**
 * Permanent failure. `kind` lets the UI distinguish "the window closed / we're
 * full" (no point retrying, tell the guest to contact the couple) from "we
 * tried hard and the network never came back" (offer a manual retry).
 */
export interface SubmitFail {
  ok: false;
  kind: 'closed' | 'rejected' | 'network';
  status?: number;
  message: string;
}

export type SubmitResult = SubmitOk | SubmitFail;

export interface SubmitOptions {
  /** Injectable fetch — defaults to global fetch. */
  fetchImpl?: typeof fetch;
  /** Number of *retries* after the first attempt. Default 3 (4 attempts total). */
  retries?: number;
  /** Base backoff in ms (doubles each retry). Default 400. Tests pass 0. */
  backoffMs?: number;
  /** Injectable sleep so tests don't actually wait. */
  sleepImpl?: (ms: number) => Promise<void>;
}

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

/** A response is worth retrying if the server is having a bad moment (5xx) or 429. */
function isRetryableStatus(status: number): boolean {
  return status >= 500 || status === 429;
}

/**
 * Submit a single RSVP to a collection, retrying with exponential backoff on
 * network errors and transient (5xx / 429) responses. Returns a discriminated
 * result the UI can branch on — it never throws for an expected failure.
 */
export async function submitRsvp(
  endpoint: string,
  id: string,
  rsvp: Rsvp,
  options: SubmitOptions = {},
): Promise<SubmitResult> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const retries = options.retries ?? 3;
  const backoffMs = options.backoffMs ?? 400;
  const sleep = options.sleepImpl ?? defaultSleep;

  const url = `${endpoint.replace(/\/$/, '')}/api/collections/${encodeURIComponent(id)}`;
  const body = JSON.stringify({ blob: JSON.stringify(rsvp) });

  let lastNetworkError = '';

  for (let attempt = 0; attempt <= retries; attempt++) {
    if (attempt > 0) {
      // Exponential backoff: base * 2^(attempt-1) -> base, 2base, 4base...
      await sleep(backoffMs * 2 ** (attempt - 1));
    }

    let response: Response;
    try {
      response = await fetchImpl(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body,
      });
    } catch (error) {
      // Network-level failure (offline, DNS, reset). Retry.
      lastNetworkError = error instanceof Error ? error.message : String(error);
      continue;
    }

    if (response.ok) {
      let receiptId = '';
      try {
        const data = (await response.json()) as { receiptId?: string };
        receiptId = data?.receiptId ?? '';
      } catch {
        receiptId = '';
      }
      return { ok: true, receiptId };
    }

    // 410 = window closed; 4xx (other than 429) = the server rejected us on
    // purpose (over-cap, oversized, malformed). Retrying won't help.
    if (response.status === 410) {
      // 410 covers BOTH a not-yet-open and an already-closed window — the server
      // distinguishes them in the JSON `error`. Don't tell a guest who arrived
      // early that it's "closed".
      let serverError = '';
      try {
        serverError = ((await response.json()) as { error?: string })?.error ?? '';
      } catch {
        serverError = '';
      }
      const notOpenYet = serverError === 'window_not_open';
      return {
        ok: false,
        kind: 'closed',
        status: 410,
        message: notOpenYet
          ? 'RSVPs aren’t open yet — check back closer to the date.'
          : 'RSVPs are closed for this celebration.',
      };
    }
    if (!isRetryableStatus(response.status)) {
      return {
        ok: false,
        kind: 'rejected',
        status: response.status,
        message: 'We could not record this RSVP.',
      };
    }
    // Retryable server status — fall through to the next attempt.
    lastNetworkError = `server responded ${response.status}`;
  }

  // Exhausted retries on transient failures.
  return {
    ok: false,
    kind: 'network',
    message: lastNetworkError || 'We could not reach the celebration. Please try again.',
  };
}

// ---------------------------------------------------------------------------
// Summarising collected RSVPs (dashboard side)
// ---------------------------------------------------------------------------

export interface CollectionSubmission {
  id: string;
  blob: string;
  createdAt: string | number;
}

export interface RsvpRow {
  name: string;
  attending: Attending | 'unknown';
  dietary: string;
  message: string;
}

export interface RsvpSummary {
  confirmed: number;
  declined: number;
  /** Submissions whose blob did not parse into a usable RSVP. */
  awaiting: number;
  rows: RsvpRow[];
}

function coerceString(value: unknown): string {
  if (value == null) return '';
  return String(value).trim();
}

/**
 * Parse collection submission blobs into rows + headline counts.
 *
 * "awaiting" counts submissions we received but couldn't read as a clear
 * accept/decline (corrupt blob, unexpected shape) — surfaced so the couple
 * notices something needs a human look rather than it vanishing.
 */
export function summariseRsvps(submissions: CollectionSubmission[]): RsvpSummary {
  const rows: RsvpRow[] = [];
  let confirmed = 0;
  let declined = 0;
  let awaiting = 0;

  for (const submission of submissions) {
    let parsed: Partial<Rsvp> | null = null;
    try {
      parsed = JSON.parse(submission.blob) as Partial<Rsvp>;
    } catch {
      parsed = null;
    }

    if (!parsed || typeof parsed !== 'object') {
      awaiting++;
      continue;
    }

    const attendingRaw = coerceString(parsed.attending).toLowerCase();
    let attending: RsvpRow['attending'];
    if (attendingRaw === 'accept') {
      attending = 'accept';
      confirmed++;
    } else if (attendingRaw === 'decline') {
      attending = 'decline';
      declined++;
    } else {
      attending = 'unknown';
      awaiting++;
    }

    rows.push({
      name: coerceString(parsed.name),
      attending,
      dietary: coerceString(parsed.dietary),
      message: coerceString(parsed.message),
    });
  }

  return { confirmed, declined, awaiting, rows };
}

// ---------------------------------------------------------------------------
// Caterer CSV export
// ---------------------------------------------------------------------------

/** Escape a single CSV field per RFC 4180 (quote if it contains , " or newline). */
function csvField(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

const ATTENDING_LABEL: Record<RsvpRow['attending'], string> = {
  accept: 'Attending',
  decline: 'Not attending',
  unknown: 'Awaiting',
};

/**
 * Build a caterer-ready CSV: name, attending, dietary. Always emits a header
 * row, and uses CRLF line endings (what spreadsheet apps expect).
 */
export function rsvpsToCsv(rows: RsvpRow[]): string {
  const lines: string[] = ['Name,Attending,Dietary'];
  for (const row of rows) {
    lines.push(
      [csvField(row.name), csvField(ATTENDING_LABEL[row.attending]), csvField(row.dietary)].join(','),
    );
  }
  return lines.join('\r\n');
}
