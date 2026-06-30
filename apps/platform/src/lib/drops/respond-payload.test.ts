/**
 * respond-payload — builds the SEALED plaintext for a /f reply.
 *
 * Structured replies (creator defined fields) seal as versioned JSON
 * `{v:1,values:{[fieldId]:value}}` so the /you reader can re-pair each value
 * with its field label. Free-text replies seal as the raw string (unchanged
 * legacy path). Required-but-empty fields block the seal (the form shouldn't
 * have let it through, but the builder is the last guard).
 */
import { describe, expect, it } from 'vitest';
import { buildResponsePlaintext } from './respond-payload';
import type { CollectField } from './collect-fields';

const fields: CollectField[] = [
  { id: 'name', label: 'Your name', type: 'text' },
  { id: 'message', label: 'Message', type: 'longtext', required: true },
];

describe('buildResponsePlaintext', () => {
  it('free-text (no fields) returns the raw string', () => {
    expect(buildResponsePlaintext(null, 'just some words')).toBe('just some words');
    expect(buildResponsePlaintext(undefined, 'hi')).toBe('hi');
  });

  it('structured returns {v:1,values} JSON keyed by field id', () => {
    const out = buildResponsePlaintext(fields, { name: 'Ada', message: 'Lovely' });
    expect(JSON.parse(out)).toEqual({ v: 1, values: { name: 'Ada', message: 'Lovely' } });
  });

  it('omits empty optional values but keeps the structured envelope', () => {
    const out = buildResponsePlaintext(fields, { name: '', message: 'Only the message' });
    expect(JSON.parse(out)).toEqual({ v: 1, values: { message: 'Only the message' } });
  });

  it('throws when a required field is empty', () => {
    expect(() => buildResponsePlaintext(fields, { name: 'Ada', message: '   ' })).toThrow();
    expect(() => buildResponsePlaintext(fields, { name: 'Ada' })).toThrow();
  });

  it('trims values', () => {
    const out = buildResponsePlaintext(fields, { name: '  Ada  ', message: 'm' });
    expect(JSON.parse(out)).toEqual({ v: 1, values: { name: 'Ada', message: 'm' } });
  });
});
