/**
 * Sealed Collection — client-side ECIES (many-write / one-read).
 *
 * The third Shippie privacy primitive: anyone can submit data encrypted to the
 * collector's public key; ONLY the collector (holder of the matching private
 * key) can read it; the platform stores ciphertext it cannot decrypt. Unlike
 * `packages/proximity` (an INTERACTIVE both-online handshake), this is a
 * NON-interactive one-shot scheme — the collector is offline when guests submit.
 *
 * Scheme (ECIES over WebCrypto P-256, transcript-bound):
 *   collector setup:  ECDH P-256 keypair; public key embedded in the artefact,
 *                     private key held in the collector's browser (IndexedDB) and/or
 *                     the read-link URL fragment — never on any Shippie server.
 *   guest submit:     fresh ephemeral ECDH keypair -> ECDH(ephemeralPriv,
 *                     collectorPub) -> HKDF-SHA256 (info binds collection id +
 *                     the ephemeral pubkey) -> AES-256-GCM, AAD binds version +
 *                     collection id + epk + iv. Wire { v, epk, iv, ct }.
 *                     Plaintext never leaves the device; ephemeral priv discarded.
 *   collector read:   ECDH(collectorPriv, epk) -> same HKDF -> AES-GCM decrypt.
 *                     Wrong key / tampered ct / swapped epk|iv / wrong collection
 *                     all throw.
 *
 * Transcript binding (review M1/M2): the ephemeral public key and IV are mixed
 * into the HKDF `info` and the GCM AAD, so the derived key + tag are bound to the
 * full key-exchange transcript — standard ECIES, not bare ephemeral-static ECDH.
 *
 * Replay: the wire blob can be resubmitted; the server layer MUST dedup on `epk`
 * (unique per submission, since the ephemeral key is fresh) to drop replays.
 *
 * Key-substitution: the collector public key is served inside the artefact, so a
 * compromised host could swap it. Mitigations: `collectorKeyFingerprint`
 * (out-of-band — print on the card / wedding site) and `verifyCollectorKeySignature`
 * (a platform-signed, collection-bound endorsement; active once a platform
 * signing key is provisioned). Until then the fingerprint is the live mitigation.
 *
 * Key loss: `exportPrivateKeyBackup`/`importPrivateKeyBackup` give the collector a
 * passphrase-wrapped backup. Lose the key with no backup => submissions are
 * permanently unrecoverable ciphertext (the platform cannot help — that's the
 * guarantee).
 */

export const SEALED_COLLECTION_VERSION = 1;

export interface SealedSubmission {
  /** Wire-format version. */
  v: number;
  /** Guest's ephemeral ECDH public key, raw P-256 point, base64url. */
  epk: string;
  /** 12-byte AES-GCM IV, base64url. */
  iv: string;
  /** AES-256-GCM ciphertext, base64url. */
  ct: string;
}

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();
const ECDH = { name: 'ECDH', namedCurve: 'P-256' } as const;

/** AAD binds the AEAD to the full wire transcript (version + collection + epk + iv). */
function aadFor(collectionId: string, epk: string, iv: string): Uint8Array {
  return textEncoder.encode(`shippie-sealed-collection:v${SEALED_COLLECTION_VERSION}:${collectionId}:epk=${epk}:iv=${iv}`);
}

/** Generate a collector keypair. Public is shared (raw b64url); private is sealed (JWK). */
export async function generateCollectorKeypair(): Promise<{ publicKeyB64: string; privateKeyJwk: JsonWebKey }> {
  const pair = await crypto.subtle.generateKey(ECDH, true, ['deriveBits']);
  const rawPub = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  const jwkPriv = await crypto.subtle.exportKey('jwk', pair.privateKey);
  return { publicKeyB64: base64Url(rawPub), privateKeyJwk: jwkPriv };
}

/**
 * A stable, human-verifiable fingerprint of the collector public key (160 bits).
 * The collector shows this in their dashboard and prints it on the physical card /
 * wedding site so a guest CAN confirm they're encrypting to the real couple.
 */
export async function collectorKeyFingerprint(publicKeyB64: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', arrayBufferFromBytes(base64UrlDecode(publicKeyB64))));
  const hex = [...digest.slice(0, 20)].map((b) => b.toString(16).padStart(2, '0')).join('');
  return (hex.match(/.{4}/g) ?? []).join('-');
}

