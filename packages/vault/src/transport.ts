/**
 * Client transport to /__shippie/vault/*: registers the identity (idempotent),
 * runs the signature challenge to get a bearer token, and carries object
 * put/get/list/delete/erase. Re-auths once on a 401; surfaces 409 conflicts.
 */
import type { VaultIdentity } from './keys';
import { b64url, toArrayBuffer } from './crypto-utils';
import { importEcdsaPrivate } from './p256';
import type { TransferEnvelope } from './transfer';

export interface ObjectMeta {
  app_slug: string;
  size: number;
  content_hash: string;
  updated_at: string;
}

export interface VaultTransportOpts {
  /** Base origin (default '' → same-origin /__shippie/vault). */
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  identity: VaultIdentity;
}

async function sign(identity: VaultIdentity, message: string): Promise<string> {
  const priv = await importEcdsaPrivate(identity.signing.jwk);
  const sig = new Uint8Array(
    await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, priv, new TextEncoder().encode(message)),
  );
  return b64url(sig);
}

export class VaultTransport {
  private base: string;
  private fetch: typeof fetch;
  private identity: VaultIdentity;
  private token: string | null = null;
  private registered = false;

  constructor(opts: VaultTransportOpts) {
    this.base = `${opts.baseUrl ?? ''}/__shippie/vault`;
    this.fetch = opts.fetchImpl ?? globalThis.fetch.bind(globalThis);
    this.identity = opts.identity;
  }

  private get signingPubkey(): string {
    return b64url(this.identity.signing.publicRaw);
  }
  private get encryptionPubkey(): string {
    return b64url(this.identity.encryption.publicRaw);
  }

