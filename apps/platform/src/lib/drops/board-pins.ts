/**
 * board-pins — client-side helpers for the /b/[id] shared board.
 *
 * A board seals every pin to a SINGLE shared group key (reader id `'board'`)
 * via the envelope multi-reader path. The group's PUBLIC key is on the drop row
 * (so any contributor can seal a new pin); the group's PRIVATE key + the
 * collection read token ride in the invite-link fragment. Anyone with the link
 * can both read the wall and add a pin. The server only ever holds ciphertext.
 */
import { sealToReaders, openAsReader } from '$lib/collections/sealed-collection-client';

/** The literal reader id every board pin is sealed to / opened as. */
export const BOARD_READER_ID = 'board';

const READ_TOKEN_HEADER = 'x-collection-read-token';

export interface BoardPin {
  id: string;
  createdAt: string;
  text: string;
}

/**
 * Pull the read token + group private key out of an invite-link hash fragment
 * (`#rt=…&k=…`) as written by `buildBoardLink`. Returns nulls when absent.
 */
export function readBoardKeyMaterialFromHash(hash: string): { rt: string | null; k: string | null } {
  const frag = hash.startsWith('#') ? hash.slice(1) : hash;
  const params = new URLSearchParams(frag);
  return { rt: params.get('rt'), k: params.get('k') };
}

/**
 * Fetch every pin for the board's collection (read token), decrypt each blob
 * locally with the group key as reader `'board'`, and return them NEWEST FIRST.
 * Throws on an HTTP failure (so the caller can show a friendly message) and
 * SKIPS individual blobs that fail to decrypt rather than aborting the read.
 */
export async function fetchAndDecryptPins(args: {
  collectionId: string;
  privateKeyJwk: JsonWebKey;
  readToken?: string | null;
  fetchImpl?: typeof fetch;
}): Promise<BoardPin[]> {
  const fetchImpl = args.fetchImpl ?? fetch;
  const headers: Record<string, string> = {};
  if (args.readToken) headers[READ_TOKEN_HEADER] = args.readToken;

  const res = await fetchImpl(`/api/collections/${encodeURIComponent(args.collectionId)}`, {
    headers,
  });
  if (!res.ok) {
    throw new Error(`Couldn't load the board (error ${res.status}).`);
  }
  const payload = (await res.json()) as {
    submissions?: Array<{ id: string; blob: string; createdAt: string }>;
  };
  const submissions = payload.submissions ?? [];

  const out: BoardPin[] = [];
  for (const sub of submissions) {
    try {
      const text = await openAsReader({
        readerId: BOARD_READER_ID,
        privateKeyJwk: args.privateKeyJwk,
        collectionId: args.collectionId,
        blob: sub.blob,
      });
      out.push({ id: sub.id, createdAt: sub.createdAt, text });
    } catch {
      // Skip a blob this key can't open (rotated/wrong key) — keep the rest.
    }
  }
  // Newest first.
  out.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  return out;
}

/**
 * Seal a new pin to the board's single group reader. Returns the opaque blob to
 * POST. The plaintext never leaves the browser un-sealed.
 */
export async function sealBoardPin(args: {
  groupPublicKeyB64: string;
  collectionId: string;
  text: string;
}): Promise<string> {
  return sealToReaders({
    readers: [{ id: BOARD_READER_ID, publicKeyB64: args.groupPublicKeyB64 }],
    collectionId: args.collectionId,
    plaintext: args.text,
  });
}

/** Serialize the decrypted pins to a downloadable JSON string (client-only). */
export function serializePinsForDownload(dropId: string, pins: BoardPin[]): string {
  return JSON.stringify(
    {
      dropId,
      exportedAt: new Date().toISOString(),
      pinCount: pins.length,
      pins,
    },
    null,
    2,
  );
}