/** Derive the AES-GCM key from ECDH shared bits via HKDF; `info` binds collection id + epk (M1/S2). */
async function deriveAesKey(sharedBits: ArrayBuffer, collectionId: string, epk: string): Promise<CryptoKey> {
  const hkdf = await crypto.subtle.importKey('raw', sharedBits, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: arrayBufferFromBytes(new Uint8Array(0)),
      info: arrayBufferFromBytes(
        textEncoder.encode(`shippie-sealed-collection-aes:v${SEALED_COLLECTION_VERSION}:${collectionId}:epk=${epk}`),
      ),
    },
    hkdf,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

/** Guest: encrypt a submission to the collector's public key. Returns the wire blob (JSON string). */
export async function sealSubmission(args: {
  collectorPublicKeyB64: string;
  collectionId: string;
  plaintext: string;
}): Promise<string> {
  const collectorPub = await crypto.subtle.importKey('raw', arrayBufferFromBytes(base64UrlDecode(args.collectorPublicKeyB64)), ECDH, false, []);
  const ephemeral = await crypto.subtle.generateKey(ECDH, true, ['deriveBits']);
  const epkStr = base64Url(new Uint8Array(await crypto.subtle.exportKey('raw', ephemeral.publicKey)));
  const sharedBits = await crypto.subtle.deriveBits({ name: 'ECDH', public: collectorPub }, ephemeral.privateKey, 256);
  const aesKey = await deriveAesKey(sharedBits, args.collectionId, epkStr);
  const iv = randomBytes(12);
  const ivStr = base64Url(iv);
  const ct = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: arrayBufferFromBytes(iv), additionalData: arrayBufferFromBytes(aadFor(args.collectionId, epkStr, ivStr)) },
      aesKey,
      arrayBufferFromBytes(textEncoder.encode(args.plaintext)),
    ),
  );
  const submission: SealedSubmission = { v: SEALED_COLLECTION_VERSION, epk: epkStr, iv: ivStr, ct: base64Url(ct) };
  return JSON.stringify(submission);
}

/** Collector: decrypt a submission blob with the private key. Throws on wrong key / tamper / swapped epk|iv / wrong collection. */
export async function openSubmission(args: {
  privateKeyJwk: JsonWebKey;
  collectionId: string;
  blob: string;
}): Promise<string> {
  const submission = JSON.parse(args.blob) as SealedSubmission;
  if (submission.v !== SEALED_COLLECTION_VERSION) throw new Error('Unsupported sealed submission version.');
  if (typeof submission.epk !== 'string' || typeof submission.iv !== 'string' || typeof submission.ct !== 'string') {
    throw new Error('Malformed sealed submission.');
  }
  const collectorPriv = await crypto.subtle.importKey('jwk', args.privateKeyJwk, ECDH, false, ['deriveBits']);
  const ephemeralPub = await crypto.subtle.importKey('raw', arrayBufferFromBytes(base64UrlDecode(submission.epk)), ECDH, false, []);
  const sharedBits = await crypto.subtle.deriveBits({ name: 'ECDH', public: ephemeralPub }, collectorPriv, 256);
  const aesKey = await deriveAesKey(sharedBits, args.collectionId, submission.epk);
  const plaintext = await crypto.subtle.decrypt(
    {
      name: 'AES-GCM',
      iv: arrayBufferFromBytes(base64UrlDecode(submission.iv)),
      additionalData: arrayBufferFromBytes(aadFor(args.collectionId, submission.epk, submission.iv)),
    },
    aesKey,
    arrayBufferFromBytes(base64UrlDecode(submission.ct)),
  );
  return textDecoder.decode(plaintext);
}

// ── Envelope multi-reader (W3) — many named readers, one platform-blind blob ──
//
// A submission is encrypted ONCE under a random Content Encryption Key (CEK);
// that CEK is then wrapped (via the same reviewed ECIES used above) to each
// authorized reader's public key. Single-reader (couple) = 1 recipient; couple +
// planner = 2; family memorial = N — one code path. The platform stores
// ciphertext + wrapped keys and can read nothing. Readers are fixed at seal time
// (embedded in the artefact); adding a reader to EXISTING submissions needs an
// existing reader to re-wrap (documented limitation — fine for events).

export const SEALED_COLLECTION_ENVELOPE_VERSION = 2;

export interface EnvelopeRecipient {
  /** Stable reader id (e.g. 'couple', 'planner', 'family'). */
  id: string;
  /** Ephemeral ECDH pubkey used to wrap the CEK to this reader. */
  epk: string;
  /** IV for the CEK wrap. */
  wrapIv: string;
  /** The CEK, AES-GCM-encrypted to this reader. */
  wrappedKey: string;
}

export interface EnvelopeSubmission {
  v: 2;
  /** Payload IV. */
  iv: string;
  /** Payload ciphertext (encrypted once under the CEK). */
  ct: string;
  recipients: EnvelopeRecipient[];
}

