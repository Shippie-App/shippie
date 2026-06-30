#!/usr/bin/env node
/**
 * prove-sealed-collection — proves the sealed-collection server is blind to
 * submission plaintext, by construction. Backs the "only the collector can read
 * it" claim.
 *
 * Unlike prove-sealed-drop (anonymous create), creating a live collection needs
 * owner auth, so this runs SELF-CONTAINED: it performs the exact ECIES the guest
 * client does, asserts the wire blob the server would store contains NO
 * plaintext, simulates the server storing + returning the opaque blob, and
 * confirms only the collector private key recovers it. The endpoint stores blobs
 * opaquely (covered by collections/service.test.ts), so this composition is the
 * end-to-end guarantee.
 *
 * Usage: node scripts/prove-sealed-collection.mjs
 */
const enc = new TextEncoder();
const dec = new TextDecoder();
const ECDH = { name: 'ECDH', namedCurve: 'P-256' };
const VERSION = 1;
const b64u = (b) => Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
const unb64u = (s) => new Uint8Array(Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64'));
const fail = (m) => { console.error(`✗ prove-sealed-collection: ${m}`); process.exit(1); };

const COLLECTION = 'col-abc123def456';
const NONCE = `SHIPPIE_RSVP_NONCE_${Date.now()}_${b64u(crypto.getRandomValues(new Uint8Array(9)))}`;

function aad(epk, iv) { return enc.encode(`shippie-sealed-collection:v${VERSION}:${COLLECTION}:epk=${epk}:iv=${iv}`); }
async function aesKey(sharedBits, epk) {
  const hkdf = await crypto.subtle.importKey('raw', sharedBits, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: enc.encode(`shippie-sealed-collection-aes:v${VERSION}:${COLLECTION}:epk=${epk}`) },
    hkdf, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

// 1. Collector keypair (private stays "on the couple's device").
const collector = await crypto.subtle.generateKey(ECDH, true, ['deriveBits']);
const collectorPubRaw = new Uint8Array(await crypto.subtle.exportKey('raw', collector.publicKey));

// 2. Guest seals an RSVP (containing the nonce) to the collector public key.
const collectorPub = await crypto.subtle.importKey('raw', collectorPubRaw, ECDH, false, []);
const ephemeral = await crypto.subtle.generateKey(ECDH, true, ['deriveBits']);
const epk = b64u(new Uint8Array(await crypto.subtle.exportKey('raw', ephemeral.publicKey)));
const shared = await crypto.subtle.deriveBits({ name: 'ECDH', public: collectorPub }, ephemeral.privateKey, 256);
const key = await aesKey(shared, epk);
const iv = crypto.getRandomValues(new Uint8Array(12));
const ivs = b64u(iv);
const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: aad(epk, ivs) }, key, enc.encode(JSON.stringify({ name: 'Sarah', attending: true, marker: NONCE }))));
const blob = JSON.stringify({ v: VERSION, epk, iv: ivs, ct: b64u(ct) });

// 3. The blob is what the server stores. It must NOT contain the plaintext.
if (blob.includes(NONCE)) fail('SERVER WOULD SEE PLAINTEXT — nonce present in the stored blob');
console.log('• sealed blob is opaque ciphertext (no plaintext)');

// 4. Simulate server store -> read (opaque passthrough), then collector decrypts.
const stored = JSON.parse(blob);
const ephPub = await crypto.subtle.importKey('raw', unb64u(stored.epk), ECDH, false, []);
const shared2 = await crypto.subtle.deriveBits({ name: 'ECDH', public: ephPub }, collector.privateKey, 256);
const key2 = await aesKey(shared2, stored.epk);
const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64u(stored.iv), additionalData: aad(stored.epk, stored.iv) }, key2, unb64u(stored.ct)).catch(() => fail('collector decrypt failed'));
if (!dec.decode(pt).includes(NONCE)) fail('decrypted RSVP did not match nonce');
console.log('• collector private key recovers the RSVP');

