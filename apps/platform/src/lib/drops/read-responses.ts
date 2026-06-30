/**
 * read-responses — client-side helpers for the /you collecting-drop read panel.
 *
 * The creator's PRIVATE key never leaves the browser. These helpers fetch the
 * opaque ciphertext blobs from the server (gated by owner session or read
 * token), decrypt them locally with `openSubmission`, and offer a client-only
 * download. Plaintext is NEVER sent back to the server.
 */
import { openSubmission } from '$lib/collections/sealed-collection-client';

export interface DecryptedResponse {
  id: string;
  createdAt: string;
  text: string;
}

const READ_TOKEN_HEADER = 'x-collection-read-token';

/**
 * Pull the read token + private key out of a URL hash fragment
 * (`#rt=…&k=…`) as written by `buildReadLink`. Returns nulls when absent.
 */
export function readKeyMaterialFromHash(hash: string): { rt: string | null; k: string | null } {
  const frag = hash.startsWith('#') ? hash.slice(1) : hash;
  const params = new URLSearchParams(frag);
  return { rt: params.get('rt'), k: params.get('k') };
}

/**
 * Fetch every submission for a collection (owner session or read-token), decrypt
 * each blob locally, and return the plaintext list. Throws on an HTTP failure
 * (so the caller can show a friendly message) and SKIPS individual blobs that
 * fail to decrypt (a wrong/rotated key) rather than aborting the whole read.
 */
export async function fetchAndDecryptResponses(args: {
  collectionId: string;
  privateKeyJwk: JsonWebKey;
  readToken?: string | null;
  fetchImpl?: typeof fetch;
}): Promise<DecryptedResponse[]> {
  const fetchImpl = args.fetchImpl ?? fetch;
  const headers: Record<string, string> = {};
  if (args.readToken) headers[READ_TOKEN_HEADER] = args.readToken;

  const res = await fetchImpl(`/api/collections/${encodeURIComponent(args.collectionId)}`, {
    headers,
  });
  if (!res.ok) {
    throw new Error(`Couldn't load responses (error ${res.status}).`);
  }
  const payload = (await res.json()) as { submissions?: Array<{ id: string; blob: string; createdAt: string }> };
  const submissions = payload.submissions ?? [];

  const out: DecryptedResponse[] = [];
  for (const sub of submissions) {
    try {
      const text = await openSubmission({
        privateKeyJwk: args.privateKeyJwk,
        collectionId: args.collectionId,
        blob: sub.blob,
      });
      out.push({ id: sub.id, createdAt: sub.createdAt, text });
    } catch {
      // Skip a blob this key can't open (rotated/wrong key) — keep the rest.
    }
  }
  return out;
}

/** Serialize the decrypted responses to a downloadable JSON string (client-only). */
export function serializeResponsesForDownload(
  dropId: string,
  responses: DecryptedResponse[],
): string {
  return JSON.stringify(
    {
      dropId,
      exportedAt: new Date().toISOString(),
      responseCount: responses.length,
      responses,
    },
    null,
    2,
  );
}
