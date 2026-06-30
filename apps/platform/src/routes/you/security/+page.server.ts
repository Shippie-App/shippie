/**
 * /you/security — owner Back up & sync setup.
 *
 * load: requireAdmin lets the setup route through when recovery_account_id is
 * still null — the exact case for first-time setup. Returns setupDone flag.
 *
 * actions.setup (all-or-nothing):
 *   1. Verify the main phrase sig (ECDSA over "shippie-vault-auth:v1:<nonce>").
 *   2. Verify the spare phrase sig (same message pattern).
 *   3. linkPhraseToUser  → sets vault_account_id.
 *   4. generateAndLinkBackupPhrase → sets recovery_account_id (turns on the gate).
 *   5. Mint shippie_device_verified cookie for THIS browser so the owner is not
 *      immediately locked out after the gate activates.
 *
 * If any verification or DB step fails, return fail() before writing anything
 * (steps 3+4 are the only DB writes — if 3 succeeds but 4 fails the DB write
 * in step 3 still committed; the owner can re-run setup safely because
 * linkPhraseToUser is idempotent when the same accountId is submitted again).
 */
import { fail } from '@sveltejs/kit';
import type { PageServerLoad, Actions } from './$types';
import { requireAdmin } from '$server/admin/auth';
import { signDeviceMarker, deviceCookieName, DEVICE_TTL_SECONDS } from '$server/admin/device-marker';
import { linkPhraseToUser, generateAndLinkBackupPhrase } from './security-helpers';
import { accountIdFor, verifySignature } from '$server/vault/crypto';

export const load: PageServerLoad = async (event) => {
  // requireAdmin redirects setup-incomplete admins away from /admin, but allows
  // this setup surface through so the owner can finish Back up & sync.
  const user = await requireAdmin(event);
  const db = event.platform?.env?.DB;
  if (!db) return { user, setupDone: false };

  const row = await db
    .prepare('SELECT vault_account_id, recovery_account_id FROM users WHERE id = ?')
    .bind(user.id)
    .first<{ vault_account_id: string | null; recovery_account_id: string | null }>();

  return {
    user,
    setupDone: Boolean(row?.vault_account_id && row?.recovery_account_id),
  };
};

export const actions: Actions = {
  /**
   * Setup action — link the main + spare phrases and mint the first device cookie.
   *
   * Expected FormData keys:
   *   primaryAccountId          — b64url(sha256(primarySigningPubkey)), client-derived
   *   primarySigningPubkey      — raw P-256 public key, b64url
   *   primaryEncryptionPubkey   — raw P-256 encryption public key, b64url
   *   primaryNonce              — nonce from /__shippie/auth/phrase/challenge
   *   primarySig                — ECDSA sig over "shippie-vault-auth:v1:<primaryNonce>"
   *   backupAccountId           — b64url(sha256(backupSigningPubkey)), client-derived
   *   backupSigningPubkey
   *   backupEncryptionPubkey
   *   backupNonce
   *   backupSig                 — ECDSA sig over "shippie-vault-auth:v1:<backupNonce>"
   */
  setup: async (event) => {
    const user = await requireAdmin(event);
    const db = event.platform?.env?.DB;
    const authSecret = event.platform?.env?.AUTH_SECRET;
    if (!db || !authSecret) return fail(503, { error: 'unavailable' });

    const fd = await event.request.formData();
    const get = (k: string): string => ((fd.get(k) as string | null) ?? '').trim();

    const primaryAccountId = get('primaryAccountId');
    const primarySigningPubkey = get('primarySigningPubkey');
    const primaryEncryptionPubkey = get('primaryEncryptionPubkey');
    const primaryNonce = get('primaryNonce');
    const primarySig = get('primarySig');

    const backupAccountId = get('backupAccountId');
    const backupSigningPubkey = get('backupSigningPubkey');
    const backupEncryptionPubkey = get('backupEncryptionPubkey');
    const backupNonce = get('backupNonce');
    const backupSig = get('backupSig');

    if (
      !primaryAccountId || !primarySigningPubkey || !primaryEncryptionPubkey ||
      !primaryNonce || !primarySig ||
      !backupAccountId || !backupSigningPubkey || !backupEncryptionPubkey ||
      !backupNonce || !backupSig
    ) {
      return fail(400, { error: 'missing_fields' });
    }

    // Verify the client's claimed accountIds match the server-derived values
    // (prevents pubkey substitution attacks).
    const derivedPrimary = await accountIdFor(primarySigningPubkey);
    if (derivedPrimary !== primaryAccountId) return fail(400, { error: 'bad_account_id' });

    const derivedBackup = await accountIdFor(backupSigningPubkey);
    if (derivedBackup !== backupAccountId) return fail(400, { error: 'bad_account_id' });

    // Prevent submitting the same phrase for both roles.
    if (primaryAccountId === backupAccountId) {
      return fail(400, { error: 'primary_backup_must_differ' });
    }

    // Verify the main phrase auth signature over its nonce.
    const primaryMsg = `shippie-vault-auth:v1:${primaryNonce}`;
    if (!(await verifySignature(primarySigningPubkey, primaryMsg, primarySig))) {
      return fail(400, { error: 'bad_primary_signature' });
    }

    // Verify the spare phrase auth signature over its nonce.
    const backupMsg = `shippie-vault-auth:v1:${backupNonce}`;
    if (!(await verifySignature(backupSigningPubkey, backupMsg, backupSig))) {
      return fail(400, { error: 'bad_backup_signature' });
    }

    // --- DB writes: link both phrases (all-or-nothing via try/catch) ---
    try {
      // Step 1: link the main phrase → sets vault_account_id.
      await linkPhraseToUser(
        db,
        db,
        user.id,
        primaryAccountId,
        primarySigningPubkey,
        primaryEncryptionPubkey,
      );

      // Step 2: link the spare phrase → sets recovery_account_id.
      // This is the LAST write; it activates the requireAdmin device-cookie gate.
      // The device cookie (step 3) must be minted BEFORE this write returns to the
      // browser, which it will be — cookies are set on the response that carries this
      // action result.
      await generateAndLinkBackupPhrase(
        db,
        db,
        user.id,
        backupAccountId,
        backupSigningPubkey,
        backupEncryptionPubkey,
      );
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'db_error';
      return fail(400, { error: msg });
    }

    // Step 3: mint the first shippie_device_verified cookie for this browser.
    // adminDeviceVersion defaults to 1 (set by Phase 1 migration).
    const versionRow = await db
      .prepare('SELECT admin_device_version FROM users WHERE id = ?')
      .bind(user.id)
      .first<{ admin_device_version: number }>();
    const version = versionRow?.admin_device_version ?? 1;

    const secure = event.url.protocol === 'https:';
    const cookieToken = await signDeviceMarker(user.id, version, authSecret);
    event.cookies.set(deviceCookieName(secure), cookieToken, {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      secure,
      maxAge: DEVICE_TTL_SECONDS,
      ...(secure ? { domain: '.shippie.app' } : {}),
    });

    return { ok: true as const };
  },
};
