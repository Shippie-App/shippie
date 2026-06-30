import { describe, expect, it } from 'vitest';
import { getTableColumns } from 'drizzle-orm';
import { vaultIdentities, vaultObjects, vaultSessions, vaultTransfers, vaultDataOwners, vaultKeyWraps } from '../db/schema/vault';

/**
 * The Vault's core promise: Shippie stores no personal data. This test fails the
 * build if any PII-shaped column is ever added to a vault table.
 */
const PII = /email|name|ip|user.?agent|phone|address|display|avatar|location|bio/i;

describe('vault schema is PII-free', () => {
  const tables = { vaultIdentities, vaultObjects, vaultSessions, vaultTransfers };
  for (const [label, table] of Object.entries(tables)) {
    it(`${label} has no PII-shaped columns`, () => {
      const cols = Object.values(getTableColumns(table)).map((c) => c.name);
      expect(cols.filter((c) => PII.test(c))).toEqual([]);
    });
  }
  it('vault_identities holds only id + public keys + timestamp', () => {
    const cols = Object.values(getTableColumns(vaultIdentities)).map((c) => c.name).sort();
    expect(cols).toEqual(['account_id', 'created_at', 'encryption_pubkey', 'signing_pubkey']);
  });
  it('vault_objects stores ciphertext metadata only (no data column)', () => {
    const cols = Object.values(getTableColumns(vaultObjects)).map((c) => c.name);
    expect(cols).not.toContain('data');
    expect(cols).not.toContain('plaintext');
    expect(cols).toContain('content_hash');
  });
});

describe('vault_data_owners is PII-free', () => {
  it('has no PII-shaped columns', () => {
    const cols = Object.values(getTableColumns(vaultDataOwners)).map((c) => c.name);
    expect(cols.filter((c) => PII.test(c))).toEqual([]);
  });
  it('holds only vault_data_id, account_id, role, created_at', () => {
    const cols = Object.values(getTableColumns(vaultDataOwners)).map((c) => c.name).sort();
    expect(cols).toEqual(['account_id', 'created_at', 'role', 'vault_data_id']);
  });
});

describe('vault_key_wraps is PII-free', () => {
  it('has no PII-shaped columns', () => {
    const cols = Object.values(getTableColumns(vaultKeyWraps)).map((c) => c.name);
    expect(cols.filter((c) => PII.test(c))).toEqual([]);
  });
  it('holds only vault_data_id, account_id, wrapped_mk, alg, created_at', () => {
    const cols = Object.values(getTableColumns(vaultKeyWraps)).map((c) => c.name).sort();
    expect(cols).toEqual(['account_id', 'alg', 'created_at', 'vault_data_id', 'wrapped_mk']);
  });
  it('stores only ciphertext (no plaintext key)', () => {
    const cols = Object.values(getTableColumns(vaultKeyWraps)).map((c) => c.name);
    expect(cols).not.toContain('master_key');
    expect(cols).not.toContain('mk');
    expect(cols).not.toContain('plaintext');
  });
});

describe('vault_objects has vault_data_id column', () => {
  it('vault_objects includes vault_data_id', () => {
    const cols = Object.values(getTableColumns(vaultObjects)).map((c) => c.name);
    expect(cols).toContain('vault_data_id');
  });
});
