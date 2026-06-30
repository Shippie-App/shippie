/**
 * Pure helper for the unsaved-changes guard.
 * Kept separate so it can be unit-tested without DOM dependencies.
 */

/**
 * Returns true when the user should be prompted to confirm discarding changes.
 * @param dirty - Whether the form has unsaved mutations.
 */
export function shouldConfirmDiscard(dirty: boolean): boolean {
  return dirty;
}
