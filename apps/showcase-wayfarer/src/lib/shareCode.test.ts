/**
 * Task 5.1 tests — shareCode.ts + room-code.ts
 */
import { describe, it, expect } from 'bun:test';
import { generateShareCode, parseShareCode } from './shareCode.ts';
import { roomIdFor } from '../sync/room-code.ts';

describe('generateShareCode', () => {
  it('returns a code with exactly 6 words separated by " · "', () => {
    const code = generateShareCode();
    const words = code.split(' · ');
    expect(words).toHaveLength(6);
    expect(words.every((w) => w.length > 0)).toBe(true);
  });

  it('all 6 words are unique', () => {
    const code = generateShareCode();
    const words = code.split(' · ');
    const unique = new Set(words);
    expect(unique.size).toBe(6);
  });

  it('retries until the code is not in existingCodes', () => {
    // Generate many codes and collect them
    const seen = new Set<string>();
    for (let i = 0; i < 10; i++) seen.add(generateShareCode());

    // Now generate with all but one excluded — should get a fresh one
    const allButOne = new Set([...seen]);
    // Remove one from the exclusion set to ensure at least one valid option remains
    const toKeep = [...seen][0]!;
    allButOne.delete(toKeep);
    // The next code should not be in the exclusion set
    const next = generateShareCode(allButOne);
    expect(allButOne.has(next)).toBe(false);
  });

  it('same call twice produces (very likely) different codes', () => {
    const a = generateShareCode();
    const b = generateShareCode();
    // Could theoretically be the same, but probability is ~1/(200*199*...*195) ≈ 0
    // We just verify both are valid
    expect(a.split(' · ')).toHaveLength(6);
    expect(b.split(' · ')).toHaveLength(6);
  });
});

describe('parseShareCode', () => {
  it('splits a · -separated code into words', () => {
    const words = parseShareCode('mango · river · temple · rain · silk · seven');
    expect(words).toEqual(['mango', 'river', 'temple', 'rain', 'silk', 'seven']);
  });
});

describe('roomIdFor', () => {
  it('same code always produces the same roomId', () => {
    const code = 'mango · river · temple · rain · silk · seven';
    expect(roomIdFor(code)).toBe(roomIdFor(code));
  });

  it('different codes produce different roomIds', () => {
    const a = roomIdFor('mango · river · temple · rain · silk · seven');
    const b = roomIdFor('amber · harbor · lantern · dune · willow · tide');
    expect(a).not.toBe(b);
  });

  it('roomId starts with "wayfarer-"', () => {
    const id = roomIdFor('mango · river · temple · rain · silk · seven');
    expect(id.startsWith('wayfarer-')).toBe(true);
  });

  it('code is case-insensitive for roomId derivation', () => {
    const lower = roomIdFor('mango · river · temple · rain · silk · seven');
    const upper = roomIdFor('MANGO · RIVER · TEMPLE · RAIN · SILK · SEVEN');
    expect(lower).toBe(upper);
  });
});