/** A commitment to the full recipient set, so a wrap can't be lifted into another slot. */
async function recipientsCommitment(readerIds: string[]): Promise<string> {
  const digest = new Uint8Array(
    await crypto.subtle.digest('SHA-256', arrayBufferFromBytes(textEncoder.encode(readerIds.join('|')))),
  );
  return base64Url(digest);
}

/**
 * AAD for a CEK wrap. (Review M7) binds collection + reader id + the reader's
 * index + a commitment to the full recipient array, so a valid reader cannot
 * copy another reader's {epk,wrappedKey,wrapIv} into their own slot.
 */
function wrapAad(collectionId: string, readerId: string, index: number, commitment: string): Uint8Array {
  return textEncoder.encode(
    `shippie-sealed-collection-wrap:v${SEALED_COLLECTION_ENVELOPE_VERSION}:${collectionId}:rid=${readerId}:i=${index}:set=${commitment}`,
  );
}

/** AAD for the payload itself (bound to collection + version). */
function payloadAad(collectionId: string): Uint8Array {
  return textEncoder.encode(`shippie-sealed-collection-payload:v${SEALED_COLLECTION_ENVELOPE_VERSION}:${collectionId}`);
}

/** Guest: encrypt a submission to N named readers. Returns the wire blob (JSON string). */
export async function sealToReaders(args: {
  readers: Array<{ id: string; publicKeyB64: string }>;
  collectionId: string;
  plaintext: string;
}): Promise<string> {
  if (args.readers.length === 0) throw new Error('At least one reader is required.');
  const ids = args.readers.map((r) => r.id);
  if (new Set(ids).size !== ids.length) throw new Error('Reader ids must be unique.');
  const commitment = await recipientsCommitment(ids);

  // 1) Random CEK encrypts the payload once.
  const cekBytes = randomBytes(32);
  const cek = await crypto.subtle.importKey('raw', arrayBufferFromBytes(cekBytes), { name: 'AES-GCM' }, false, ['encrypt']);
  const iv = randomBytes(12);
  const ct = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: arrayBufferFromBytes(iv), additionalData: arrayBufferFromBytes(payloadAad(args.collectionId)) },
      cek,
      arrayBufferFromBytes(textEncoder.encode(args.plaintext)),
    ),
  );

  // 2) Wrap the CEK to each reader via ephemeral ECDH -> HKDF -> AES-GCM.
  const recipients: EnvelopeRecipient[] = [];
  for (let i = 0; i < args.readers.length; i++) {
    const reader = args.readers[i]!;
    const readerPub = await crypto.subtle.importKey('raw', arrayBufferFromBytes(base64UrlDecode(reader.publicKeyB64)), ECDH, false, []);
    const ephemeral = await crypto.subtle.generateKey(ECDH, true, ['deriveBits']);
    const epkStr = base64Url(new Uint8Array(await crypto.subtle.exportKey('raw', ephemeral.publicKey)));
    const sharedBits = await crypto.subtle.deriveBits({ name: 'ECDH', public: readerPub }, ephemeral.privateKey, 256);
    const wrapKey = await deriveAesKey(sharedBits, args.collectionId, epkStr);
    const wrapIv = randomBytes(12);
    const wrapIvStr = base64Url(wrapIv);
    const wrapped = new Uint8Array(
      await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv: arrayBufferFromBytes(wrapIv), additionalData: arrayBufferFromBytes(wrapAad(args.collectionId, reader.id, i, commitment)) },
        wrapKey,
        arrayBufferFromBytes(cekBytes),
      ),
    );
    recipients.push({ id: reader.id, epk: epkStr, wrapIv: wrapIvStr, wrappedKey: base64Url(wrapped) });
  }

  const submission: EnvelopeSubmission = { v: 2, iv: base64Url(iv), ct: base64Url(ct), recipients };
  return JSON.stringify(submission);
}

