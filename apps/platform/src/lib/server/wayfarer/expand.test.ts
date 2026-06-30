import { describe, it, expect } from 'vitest';
import { buildExpandPrompt, extractExpandText, type ExpandKind } from './expand.ts';

describe('buildExpandPrompt', () => {
  it('includes city and country in the prompt', () => {
    const prompt = buildExpandPrompt({ city: 'Tokyo', country: 'Japan', kind: 'gem', title: 'Golden Gai', context: 'Six alleys of bars' });
    expect(prompt).toContain('Tokyo');
    expect(prompt).toContain('Japan');
  });

  it('includes the item title and context', () => {
    const prompt = buildExpandPrompt({ city: 'Tokyo', country: 'Japan', kind: 'gem', title: 'Golden Gai', context: 'Six alleys of bars' });
    expect(prompt).toContain('Golden Gai');
    expect(prompt).toContain('Six alleys of bars');
  });

  it('uses kind label "off-the-beaten-track place" for gem', () => {
    const prompt = buildExpandPrompt({ city: 'Tokyo', country: 'Japan', kind: 'gem', title: 'Golden Gai', context: '' });
    expect(prompt).toContain('off-the-beaten-track place');
  });

  it('uses kind label "food or dish" for food', () => {
    const prompt = buildExpandPrompt({ city: 'Bangkok', country: 'Thailand', kind: 'food', title: 'Boat noodles', context: 'Tiny bowls' });
    expect(prompt).toContain('food or dish');
  });

  it('uses kind label "local travel tip" for tip', () => {
    const prompt = buildExpandPrompt({ city: 'Lisbon', country: 'Portugal', kind: 'tip', title: 'Carry small notes', context: 'Tip about notes' });
    expect(prompt).toContain('local travel tip');
  });

  it('instructs the model not to invent specific facts', () => {
    const prompt = buildExpandPrompt({ city: 'Tokyo', country: 'Japan', kind: 'gem', title: 'X', context: '' });
    expect(prompt).toContain('not certain of a specific fact');
    expect(prompt).toContain('general terms');
  });

  it('instructs 2–4 sentences output', () => {
    const prompt = buildExpandPrompt({ city: 'Tokyo', country: 'Japan', kind: 'gem', title: 'X', context: '' });
    expect(prompt).toContain('2–4 sentences');
  });

  it('requests plain text output, not JSON', () => {
    const prompt = buildExpandPrompt({ city: 'Tokyo', country: 'Japan', kind: 'gem', title: 'X', context: '' });
    expect(prompt).toContain('plain text');
    expect(prompt).toContain('No JSON');
  });
});

describe('extractExpandText', () => {
  it('returns the text as-is for clean output', () => {
    const result = extractExpandText('Take the orange-flag river express for ฿15 per stop.');
    expect(result).toBe('Take the orange-flag river express for ฿15 per stop.');
  });

  it('strips markdown code fences', () => {
    const result = extractExpandText('```\nSome text here.\n```');
    expect(result).toBe('Some text here.');
  });

  it('strips ```text fenced output', () => {
    const result = extractExpandText('```text\nSome expansion.\n```');
    expect(result).toBe('Some expansion.');
  });

  it('returns empty string for empty input', () => {
    expect(extractExpandText('')).toBe('');
  });

  it('returns empty string for null-like input', () => {
    expect(extractExpandText(undefined as unknown as string)).toBe('');
  });

  it('trims leading and trailing whitespace', () => {
    expect(extractExpandText('  Hello world.  ')).toBe('Hello world.');
  });

  it('replaces smart (curly) double quotes with straight quotes', () => {
    // Use fromCharCode to avoid source-level encoding confusion (U+201C, U+201D → U+0022)
    const input = String.fromCharCode(0x201C) + 'Hello' + String.fromCharCode(0x201D);
    const result = extractExpandText(input);
    const straightQuote = String.fromCharCode(0x22); // "
    expect(result).toBe(straightQuote + 'Hello' + straightQuote);
  });
});
