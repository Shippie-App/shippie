/**
 * parse-response — read-side branch for a decrypted /f reply.
 *
 * A structured reply seals as `{v:1,values:{…}}`; a free-text reply seals as a
 * raw string. The `v === 1` sentinel is the whole guard: a free-text reply that
 * just HAPPENS to be JSON-shaped (e.g. someone pasted `{"foo":1}`) must NOT be
 * misread as structured — it lacks `v:1`, so it falls through to `text`.
 */
import { describe, expect, it } from 'vitest';
import { parseResponse } from './parse-response';

describe('parseResponse', () => {
  it('parses {v:1,values} as structured', () => {
    const r = parseResponse(JSON.stringify({ v: 1, values: { name: 'Ada' } }));
    expect(r).toEqual({ kind: 'structured', values: { name: 'Ada' } });
  });

  it('returns plain text as text', () => {
    expect(parseResponse('hello there')).toEqual({ kind: 'text', text: 'hello there' });
  });

  it('JSON WITHOUT v:1 is text (not misread as structured)', () => {
    const raw = JSON.stringify({ foo: 1, values: { a: 'b' } });
    expect(parseResponse(raw)).toEqual({ kind: 'text', text: raw });
  });

  it('v:1 WITHOUT values is text', () => {
    const raw = JSON.stringify({ v: 1 });
    expect(parseResponse(raw)).toEqual({ kind: 'text', text: raw });
  });

  it('v:1 with a non-object values is text', () => {
    const raw = JSON.stringify({ v: 1, values: 'nope' });
    expect(parseResponse(raw)).toEqual({ kind: 'text', text: raw });
  });

  it('a wrong-version envelope (v:2) is text', () => {
    const raw = JSON.stringify({ v: 2, values: { a: 'b' } });
    expect(parseResponse(raw)).toEqual({ kind: 'text', text: raw });
  });
});
