export const SHIPPIE_BACKUP_MAGIC = 'SHIPPIEBAK';
/** v1 = passphrase (PBKDF2) backup; the byte written for the original format. */
export const SHIPPIE_BACKUP_VERSION = 1;
/** v2 = identity-keyed (HKDF-from-vault-key) backup — used by @shippie/vault. */
export const SHIPPIE_BACKUP_VERSION_IDENTITY = 2;
/** v3 = master-key-wrapped envelope (AES-GCM around random MK). */
export const SHIPPIE_BACKUP_VERSION_ENVELOPE_MK = 3;
export const QUOTA_WARNING_RATIO = 0.8;
export const QUOTA_CRITICAL_RATIO = 0.95;

export interface ShippieBackupHeader {
  appId: string;
  schemaVersion: number;
  createdAt: string;
  /** 'PBKDF2-SHA256' = v1 passphrase backups; 'hkdf-identity' = v2 vault backups; 'envelope-mk' = v3 MK-wrapped backups. */
  kdf: 'PBKDF2-SHA256' | 'hkdf-identity' | 'envelope-mk';
  /** PBKDF2 salt (v1). Empty string for v2 (the key is identity-derived). */
  salt: string;
  nonce: string;
  tables: string[];
  contentHash: string;
  /** v2 only: the app slug bound into the AEAD AAD. */
  info?: string;
}

/**
 * A local-first store that serialises itself to bytes and rehydrates from them.
 * Apps implement this so `@shippie/vault` can back them up generically. Distinct
 * from showcase-kit-v2's file-export `BackupableStore` (which is Blob/passphrase
 * based) — this is raw snapshot bytes.
 */
export interface SnapshotStore {
  snapshot(): Promise<Uint8Array>;
  restore(bytes: Uint8Array): Promise<void>;
}

export function quotaWarningLevel(
  usedBytes: number,
  quotaBytes?: number,
): 'none' | 'high' | 'critical' {
  if (!quotaBytes || quotaBytes <= 0) return 'none';
  const ratio = usedBytes / quotaBytes;
  if (ratio >= QUOTA_CRITICAL_RATIO) return 'critical';
  if (ratio >= QUOTA_WARNING_RATIO) return 'high';
  return 'none';
}
