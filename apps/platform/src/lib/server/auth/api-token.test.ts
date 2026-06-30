import { describe, expect, it } from 'vitest';
import type { RequestEvent } from '@sveltejs/kit';
import { issueApiToken, resolveApiToken, resolveOwner } from './api-token';
import { sha256Hex } from '$server/crypto/sha256';

interface ApiTokenRow {
  id: string;
  owner_user_id: string;
  token_hash: string;
  name: string | null;
  scopes: string;
  created_at: string | null;
  last_used_at: string | null;
  revoked_at: string | null;
}

/** Tiny in-memory D1 mock backing the api_tokens table only. */
function makeDb() {
  const rows: ApiTokenRow[] = [];

  function prepare(sqlText: string) {
    const sql = sqlText.replace(/\s+/g, ' ').trim();
    const stmt = {
      _binds: [] as unknown[],
      bind(...args: unknown[]) {
        const next = Object.create(stmt) as typeof stmt;
        next._binds = args;
        return next;
      },
      async first<T = unknown>(): Promise<T | null> {
        if (sql.startsWith('SELECT id, owner_user_id, scopes, revoked_at FROM api_tokens WHERE token_hash')) {
          const row = rows.find((r) => r.token_hash === this._binds[0]);
          return (row as unknown as T) ?? null;
        }
        return null;
      },
      async run() {
        if (sql.startsWith('INSERT INTO api_tokens')) {
          const [id, owner_user_id, token_hash, name, scopes, created_at] = this._binds as string[];
          rows.push({
            id,
            owner_user_id,
            token_hash,
            name: name ?? null,
            scopes,
            created_at,
            last_used_at: null,
            revoked_at: null,
          });
          return { success: true };
        }
        if (sql.startsWith('UPDATE api_tokens SET last_used_at')) {
          const [lastUsed, id] = this._binds as string[];
          const row = rows.find((r) => r.id === id);
          if (row) row.last_used_at = lastUsed;
          return { success: true };
        }
        return { success: true };
      },
      async all() {
        return { results: [] };
      },
    };
    return stmt;
  }

  return { db: { prepare } as unknown as Parameters<typeof issueApiToken>[0]['db'], rows };
}

function eventWith(opts: { user?: { id: string } | null; authorization?: string | null; db?: unknown }): RequestEvent {
  return {
    locals: { user: opts.user ?? null },
    platform: opts.db ? { env: { DB: opts.db } } : { env: {} },
    request: new Request('https://shippie.app/api/cards', {
      headers: opts.authorization ? { authorization: opts.authorization } : {},
    }),
  } as unknown as RequestEvent;
}

describe('api-token', () => {
  it('issue -> resolve round-trips, storing only the hash', async () => {
    const { db, rows } = makeDb();
    const { id, token } = await issueApiToken({ db, ownerUserId: 'user-1', name: 'My agent' });

    expect(token).toMatch(/^shpa_[0-9a-f]{64}$/);
    expect(id).toBeTruthy();
    // Plaintext token is never persisted; only its sha256 hash.
    expect(rows[0].token_hash).toBe(await sha256Hex(token));
    expect(rows.some((r) => Object.values(r).includes(token))).toBe(false);

    const resolved = await resolveApiToken({ db, token });
    expect(resolved).toEqual({ ownerUserId: 'user-1', scopes: 'cards:write', tokenId: id });
    // last_used_at bumped (best-effort).
    expect(rows[0].last_used_at).toBeTruthy();
  });

  it('rejects a revoked token', async () => {
    const { db, rows } = makeDb();
    const { token } = await issueApiToken({ db, ownerUserId: 'user-2' });
    rows[0].revoked_at = new Date().toISOString();

    expect(await resolveApiToken({ db, token })).toBeNull();
  });

  it('rejects an unknown token', async () => {
    const { db } = makeDb();
    expect(await resolveApiToken({ db, token: 'shpa_deadbeef' })).toBeNull();
  });

  it('normalizes array scopes and falls back to the default', async () => {
    const { db, rows } = makeDb();
    await issueApiToken({ db, ownerUserId: 'u', scopes: ['cards:write', 'cards:read'] });
    expect(rows[0].scopes).toBe('cards:write cards:read');

    await issueApiToken({ db, ownerUserId: 'u', scopes: '   ' });
    expect(rows[1].scopes).toBe('cards:write');
  });

  describe('resolveOwner', () => {
    it('prefers the session over a Bearer token', async () => {
      const { db } = makeDb();
      const event = eventWith({ user: { id: 'session-user' }, authorization: 'Bearer shpa_whatever', db });
      const owner = await resolveOwner(event);
      expect(owner).toEqual({ ownerUserId: 'session-user', via: 'session' });
    });

    it('falls back to a Bearer api_token when no session', async () => {
      const { db } = makeDb();
      const { token } = await issueApiToken({ db, ownerUserId: 'token-user' });
      const event = eventWith({ user: null, authorization: `Bearer ${token}`, db });
      const owner = await resolveOwner(event);
      expect(owner).toEqual({ ownerUserId: 'token-user', via: 'api_token', scopes: 'cards:write' });
    });

    it('returns null with neither credential', async () => {
      const { db } = makeDb();
      expect(await resolveOwner(eventWith({ user: null, db }))).toBeNull();
    });

    it('returns null with an invalid Bearer token', async () => {
      const { db } = makeDb();
      const event = eventWith({ user: null, authorization: 'Bearer shpa_nope', db });
      expect(await resolveOwner(event)).toBeNull();
    });

    it('returns null when the DB binding is missing', async () => {
      const event = eventWith({ user: null, authorization: 'Bearer shpa_x' });
      expect(await resolveOwner(event)).toBeNull();
    });
  });
});
