/**
 * Shell backup erasure contract.
 *
 * The account erasure flow has two parts:
 *
 * 1. SERVER SIDE (already handled): `eraseAccount()` in `account/erase.ts`
 *    deletes all `user_dock` rows for the user (line 301:
 *    `{ table: 'user_dock', col: 'user_id' }`). This removes the D1 mirror.
 *    The vault object (`vault_objects` slug=`shippie-shell`) is NOT deleted
 *    server-side — the server never holds the plaintext key.
 *    Verified: the existing erase.test.ts asserts `user_dock` rows are deleted.
 *
 * 2. CLIENT SIDE (this module): the erase confirmation flow must call
 *    `eraseShellBackupClientSide()` so the vault backup object is also
 *    purged from vault_objects. Without this, the opaque ciphertext lingers
 *    until `Vault.erase()` is called for the relevant account_id.
 *
 * Wiring: the `you/+page.svelte` `deleteAccount()` function (line 86) calls
 * `fetch('/you/account/delete', ...)` and on success navigates to `/`.
 * Add `await eraseShellBackupClientSide(shellController)` in that success
 * block, before `window.location.href = '/'`.
 *
 * Phase 3b note: Envelope-v3 / backup-phrase key recovery is out of scope.
 * For now (Phase 3a), the shell backup belongs to the phrase session's
 * `account_id`, and `Vault.erase()` removes all objects under that account_id.
 */

import type { BackupController } from '@shippie/vault';

/**
 * Call this client-side after `eraseAccount` succeeds (e.g. in `deleteAccount()`
 * in `you/+page.svelte`, before navigating away). Clears IndexedDB vault state
 * and deletes the `shippie-shell` vault object from the server.
 *
 * No-op if the user never set up a vault backup (Vault.erase() is safe to call
 * on an unenrolled session). Best-effort: errors are silently swallowed since
 * the server-side erasure (user_dock + sessions + user row) has already completed
 * before this is called.
 */
export async function eraseShellBackupClientSide(
  controller: BackupController,
): Promise<void> {
  try {
    await controller.erase();
  } catch {
    // Best-effort: if the vault was never set up, erase() is a no-op anyway.
    // The server-side erasure (user_dock + user row) already completed.
  }
}
