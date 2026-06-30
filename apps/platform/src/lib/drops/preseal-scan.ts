/**
 * Browser-safe pre-encryption safety scan.
 *
 * Sealed Drops are encrypted client-side, so Shippie never sees the plaintext.
 * To keep a proactive safety filter without that visibility, the browser runs
 * this lightweight scan on the raw bytes BEFORE sealing. It ports the
 * block-severity string/pattern rules from the server's `runLocalToolPolicyScan`
 * (`packages/analyse/src/local-tool-policy.ts`) — the third-party
 * storage / auth / analytics / ads / external-write categories that would make
 * a "private" artefact silently exfiltrate. Only `block` rules are ported (the
 * `warn`-severity disclosure heuristics are server-side conversion guidance,
 * not a safety gate, and don't apply to opaque sealed content).
 *
 * Browser-safe: no Node/Workers imports, no DOM. Operates on a decoded text
 * view for text-ish MIME types only; binary formats (images, audio, video,
 * pdf, fonts, wasm) are not scanned — pattern-matching their bytes as text is
 * meaningless and would false-positive on incidental substrings.
 */

const decoder = new TextDecoder('utf-8', { fatal: false });

export type PresealScanResult = { ok: true } | { ok: false; reason: string };

interface PresealRule {
  id: string;
  reason: string;
  patterns: RegExp[];
}

/**
 * Ported 1:1 from the server `PATTERN_RULES` block-severity entries
 * (cloud-storage-supabase, cloud-storage-firebase, cloud-storage-appwrite-pocketbase,
 * third-party-auth, analytics-tracker, ad-sdk). Each `reason` is a person-
 * friendly version of the server `title`.
 */
const PRESEAL_RULES: PresealRule[] = [
  {
    id: 'cloud-storage-supabase',
    reason: 'This content embeds a Supabase client — sealed Drops can’t ship third-party cloud storage.',
    patterns: [/@supabase\/supabase-js\b/i, /\bsupabase\.from\s*\(/i, /\bsupabase\.storage\b/i],
  },
  {
    id: 'cloud-storage-firebase',
    reason: 'This content embeds Firebase/Firestore — sealed Drops can’t ship third-party cloud storage.',
    patterns: [
      /\bfirebase\/(?:app|firestore|database|storage|auth)\b/i,
      /\bgetFirestore\s*\(/i,
      /\bgetDatabase\s*\(/i,
      /\bgetStorage\s*\(/i,
    ],
  },
  {
    id: 'cloud-storage-appwrite-pocketbase',
    reason: 'This content embeds a hosted backend client (Appwrite/PocketBase/etc.) — not allowed in a sealed Drop.',
    patterns: [/\bappwrite\b/i, /\bpocketbase\b/i, /@neondatabase\/serverless\b/i, /@planetscale\/database\b/i],
  },
  {
    id: 'third-party-auth',
    reason: 'This content embeds a third-party login (Clerk/Auth0/NextAuth/etc.) — sealed Drops can’t require external auth.',
    patterns: [
      /\bnext-auth\b/i,
      /@clerk\//i,
      /@auth0\//i,
      /\bfirebase\/auth\b/i,
      /\bsupabase\.auth\b/i,
      /\bsignInWith(?:Popup|Redirect|EmailAndPassword)\b/i,
    ],
  },
  {
    id: 'analytics-tracker',
    reason: 'This content embeds third-party analytics/tracking — sealed Drops don’t ship trackers.',
    patterns: [
      /\bgtag\s*\(/i,
      /\bdataLayer\b/i,
      /googletagmanager\.com/i,
      /google-analytics\.com/i,
      /\bmixpanel(?:-browser)?\b/i,
      /\bposthog-js\b/i,
      /@segment\/analytics/i,
      /\bamplitude-js\b/i,
      /\bfbq\s*\(/i,
      /connect\.facebook\.net\/.*\/fbevents\.js/i,
    ],
  },
  {
    id: 'ad-sdk',
    reason: 'This content embeds ad-network code — remove the ad library before sealing.',
    patterns: [/adsbygoogle/i, /googlesyndication\.com/i, /doubleclick\.net/i, /adservice\.google\./i],
  },
];

/**
 * Text-ish MIME types worth decoding + scanning. Anything else (image/*,
 * audio/*, video/*, application/pdf, fonts, wasm, octet-stream) is treated as
 * opaque binary and allowed without inspection.
 */
function isScannableMime(mime: string): boolean {
  const m = mime.toLowerCase().split(';')[0]?.trim() ?? '';
  if (m.startsWith('text/')) return true;
  if (m === 'image/svg+xml') return true; // SVG is XML/markup and can carry script
  return (
    m === 'application/javascript' ||
    m === 'application/ecmascript' ||
    m === 'application/json' ||
    m === 'application/xml' ||
    m === 'application/manifest+json' ||
    m === 'application/xhtml+xml'
  );
}

export function presealScan(bytes: Uint8Array, mime: string): PresealScanResult {
  if (!isScannableMime(mime)) return { ok: true };
  const body = decoder.decode(bytes);
  for (const rule of PRESEAL_RULES) {
    for (const pattern of rule.patterns) {
      pattern.lastIndex = 0;
      if (pattern.test(body)) {
        return { ok: false, reason: rule.reason };
      }
    }
  }
  return { ok: true };
}
