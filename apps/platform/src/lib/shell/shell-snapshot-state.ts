// apps/platform/src/lib/shell/shell-snapshot-state.ts
// Scope: saved apps only. Recents and launchCounts are NOT in the snapshot.

export interface ShellSlugEntry {
  slug: string;
  /** ISO 8601 — when this slug was last saved or tombstoned */
  savedAt: string;
  /** null = active; non-null ISO = tombstoned (removed) */
  removedAt: string | null;
}

export interface ShellSnapshotPayload {
  v: 1;
  /** ISO 8601 — the wall-clock time this snapshot was taken */
  updatedAt: string;
  /** LWW-per-slug saved-apps list, tombstones included. THE ONLY BACKED-UP FIELD. */
  slugs: ShellSlugEntry[];
}

export interface MergeResult {
  merged: ShellSnapshotPayload;
  /** true when the remote snapshot provided at least one newer slug entry */
  remoteWon: boolean;
}

/**
 * Merge two shell state snapshots (saved apps only).
 *
 * Rules:
 * - Per slug, the entry with the lexicographically later `savedAt` wins (LWW).
 *   Tombstones are carried in the merged output (never delete-by-absence).
 * - `updatedAt`: max of both snapshots.
 * - `remoteWon`: true if any remote slug entry was newer than the local one.
 * - D1 is the reconciled source of truth for accountful users — this function
 *   produces the merged slug list; the caller writes it back through account-dock.ts.
 *
 * Both arguments must already be validated (v:1 payloads).
 */
export function mergeShellState(
  local: ShellSnapshotPayload,
  remote: ShellSnapshotPayload,
): MergeResult {
  let remoteWon = false;

  // ── Slug merge: LWW by savedAt ──────────────────────────────────────────
  const slugMap = new Map<string, ShellSlugEntry>();
  for (const entry of local.slugs) {
    slugMap.set(entry.slug, entry);
  }
  for (const entry of remote.slugs) {
    const existing = slugMap.get(entry.slug);
    if (!existing || entry.savedAt > existing.savedAt) {
      slugMap.set(entry.slug, entry);
      if (existing) remoteWon = true; // remote updated something local had
      if (!existing) remoteWon = true; // remote has a slug local doesn't
    }
  }
  const slugs = [...slugMap.values()];

  // NOTE: Recents and launchCounts are NOT in the payload (device-personal — see Decision A1).

  // ── updatedAt: take the later timestamp ─────────────────────────────────
  const updatedAt =
    local.updatedAt > remote.updatedAt ? local.updatedAt : remote.updatedAt;
  if (remote.updatedAt > local.updatedAt) remoteWon = true;

  return {
    merged: { v: 1, updatedAt, slugs },
    remoteWon,
  };
}

/** Serialise a payload to bytes for the vault. */
export function encodeShellPayload(payload: ShellSnapshotPayload): Uint8Array {
  return new TextEncoder().encode(JSON.stringify(payload));
}

/** Deserialise bytes from the vault. Throws on invalid payload. */
export function decodeShellPayload(bytes: Uint8Array): ShellSnapshotPayload {
  const parsed = JSON.parse(new TextDecoder().decode(bytes)) as Partial<ShellSnapshotPayload>;
  // Only slugs and updatedAt are required — recents/launchCounts are not in the payload.
  if (parsed.v !== 1 || !parsed.slugs || !parsed.updatedAt) {
    throw new Error('invalid ShellSnapshotPayload');
  }
  return parsed as ShellSnapshotPayload;
}
