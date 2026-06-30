import { describe, expect, it } from 'vitest';
import {
  collectorKeyFingerprint,
  exportPrivateKeyBackup,
  generateCollectorKeypair,
  importPrivateKeyBackup,
  openSubmission,
  openAsReader,
  sealSubmission,
  sealToReaders,
  SEALED_COLLECTION_VERSION,
  type SealedSubmission,
} from './sealed-collection-client';

const COLLECTION = 'col_abc123';

async function setup() {
  const collector = await generateCollectorKeypair();
  return collector;
}

describe('sealed collection ECIES', () => {
  it('round-trips a submission only the collector can read', async () => {
    const collector = await setup();
    const blob = await sealSubmission({
      collectorPublicKeyB64: collector.publicKeyB64,
      collectionId: COLLECTION,
      plaintext: JSON.stringify({ name: 'Sarah', attending: true, dietary: 'vegetarian' }),
    });
    const out = await openSubmission({ privateKeyJwk: collector.privateKeyJwk, collectionId: COLLECTION, blob });
    expect(JSON.parse(out)).toEqual({ name: 'Sarah', attending: true, dietary: 'vegetarian' });
  });

  it('embeds a versioned ephemeral-pubkey wire format (no plaintext)', async () => {
    const collector = await setup();
    const blob = await sealSubmission({
      collectorPublicKeyB64: collector.publicKeyB64,
      collectionId: COLLECTION,
      plaintext: 'secret marker text',
    });
    const wire = JSON.parse(blob) as SealedSubmission;
    expect(wire.v).toBe(SEALED_COLLECTION_VERSION);
    expect(wire.epk).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(blob).not.toContain('secret marker text');
  });

  it('fails to decrypt with a different collector key', async () => {
    const collector = await setup();
    const attacker = await setup();
    const blob = await sealSubmission({
      collectorPublicKeyB64: collector.publicKeyB64,
      collectionId: COLLECTION,
      plaintext: 'private',
    });
    await expect(
      openSubmission({ privateKeyJwk: attacker.privateKeyJwk, collectionId: COLLECTION, blob }),
    ).rejects.toThrow();
  });

  it('fails on tampered ciphertext (GCM auth)', async () => {
    const collector = await setup();
    const blob = await sealSubmission({
      collectorPublicKeyB64: collector.publicKeyB64,
      collectionId: COLLECTION,
      plaintext: 'private',
    });
    const wire = JSON.parse(blob) as SealedSubmission;
    const first = wire.ct[0];
    wire.ct = (first === 'A' ? 'B' : 'A') + wire.ct.slice(1);
    await expect(
      openSubmission({ privateKeyJwk: collector.privateKeyJwk, collectionId: COLLECTION, blob: JSON.stringify(wire) }),
    ).rejects.toThrow();
  });

  it('fails when opened under a different collection id (AAD binding)', async () => {
    const collector = await setup();
    const blob = await sealSubmission({
      collectorPublicKeyB64: collector.publicKeyB64,
      collectionId: COLLECTION,
      plaintext: 'private',
    });
    await expect(
      openSubmission({ privateKeyJwk: collector.privateKeyJwk, collectionId: 'col_OTHER', blob }),
    ).rejects.toThrow();
  });

  it('uses a fresh ephemeral key per submission', async () => {
    const collector = await setup();
    const a = JSON.parse(await sealSubmission({ collectorPublicKeyB64: collector.publicKeyB64, collectionId: COLLECTION, plaintext: 'x' })) as SealedSubmission;
    const b = JSON.parse(await sealSubmission({ collectorPublicKeyB64: collector.publicKeyB64, collectionId: COLLECTION, plaintext: 'x' })) as SealedSubmission;
    expect(a.epk).not.toBe(b.epk);
    expect(a.iv).not.toBe(b.iv);
    expect(a.ct).not.toBe(b.ct);
  });

  it('rejects a submission whose ephemeral key was swapped in transit (M2 transcript binding)', async () => {
    const collector = await setup();
    const real = JSON.parse(
      await sealSubmission({ collectorPublicKeyB64: collector.publicKeyB64, collectionId: COLLECTION, plaintext: 'private' }),
    ) as SealedSubmission;
    const other = JSON.parse(
      await sealSubmission({ collectorPublicKeyB64: collector.publicKeyB64, collectionId: COLLECTION, plaintext: 'private' }),
    ) as SealedSubmission;
    // attacker swaps the epk (and/or iv) — AAD + HKDF info bind them, so it must fail
    const tampered = JSON.stringify({ ...real, epk: other.epk });
    await expect(
      openSubmission({ privateKeyJwk: collector.privateKeyJwk, collectionId: COLLECTION, blob: tampered }),
    ).rejects.toThrow();
  });

  it('produces a stable, shareable key fingerprint for out-of-band verification', async () => {
    const collector = await setup();
    const f1 = await collectorKeyFingerprint(collector.publicKeyB64);
    const f2 = await collectorKeyFingerprint(collector.publicKeyB64);
    expect(f1).toBe(f2);
    expect(f1).toMatch(/^[0-9a-f]{4}(-[0-9a-f]{4}){9}$/);
    const other = await collectorKeyFingerprint((await setup()).publicKeyB64);
    expect(other).not.toBe(f1);
  });

  it('backs up and restores the private key under a passphrase (key-loss guard)', async () => {
    const collector = await setup();
    const backup = await exportPrivateKeyBackup(collector.privateKeyJwk, 'correct horse battery staple');
    const restored = await importPrivateKeyBackup(backup, 'correct horse battery staple');
    // restored key decrypts a submission sealed to the original public key
    const blob = await sealSubmission({ collectorPublicKeyB64: collector.publicKeyB64, collectionId: COLLECTION, plaintext: 'recovered' });
    expect(await openSubmission({ privateKeyJwk: restored, collectionId: COLLECTION, blob })).toBe('recovered');
    await expect(importPrivateKeyBackup(backup, 'wrong passphrase')).rejects.toThrow();
  });
});