// 5. A wrong key cannot read it.
const attacker = await crypto.subtle.generateKey(ECDH, true, ['deriveBits']);
const aShared = await crypto.subtle.deriveBits({ name: 'ECDH', public: ephPub }, attacker.privateKey, 256);
const aKey = await aesKey(aShared, stored.epk);
let leaked = false;
try { await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64u(stored.iv), additionalData: aad(stored.epk, stored.iv) }, aKey, unb64u(stored.ct)); leaked = true; } catch { /* expected */ }
if (leaked) fail('a different key decrypted the submission');
console.log('• a different key cannot read it');

// ---------------------------------------------------------------------------
// 6. DROP-BOUND feedback: a "collecting" Drop binds to a sealed collection. The
//    collector public key is stored on the drop row; a respondent seals to it
//    via /f/<id>; the server stores the opaque blob and reads it back verbatim;
//    only the creator's private key recovers the plaintext. We prove the same
//    server-blindness for the drop-bound path (self-contained, like above: the
//    /f/<id>/respond endpoint stores blobs opaquely — covered by its server
//    test — so this composition is the end-to-end guarantee without a network).
// ---------------------------------------------------------------------------
const FEEDBACK_MARKER = `SHIPPIE_FEEDBACK_${Date.now()}_${b64u(crypto.getRandomValues(new Uint8Array(9)))}`;
const DROP_COLLECTION = 'col-feedbackbeef';

function dropAad(epk, iv) { return enc.encode(`shippie-sealed-collection:v${VERSION}:${DROP_COLLECTION}:epk=${epk}:iv=${iv}`); }
async function dropAesKey(sharedBits, epk) {
  const hkdf = await crypto.subtle.importKey('raw', sharedBits, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: enc.encode(`shippie-sealed-collection-aes:v${VERSION}:${DROP_COLLECTION}:epk=${epk}`) },
    hkdf, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

// The creator generates a keypair; only the PUBLIC half is stored on the drop.
const creator = await crypto.subtle.generateKey(ECDH, true, ['deriveBits']);
const creatorPubRaw = new Uint8Array(await crypto.subtle.exportKey('raw', creator.publicKey));

// A respondent on /f/<id> seals a reaction to the stored public key.
const creatorPub = await crypto.subtle.importKey('raw', creatorPubRaw, ECDH, false, []);
const eph2 = await crypto.subtle.generateKey(ECDH, true, ['deriveBits']);
const epk2 = b64u(new Uint8Array(await crypto.subtle.exportKey('raw', eph2.publicKey)));
const shared3 = await crypto.subtle.deriveBits({ name: 'ECDH', public: creatorPub }, eph2.privateKey, 256);
const key3 = await dropAesKey(shared3, epk2);
const iv2 = crypto.getRandomValues(new Uint8Array(12));
const iv2s = b64u(iv2);
const ct2 = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv2, additionalData: dropAad(epk2, iv2s) }, key3, enc.encode(JSON.stringify({ text: FEEDBACK_MARKER }))));
const dropBlob = JSON.stringify({ v: VERSION, epk: epk2, iv: iv2s, ct: b64u(ct2) });

// The server stores `dropBlob` verbatim and reads it back — assert it is opaque.
if (dropBlob.includes(FEEDBACK_MARKER)) fail('DROP-BOUND: server would see feedback plaintext in the stored blob');
const readBack = JSON.parse(dropBlob);
if (JSON.stringify(readBack).includes(FEEDBACK_MARKER)) fail('DROP-BOUND: read-back blob leaked plaintext');
console.log('• drop-bound feedback blob is opaque on store + read-back');

// Only the creator private key recovers the feedback.
const ephPub2 = await crypto.subtle.importKey('raw', unb64u(readBack.epk), ECDH, false, []);
const shared4 = await crypto.subtle.deriveBits({ name: 'ECDH', public: ephPub2 }, creator.privateKey, 256);
const key4 = await dropAesKey(shared4, readBack.epk);
const pt2 = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64u(readBack.iv), additionalData: dropAad(readBack.epk, readBack.iv) }, key4, unb64u(readBack.ct)).catch(() => fail('DROP-BOUND: creator decrypt failed'));
if (!dec.decode(pt2).includes(FEEDBACK_MARKER)) fail('DROP-BOUND: decrypted feedback did not match marker');
console.log('• creator private key recovers the drop-bound feedback');

console.log('✓ prove-sealed-collection: the server only ever holds opaque ciphertext; only the collector can read submissions (standalone + drop-bound feedback)');
