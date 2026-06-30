// src/lib/drops/collect-create.ts
import { generateCollectorKeypair } from '$lib/collections/sealed-collection-client';
import type { CollectField } from './collect-fields';

export type CollectMode = 'feedback' | 'board';

/** Re-export so the create UI gets keypair gen from the collect module. */
export { generateCollectorKeypair };

/** The shape the drops POST accepts under `collect`. Private key NEVER included. */
export interface CollectCreatePayload {
  mode: CollectMode;
  prompt?: string;
  publicKeyB64: string;
  /**
   * Optional structured-reply schema (cleaned via validateFields). When present,
   * the responder is shown one control per field; omitted for a plain reply box.
   */
  fields?: CollectField[];
  /**
   * Optional custom label for the reply CTA button on the drop viewer
   * (e.g. "RSVP →", "Send reply"). Falls back to a default when absent.
   */
  replyCta?: string | null;
}

/** URL-safe base64 of the private-key JWK for the secret read-link fragment. */
export function encodeKeyParam(jwk: JsonWebKey): string {
  const json = JSON.stringify(jwk);
  const b64 = btoa(unescape(encodeURIComponent(json)));
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function decodeKeyParam(value: string): JsonWebKey {
  const padded = value.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((value.length + 3) % 4);
  return JSON.parse(decodeURIComponent(escape(atob(padded)))) as JsonWebKey;
}

/**
 * The creator's SECRET read-link. Carries the read token (server auth to fetch
 * ciphertext) + private key (local decrypt) in the #fragment — neither is ever
 * sent to the server. This is the primary "save your key" artefact.
 */
export function buildReadLink(args: {
  origin: string;
  dropId: string;
  readToken: string;
  privateKeyJwk: JsonWebKey;
}): string {
  const frag = new URLSearchParams({ rt: args.readToken, k: encodeKeyParam(args.privateKeyJwk) });
  return `${args.origin}/you/drops/${args.dropId}#${frag.toString()}`;
}

/**
 * The board INVITE link. Unlike the feedback read-link, this is SHARED: anyone
 * with it can both read the wall and add a pin. It carries the collection read
 * token (server auth to fetch ciphertext) + the GROUP private key (local
 * decrypt) in the #fragment — neither is ever sent to the server. The drop row
 * holds only the group PUBLIC key, so a contributor can seal new pins without
 * this link, but reading the wall requires it.
 */
export function buildBoardLink(args: {
  origin: string;
  dropId: string;
  readToken: string;
  privateKeyJwk: JsonWebKey;
}): string {
  const frag = new URLSearchParams({ rt: args.readToken, k: encodeKeyParam(args.privateKeyJwk) });
  return `${args.origin}/b/${args.dropId}#${frag.toString()}`;
}
