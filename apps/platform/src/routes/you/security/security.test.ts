import { describe, expect, it } from 'vitest';
import {
  linkPhraseToUser,
  generateAndLinkBackupPhrase,
  type SecurityDb,
} from './security-helpers';

/** Minimal D1 fake for the security helpers. */
class FakeDb implements SecurityDb {
  users = new Map<
    string,
    {
      vault_account_id: string | null;
      recovery_account_id: string | null;
      admin_device_version: number;
    }
  >();

  constructor(userId: string) {
    this.users.set(userId, {
      vault_account_id: null,
      recovery_account_id: null,
      admin_device_version: 1,
    });
  }

  prepare(sql: string) {
    const db = this;
    let args: unknown[] = [];
    const s = sql.replace(/\s+/g, ' ').trim();
    const stmt = {
      bind(...a: unknown[]) {
        args = a;
        return stmt;
      },
      async first<T>(): Promise<T | null> {
        if (s.includes('FROM users WHERE id')) {
          return (db.users.get(String(args[0])) as T) ?? null;
        }
        return null;
      },
      async run(): Promise<unknown> {
        if (s.startsWith('UPDATE users SET vault_account_id')) {
          // SQL: UPDATE users SET vault_account_id = ? WHERE id = ?
          // bind args: (accountId, userId)
          const userId = String(args[1]);
          const row = db.users.get(userId);
          if (row) row.vault_account_id = String(args[0]);
        } else if (s.startsWith('UPDATE users SET recovery_account_id')) {
          // SQL: UPDATE users SET recovery_account_id = ? WHERE id = ?
          // bind args: (accountId, userId)
          const userId = String(args[1]);
          const row = db.users.get(userId);
          if (row) row.recovery_account_id = String(args[0]);
        }
        return {};
      },
      async all<T>(): Promise<{ results: T[] }> {
        return { results: [] };
      },
    };
    return stmt;
  }
}

// Fake vault identity db (only needs the INSERT vault_identities call)
class FakeVaultDb {
  identities = new Map<string, { signing_pubkey: string; encryption_pubkey: string }>();

  prepare(sql: string) {
    const db = this;
    let args: unknown[] = [];
    const stmt = {
      bind(...a: unknown[]) {
        args = a;
        return stmt;
      },
      async first<T>(): Promise<T | null> {
        return null;
      },
      async run(): Promise<unknown> {
        const s = sql.replace(/\s+/g, ' ').trim();
        if (s.startsWith('INSERT INTO vault_identities')) {
          const [aid, sp, ep] = args as string[];
          if (!db.identities.has(aid!)) db.identities.set(aid!, { signing_pubkey: sp!, encryption_pubkey: ep! });
        }
        return {};
      },
      async all<T>(): Promise<{ results: T[] }> {
        return { results: [] };
      },
    };
    return stmt;
  }
}

describe('security-helpers', () => {
  it('linkPhraseToUser sets vault_account_id on the user row', async () => {
    const db = new FakeDb('uid-1');
    const vdb = new FakeVaultDb();
    await linkPhraseToUser(db as any, vdb as any, 'uid-1', 'account-abc', 'spub', 'epub');
    expect(db.users.get('uid-1')!.vault_account_id).toBe('account-abc');
    expect(vdb.identities.has('account-abc')).toBe(true);
  });

  it('linkPhraseToUser rejects if vault_account_id already set to different value', async () => {
    const db = new FakeDb('uid-1');
    db.users.get('uid-1')!.vault_account_id = 'old-account';
    const vdb = new FakeVaultDb();
    await expect(
      linkPhraseToUser(db as any, vdb as any, 'uid-1', 'new-account', 'sp', 'ep'),
    ).rejects.toThrow('already_linked');
  });

  it('linkPhraseToUser is idempotent when same accountId already set', async () => {
    const db = new FakeDb('uid-1');
    db.users.get('uid-1')!.vault_account_id = 'account-abc';
    const vdb = new FakeVaultDb();
    // Should not throw — same accountId is a no-op
    await expect(
      linkPhraseToUser(db as any, vdb as any, 'uid-1', 'account-abc', 'spub', 'epub'),
    ).resolves.toBeUndefined();
  });

  it('generateAndLinkBackupPhrase sets recovery_account_id', async () => {
    const db = new FakeDb('uid-2');
    const vdb = new FakeVaultDb();
    await generateAndLinkBackupPhrase(db as any, vdb as any, 'uid-2', 'backup-account', 'bsp', 'bep');
    expect(db.users.get('uid-2')!.recovery_account_id).toBe('backup-account');
  });

  it('generateAndLinkBackupPhrase rejects if recovery_account_id already set to different value', async () => {
    const db = new FakeDb('uid-2');
    db.users.get('uid-2')!.recovery_account_id = 'old-backup';
    const vdb = new FakeVaultDb();
    await expect(
      generateAndLinkBackupPhrase(db as any, vdb as any, 'uid-2', 'new-backup', 'bp', 'be'),
    ).rejects.toThrow('already_linked');
  });

  it('generateAndLinkBackupPhrase is idempotent when same backupAccountId already set', async () => {
    const db = new FakeDb('uid-2');
    db.users.get('uid-2')!.recovery_account_id = 'backup-account';
    const vdb = new FakeVaultDb();
    await expect(
      generateAndLinkBackupPhrase(db as any, vdb as any, 'uid-2', 'backup-account', 'bsp', 'bep'),
    ).resolves.toBeUndefined();
  });

  it('linkPhraseToUser also stores the pubkeys in vault_identities', async () => {
    const db = new FakeDb('uid-3');
    const vdb = new FakeVaultDb();
    await linkPhraseToUser(db as any, vdb as any, 'uid-3', 'acct-xyz', 'signing-pub', 'enc-pub');
    const identity = vdb.identities.get('acct-xyz');
    expect(identity?.signing_pubkey).toBe('signing-pub');
    expect(identity?.encryption_pubkey).toBe('enc-pub');
  });

  it('generateAndLinkBackupPhrase also stores the pubkeys in vault_identities', async () => {
    const db = new FakeDb('uid-4');
    const vdb = new FakeVaultDb();
    await generateAndLinkBackupPhrase(db as any, vdb as any, 'uid-4', 'backup-xyz', 'bsig-pub', 'benc-pub');
    const identity = vdb.identities.get('backup-xyz');
    expect(identity?.signing_pubkey).toBe('bsig-pub');
    expect(identity?.encryption_pubkey).toBe('benc-pub');
  });
});
