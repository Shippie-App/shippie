/**
 * Room code → relay room-id derivation for wayfarer trip sharing.
 *
 * The share code is a 6-word human-readable string (e.g. "mango · river ·
 * temple · rain · silk · seven"). The relay room id is a one-way djb2 hash
 * of the normalised code — the relay never learns the human string.
 *
 * Copied from apps/showcase-atlas/src/sync/room-code.ts; only the prefix
 * `atlas-` → `wayfarer-` has changed.
 */

/**
 * Stable hash of the share code → relay room id. Uses djb2-xor; not
 * cryptographic, but strong enough that the relay can't reverse it
 * without brute-forcing the code itself (which is what AES-GCM is for).
 */
export function roomIdFor(code: string): string {
  const normalized = code.trim().toLowerCase();
  let h = 5381;
  for (let i = 0; i < normalized.length; i += 1) {
    h = ((h << 5) + h) ^ normalized.charCodeAt(i);
  }
  return `wayfarer-${(h >>> 0).toString(36)}`;
}

/** Normalise a code typed by the user before hashing / validation. */
export function normalizeCode(raw: string): string {
  return raw.trim().toLowerCase();
}