/** A named reader: decrypt an envelope submission with their private key. Throws if not a reader / tampered. */
export async function openAsReader(args: {
  readerId: string;
  privateKeyJwk: JsonWebKey;
  collectionId: string;
  blob: string;
}): Promise<string> {
  const submission = JSON.parse(args.blob) as EnvelopeSubmission;
  if (submission.v !== 2 || !Array.isArray(submission.recipients)) throw new Error('Unsupported envelope submission.');
  const index = submission.recipients.findIndex((r) => r.id === args.readerId);
  if (index < 0) throw new Error('Not a reader of this submission.');
  const recipient = submission.recipients[index]!;
  const commitment = await recipientsCommitment(submission.recipients.map((r) => r.id));

  // Unwrap the CEK from this reader's slot (AAD binds reader id + index + set).
  const readerPriv = await crypto.subtle.importKey('jwk', args.privateKeyJwk, ECDH, false, ['deriveBits']);
  const ephemeralPub = await crypto.subtle.importKey('raw', arrayBufferFromBytes(base64UrlDecode(recipient.epk)), ECDH, false, []);
  const sharedBits = await crypto.subtle.deriveBits({ name: 'ECDH', public: ephemeralPub }, readerPriv, 256);
  const wrapKey = await deriveAesKey(sharedBits, args.collectionId, recipient.epk);
  const cekBytes = new Uint8Array(
    await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: arrayBufferFromBytes(base64UrlDecode(recipient.wrapIv)), additionalData: arrayBufferFromBytes(wrapAad(args.collectionId, args.readerId, index, commitment)) },
      wrapKey,
      arrayBufferFromBytes(base64UrlDecode(recipient.wrappedKey)),
    ),
  );

  // Decrypt the payload with the recovered CEK.
  const cek = await crypto.subtle.importKey('raw', arrayBufferFromBytes(new Uint8Array(cekBytes)), { name: 'AES-GCM' }, false, ['decrypt']);
  const plaintext = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: arrayBufferFromBytes(base64UrlDecode(submission.iv)), additionalData: arrayBufferFromBytes(payloadAad(args.collectionId)) },
    cek,
    arrayBufferFromBytes(base64UrlDecode(submission.ct)),
  );
  return textDecoder.decode(plaintext);
}

/**
 * Verify a platform endorsement signature over the collector public key, bound to
 * the collection (S1: structured, collection-scoped message so a signature can't
 * be lifted to another collection). Active once a platform signing key exists.
 */
export async function verifyCollectorKeySignature(args: {
  publicKeyB64: string;
  collectionId: string;
  signatureB64: string;
  platformVerifyKeyRawB64: string;
}): Promise<boolean> {
  try {
    const verifyKey = await crypto.subtle.importKey(
      'raw',
      arrayBufferFromBytes(base64UrlDecode(args.platformVerifyKeyRawB64)),
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify'],
    );
    const message = textEncoder.encode(`shippie-key-endorsement:v1:${args.collectionId}:${args.publicKeyB64}`);
    return await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      verifyKey,
      arrayBufferFromBytes(base64UrlDecode(args.signatureB64)),
      arrayBufferFromBytes(message),
    );
  } catch {
    return false;
  }
}

// ── Collector key backup (passphrase-wrapped) — guards against catastrophic key loss ──

export interface PrivateKeyBackup {
  v: number;
  salt: string;
  iv: string;
  wrapped: string;
}

/** Wrap the collector private key under a passphrase (PBKDF2-SHA256 -> AES-256-GCM). */
export async function exportPrivateKeyBackup(privateKeyJwk: JsonWebKey, passphrase: string): Promise<PrivateKeyBackup> {
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const aesKey = await passphraseKey(passphrase, salt);
  const wrapped = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: arrayBufferFromBytes(iv) },
      aesKey,
      arrayBufferFromBytes(textEncoder.encode(JSON.stringify(privateKeyJwk))),
    ),
  );
  return { v: 1, salt: base64Url(salt), iv: base64Url(iv), wrapped: base64Url(wrapped) };
}

/** Restore a collector private key from a passphrase-wrapped backup. Throws on wrong passphrase. */
export async function importPrivateKeyBackup(backup: PrivateKeyBackup, passphrase: string): Promise<JsonWebKey> {
  const aesKey = await passphraseKey(passphrase, base64UrlDecode(backup.salt));
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: arrayBufferFromBytes(base64UrlDecode(backup.iv)) },
    aesKey,
    arrayBufferFromBytes(base64UrlDecode(backup.wrapped)),
  );
  return JSON.parse(textDecoder.decode(plain)) as JsonWebKey;
}

async function passphraseKey(passphrase: string, salt: Uint8Array): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', arrayBufferFromBytes(textEncoder.encode(passphrase)), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: arrayBufferFromBytes(salt), iterations: 210_000 },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

// ── base64url + byte helpers (self-contained; mirrors sealed-client.ts) ──
function randomBytes(length: number): Uint8Array {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return bytes;
}

function arrayBufferFromBytes(bytes: Uint8Array): ArrayBuffer {
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  return buffer;
}

function base64Url(bytes: Uint8Array): string {
  const binary: string[] = [];
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary.push(String.fromCharCode(...bytes.slice(i, i + 0x8000)));
  }
  return btoa(binary.join('')).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlDecode(value: string): Uint8Array {
  const padded = value.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((value.length + 3) % 4);
  const raw = atob(padded);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}