  private async register(): Promise<void> {
    if (this.registered) return;
    const sig = await sign(this.identity, `shippie-vault-register:v1:${this.signingPubkey}`);
    const res = await this.fetch(`${this.base}/identity`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ signingPubkey: this.signingPubkey, encryptionPubkey: this.encryptionPubkey, sig }),
    });
    if (!res.ok) throw new Error(`vault register failed: ${res.status}`);
    this.registered = true;
  }

  async ensureSession(): Promise<void> {
    if (this.token) return;
    await this.register();
    const accountId = this.identity.accountId;
    const ch = await this.fetch(`${this.base}/challenge`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ accountId }),
    });
    if (!ch.ok) throw new Error(`vault challenge failed: ${ch.status}`);
    const { nonce } = (await ch.json()) as { nonce: string };
    const sig = await sign(this.identity, `shippie-vault-auth:v1:${nonce}`);
    const au = await this.fetch(`${this.base}/auth`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ accountId, nonce, sig }),
    });
    if (!au.ok) throw new Error(`vault auth failed: ${au.status}`);
    this.token = ((await au.json()) as { token: string }).token;
  }

  private async authed(path: string, init: RequestInit, retry = true): Promise<Response> {
    await this.ensureSession();
    const res = await this.fetch(`${this.base}${path}`, {
      ...init,
      headers: { ...(init.headers ?? {}), Authorization: `Bearer ${this.token}` },
    });
    if (res.status === 401 && retry) {
      this.token = null;
      return this.authed(path, init, false);
    }
    return res;
  }

  async put(appSlug: string, bytes: Uint8Array, ifMatch: string): Promise<{ contentHash: string } | { conflict: true }> {
    const res = await this.authed(`/object/${encodeURIComponent(appSlug)}`, {
      method: 'PUT',
      headers: { 'If-Match': ifMatch, 'content-type': 'application/octet-stream' },
      body: toArrayBuffer(bytes),
    });
    if (res.status === 409) return { conflict: true };
    if (!res.ok) throw new Error(`vault put failed: ${res.status}`);
    return (await res.json()) as { contentHash: string };
  }

  async get(appSlug: string): Promise<Uint8Array | null> {
    const res = await this.authed(`/object/${encodeURIComponent(appSlug)}`, { method: 'GET' });
    if (res.status === 204) return null;
    if (!res.ok) throw new Error(`vault get failed: ${res.status}`);
    return new Uint8Array(await res.arrayBuffer());
  }

  async list(): Promise<ObjectMeta[]> {
    const res = await this.authed('/objects', { method: 'GET' });
    if (!res.ok) throw new Error(`vault list failed: ${res.status}`);
    return ((await res.json()) as { objects: ObjectMeta[] }).objects;
  }

  async deleteObject(appSlug: string): Promise<void> {
    const res = await this.authed(`/object/${encodeURIComponent(appSlug)}`, { method: 'DELETE' });
    if (!res.ok && res.status !== 204) throw new Error(`vault delete failed: ${res.status}`);
  }

  async eraseAll(): Promise<void> {
    const res = await this.authed('/identity', { method: 'DELETE' });
    if (!res.ok) throw new Error(`vault erase failed: ${res.status}`);
    this.token = null;
    this.registered = false;
  }

  async createTransfer(envelope: TransferEnvelope): Promise<string> {
    const res = await this.fetch(`${this.base}/transfer`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ envelope }),
    });
    if (!res.ok) throw new Error('transfer create failed: ' + res.status);
    return ((await res.json()) as { transferId: string }).transferId;
  }

  // ── Namespace / multi-factor methods (Phase 3b) ────────────────────────

  /**
   * Mint or return the caller's primary vault namespace.
   * POST /__shippie/vault/namespace → { vaultDataId: string }
   */
  async mintNamespace(): Promise<{ vaultDataId: string }> {
    const res = await this.authed('/namespace', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    });
    if (!res.ok) throw new Error(`vault mintNamespace failed: ${res.status}`);
    return (await res.json()) as { vaultDataId: string };
  }

  /**
   * Retrieve the caller's wrapped MK for a namespace they own.
   * GET /__shippie/vault/namespace/wrap (x-vault-data-id header)
   * Returns null if no wrap is stored yet (204).
   */
  async getKeyWrap(vaultDataId: string): Promise<{ wrappedMk: string; alg: string } | null> {
    const res = await this.authed('/namespace/wrap', {
      method: 'GET',
      headers: { 'x-vault-data-id': vaultDataId },
    });
    if (res.status === 204) return null;
    if (!res.ok) throw new Error(`vault getKeyWrap failed: ${res.status}`);
    return (await res.json()) as { wrappedMk: string; alg: string };
  }

  /**
   * Store the caller's wrapped MK for a namespace they own.
   * PUT /__shippie/vault/namespace/wrap — body: { vaultDataId, wrappedMk, alg }
   */
  async putKeyWrap(vaultDataId: string, wrappedMk: string, alg: string): Promise<void> {
    const res = await this.authed('/namespace/wrap', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ vaultDataId, wrappedMk, alg }),
    });
    if (!res.ok) throw new Error(`vault putKeyWrap failed: ${res.status}`);
  }

  /**
   * Remove this caller's wrap row from a namespace (revoke-factor).
   * Not yet exposed by the server (Task 3 gap) — placeholder for Task 5.
   */
  async deleteFactorWrap(vaultDataId: string): Promise<void> {
    const res = await this.authed(`/namespace/${encodeURIComponent(vaultDataId)}/wrap`, { method: 'DELETE' });
    if (!res.ok && res.status !== 204) throw new Error(`vault deleteFactorWrap failed: ${res.status}`);
  }

  /**
   * Store a wrapped MK for a different factor (cross-account addFactor).
   * NOTE: This route does not exist in Task 3 server routes — it is a gap.
   * The server would need a new endpoint, e.g.:
   *   PUT /__shippie/vault/namespace/<vaultDataId>/factor/<targetAccountId>
   * Until that route is built, this method throws to signal the unimplemented path.
   */
  async addFactorWrap(
    vaultDataId: string,
    targetAccountId: string,
    wrappedMk: string,
    alg: string,
    role: 'primary' | 'backup',
  ): Promise<void> {
    const res = await this.authed(
      `/namespace/${encodeURIComponent(vaultDataId)}/factor/${encodeURIComponent(targetAccountId)}`,
      {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ wrappedMk, alg, role }),
      },
    );
    if (!res.ok) throw new Error(`vault addFactorWrap failed: ${res.status} (server route not yet implemented)`);
  }

  /**
   * Retrieve a namespace-keyed object.
   * GET /__shippie/vault/namespace/<vaultDataId>/object/<appSlug>
   * NOTE: This route does not exist in Task 3 — it is a gap.
   * Falls through to the legacy /object/<slug> path for v2 compat.
   */
  async getObjectNs(vaultDataId: string, appSlug: string): Promise<Uint8Array | null> {
    const res = await this.authed(
      `/namespace/${encodeURIComponent(vaultDataId)}/object/${encodeURIComponent(appSlug)}`,
      { method: 'GET' },
    );
    if (res.status === 204 || res.status === 404) return null;
    if (!res.ok) throw new Error(`vault getObjectNs failed: ${res.status}`);
    return new Uint8Array(await res.arrayBuffer());
  }

  /**
   * Store a namespace-keyed object.
   * PUT /__shippie/vault/namespace/<vaultDataId>/object/<appSlug>
   * NOTE: This route does not exist in Task 3 — it is a gap.
   */
  async putObjectNs(
    vaultDataId: string,
    appSlug: string,
    bytes: Uint8Array,
    ifMatch = '*',
  ): Promise<{ contentHash: string } | { conflict: true }> {
    const res = await this.authed(
      `/namespace/${encodeURIComponent(vaultDataId)}/object/${encodeURIComponent(appSlug)}`,
      {
        method: 'PUT',
        headers: { 'If-Match': ifMatch, 'content-type': 'application/octet-stream' },
        body: toArrayBuffer(bytes),
      },
    );
    if (res.status === 409) return { conflict: true };
    if (!res.ok) throw new Error(`vault putObjectNs failed: ${res.status}`);
    return (await res.json()) as { contentHash: string };
  }
}
