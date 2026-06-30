// apps/platform/src/lib/drops/app-bundle.test.ts
import { describe, it, expect } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
import { entriesFromPaste, entriesFromFiles, buildAppZip, AppBundleError } from './app-bundle';

const u8 = (s: string) => new TextEncoder().encode(s);
const f = (path: string, body = 'x') => ({ path, bytes: u8(body) });

describe('app-bundle packaging', () => {
  it('paste becomes a single index.html entry', () => {
    expect(strFromU8(entriesFromPaste('<h1>hi</h1>')['index.html'])).toBe('<h1>hi</h1>');
  });

  it('a single .html file (any name) is renamed to index.html', () => {
    const e = entriesFromFiles([f('calculator.html', '<b>calc</b>')]);
    expect(Object.keys(e)).toEqual(['index.html']);
    expect(strFromU8(e['index.html'])).toBe('<b>calc</b>');
  });

  it('hardens the single-html filename before accepting it', () => {
    expect(() => entriesFromFiles([f('../calc.html')]))
      .toThrowError(expect.objectContaining({ code: 'unsafe_path' }));
  });

  it('keeps nested paths and strips leading slashes for multi-file bundles', () => {
    const e = entriesFromFiles([f('/index.html'), f('assets/app.js')]);
    expect(Object.keys(e).sort()).toEqual(['assets/app.js', 'index.html']);
  });

  it('rejects a multi-file bundle with no root index.html', () => {
    expect(() => entriesFromFiles([f('main.js'), f('styles.css')]))
      .toThrowError(expect.objectContaining({ code: 'no_entry' }));
  });

  it('rejects path traversal, backslashes, and drive-absolute paths', () => {
    for (const bad of ['../evil.js', 'a\\b.js', 'C:\\x.js']) {
      expect(() => entriesFromFiles([f('index.html'), f(bad)]))
        .toThrowError(expect.objectContaining({ code: 'unsafe_path' }));
    }
  });

  it('rejects duplicate paths after normalization', () => {
    expect(() => entriesFromFiles([f('/index.html'), f('index.html')]))
      .toThrowError(expect.objectContaining({ code: 'duplicate_path' }));
  });

  it('rejects an empty file set', () => {
    expect(() => entriesFromFiles([])).toThrowError(expect.objectContaining({ code: 'empty' }));
  });

  it('buildAppZip produces a readable zip Blob', async () => {
    const blob = buildAppZip(entriesFromPaste('<h1>hi</h1>'));
    expect(blob.type).toBe('application/zip');
    const back = unzipSync(new Uint8Array(await blob.arrayBuffer()));
    expect(strFromU8(back['index.html'])).toBe('<h1>hi</h1>');
  });
});