describe('envelope multi-reader (W3)', () => {
  it('lets BOTH the couple and the planner read; a non-reader cannot', async () => {
    const couple = await setup();
    const planner = await setup();
    const stranger = await setup();
    const blob = await sealToReaders({
      readers: [
        { id: 'couple', publicKeyB64: couple.publicKeyB64 },
        { id: 'planner', publicKeyB64: planner.publicKeyB64 },
      ],
      collectionId: COLLECTION,
      plaintext: JSON.stringify({ name: 'Sarah', dietary: 'vegetarian' }),
    });
    expect(JSON.parse(await openAsReader({ readerId: 'couple', privateKeyJwk: couple.privateKeyJwk, collectionId: COLLECTION, blob }))).toEqual({ name: 'Sarah', dietary: 'vegetarian' });
    expect(JSON.parse(await openAsReader({ readerId: 'planner', privateKeyJwk: planner.privateKeyJwk, collectionId: COLLECTION, blob }))).toEqual({ name: 'Sarah', dietary: 'vegetarian' });
    await expect(openAsReader({ readerId: 'planner', privateKeyJwk: stranger.privateKeyJwk, collectionId: COLLECTION, blob })).rejects.toThrow();
    await expect(openAsReader({ readerId: 'gatecrasher', privateKeyJwk: stranger.privateKeyJwk, collectionId: COLLECTION, blob })).rejects.toThrow();
  });

  it('rejects recipient-substitution (a reader relabelling another slot as theirs) — M7', async () => {
    const couple = await setup();
    const planner = await setup();
    const blob = await sealToReaders({
      readers: [
        { id: 'couple', publicKeyB64: couple.publicKeyB64 },
        { id: 'planner', publicKeyB64: planner.publicKeyB64 },
      ],
      collectionId: COLLECTION,
      plaintext: 'secret',
    });
    const env = JSON.parse(blob) as { recipients: Array<{ id: string; epk: string; wrapIv: string; wrappedKey: string }> };
    const coupleSlot = env.recipients.find((r) => r.id === 'couple')!;
    const forged = { ...env, recipients: [{ ...coupleSlot, id: 'planner' }] };
    await expect(openAsReader({ readerId: 'planner', privateKeyJwk: planner.privateKeyJwk, collectionId: COLLECTION, blob: JSON.stringify(forged) })).rejects.toThrow();
  });

  it('works for a single reader (N=1)', async () => {
    const couple = await setup();
    const blob = await sealToReaders({ readers: [{ id: 'couple', publicKeyB64: couple.publicKeyB64 }], collectionId: COLLECTION, plaintext: 'solo' });
    expect(await openAsReader({ readerId: 'couple', privateKeyJwk: couple.privateKeyJwk, collectionId: COLLECTION, blob })).toBe('solo');
  });

  it('fails on tampered payload ciphertext and leaks no plaintext', async () => {
    const couple = await setup();
    const blob = await sealToReaders({ readers: [{ id: 'couple', publicKeyB64: couple.publicKeyB64 }], collectionId: COLLECTION, plaintext: 'PLAINTEXT_MARKER' });
    expect(blob).not.toContain('PLAINTEXT_MARKER');
    const env = JSON.parse(blob) as { ct: string };
    const first = env.ct[0];
    const tampered = JSON.stringify({ ...env, ct: (first === 'A' ? 'B' : 'A') + env.ct.slice(1) });
    await expect(openAsReader({ readerId: 'couple', privateKeyJwk: couple.privateKeyJwk, collectionId: COLLECTION, blob: tampered })).rejects.toThrow();
  });
});
