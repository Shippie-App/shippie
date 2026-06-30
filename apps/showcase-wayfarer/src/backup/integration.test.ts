import { describe, expect, it } from 'bun:test';
import { MemoryLocalDb } from '../db/runtime.ts';
import { ensureSchema, createTrip, addExpense, listTrips } from '../db/queries.ts';
import { Vault, memoryStorage } from '@shippie/vault';
import { WayfarerBackupStore } from './store.ts';

function toAb(b: Uint8Array): ArrayBuffer {
  const a = new ArrayBuffer(b.byteLength);
  new Uint8Array(a).set(b);
  return a;
}
function latin1(b: Uint8Array): string {
  let s = '';
  for (const x of b) s += String.fromCharCode(x);
  return s;
}

/** Fake server that captures every uploaded body (to prove they're ciphertext). */
function capturingFetch() {
  const objects = new Map<string, Uint8Array>();
  // namespace-keyed objects: key = `${vaultDataId}/${appSlug}`
  const nsObjects = new Map<string, Uint8Array>();
  const uploaded: Uint8Array[] = [];
  const tokens = new Map<string, string>(); // token → accountId
  // wraps: `${vaultDataId}:${accountId}` → { wrappedMk, alg }
  const wraps = new Map<string, { wrappedMk: string; alg: string }>();
  const namespaces = new Map<string, string>(); // accountId → vaultDataId
  let pendingAccount = '';
  let seq = 0;
  const j = (o: unknown) => new Response(JSON.stringify(o), { headers: { 'content-type': 'application/json' } });
  const fetchImpl = (async (url: string, init?: RequestInit) => {
    const path = new URL(url, 'http://x').pathname;
    const method = init?.method ?? 'GET';
    const h = (init?.headers ?? {}) as Record<string, string>;

    if (path.endsWith('/identity') && method === 'POST') {
      const body = JSON.parse(init?.body as string) as { signingPubkey?: string };
      return j({ accountId: `acct-${body.signingPubkey?.slice(0, 6) ?? ++seq}` });
    }
    if (path.endsWith('/challenge')) {
      const body = JSON.parse(init?.body as string) as { accountId?: string };
      pendingAccount = body.accountId ?? `acct-${seq}`;
      return j({ nonce: `n${++seq}` });
    }
    if (path.endsWith('/auth')) {
      const body = JSON.parse(init?.body as string) as { accountId?: string };
      const accountId = body.accountId ?? pendingAccount;
      const t = `t${++seq}`;
      tokens.set(t, accountId);
      return j({ token: t });
    }

    const tok = h.Authorization?.replace('Bearer ', '') ?? '';
    const caller = tokens.get(tok);
    if (!caller) return new Response(null, { status: 401 });

    // Namespace mint
    if (path.endsWith('/namespace') && method === 'POST') {
      const existing = namespaces.get(caller);
      if (existing) return j({ vaultDataId: existing });
      const vaultDataId = `ns-${caller}-${++seq}`;
      namespaces.set(caller, vaultDataId);
      return j({ vaultDataId });
    }

    // Key wrap GET
    if (path.endsWith('/namespace/wrap') && method === 'GET') {
      const vaultDataId = h['x-vault-data-id'] ?? '';
      const wrap = wraps.get(`${vaultDataId}:${caller}`);
      if (!wrap) return new Response(null, { status: 204 });
      return j(wrap);
    }

    // Key wrap PUT
    if (path.endsWith('/namespace/wrap') && method === 'PUT') {
      const body = JSON.parse(init?.body as string) as { vaultDataId: string; wrappedMk: string; alg: string };
      wraps.set(`${body.vaultDataId}:${caller}`, { wrappedMk: body.wrappedMk, alg: body.alg });
      return j({ ok: true });
    }

    // Namespace-keyed object paths
    const nsObjMatch = path.match(/\/namespace\/([^/]+)\/object\/([^/]+)$/);
    if (nsObjMatch) {
      const [, vaultDataId, appSlug] = nsObjMatch;
      const key = `${vaultDataId}/${appSlug}`;
      if (method === 'PUT') {
        const bytes = new Uint8Array(init!.body as ArrayBuffer);
        uploaded.push(bytes);
        nsObjects.set(key, bytes);
        return j({ contentHash: `h${++seq}` });
      }
      if (method === 'GET') {
        const o = nsObjects.get(key);
        return o ? new Response(toAb(o)) : new Response(null, { status: 204 });
      }
    }

    // Legacy v2 object paths
    if (path.includes('/object/') && !path.includes('/namespace/')) {
      const slug = path.split('/object/')[1]!;
      if (method === 'PUT') {
        const bytes = new Uint8Array(init!.body as ArrayBuffer);
        uploaded.push(bytes);
        objects.set(slug, bytes);
        return j({ contentHash: `h${++seq}` });
      }
      if (method === 'GET') { const o = objects.get(slug); return o ? new Response(toAb(o)) : new Response(null, { status: 204 }); }
    }
    if (path.endsWith('/objects')) return j({ objects: [...objects.keys()].map((app_slug) => ({ app_slug, size: 0, content_hash: 'h', updated_at: 'now' })) });
    return new Response(null, { status: 404 });
  }) as unknown as typeof fetch;
  return { fetchImpl, uploaded };
}

describe('vault ↔ wayfarer integration', () => {
  it('survives a storage wipe and uploads only ciphertext (anonymisation)', async () => {
    const db = new MemoryLocalDb();
    await ensureSchema(db);
    const trip = await createTrip(db, {
      name: 'SecretTokyoPlan', date_from: '2026-09-01', date_to: '2026-09-07',
      share_code: null, traveller_count: 1, home_currency: 'GBP',
    });
    await addExpense(db, {
      trip_id: trip.id, day_id: null, amount_local: 50, currency: 'JPY', amount_home: 0.26,
      exchange_rate: 0.0052, rate_timestamp: null, description: 'ramen', category: 'Food',
      paid_by: null, split: 0, split_among: null,
    });

    const srv = capturingFetch();
    const { vault, mnemonic } = await Vault.create({ fetchImpl: srv.fetchImpl, storage: memoryStorage() });
    await vault.backup('wayfarer', new WayfarerBackupStore(db));

    // ANONYMISATION: the uploaded bytes are ciphertext — no plaintext trip name.
    expect(srv.uploaded.length).toBeGreaterThan(0);
    for (const body of srv.uploaded) {
      expect(latin1(body)).not.toContain('SecretTokyoPlan');
      expect(latin1(body)).not.toContain('ramen');
    }

    // RESTORE on a wiped device.
    const wiped = new MemoryLocalDb();
    await ensureSchema(wiped);
    const vault2 = await Vault.restore(mnemonic, { fetchImpl: srv.fetchImpl, storage: memoryStorage() });
    expect(await vault2.restoreApp('wayfarer', new WayfarerBackupStore(wiped))).toBe(true);

    const trips = await listTrips(wiped);
    expect(trips).toHaveLength(1);
    expect(trips[0]!.name).toBe('SecretTokyoPlan');
  });
});
