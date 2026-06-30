import { describe, it, expect } from 'bun:test';
import { sealTransfer, openTransfer } from './transfer';

describe('sealTransfer / openTransfer', () => {
  it('round-trips the exact phrase', async () => {
    const phrase = 'abandon ability able about above absent absorb abstract absurd abuse access accident';
    const { envelope, keyB64 } = await sealTransfer(phrase);
    const recovered = await openTransfer(envelope, keyB64);
    expect(recovered).toBe(phrase);
  });

  it('rejects with a different key', async () => {
    const phrase = 'zoo zebra yellow xray wolf violet umbrella toast spider robot queen purple';
    const { envelope } = await sealTransfer(phrase);
    const { keyB64: wrongKey } = await sealTransfer('different phrase here to get key');
    await expect(openTransfer(envelope, wrongKey)).rejects.toThrow();
  });

  it('rejects tampered ciphertext', async () => {
    const phrase = 'legal winner thank year wave sausage worth useful legal winner thank yellow';
    const { envelope, keyB64 } = await sealTransfer(phrase);
    // tamper the ct by changing a character
    const tamperedEnvelope = { ...envelope, ct: envelope.ct.slice(0, -4) + 'XXXX' };
    await expect(openTransfer(tamperedEnvelope, keyB64)).rejects.toThrow();
  });
});
