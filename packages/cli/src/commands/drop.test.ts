import { describe, expect, test } from 'bun:test';
import { formatDropResult, resolveDropInput } from './drop.ts';

describe('drop command helpers', () => {
  test('resolves a path input', () => {
    expect(resolveDropInput('./dist', { title: 'Control Tower' })).toEqual({
      path: './dist',
      title: 'Control Tower',
    });
  });

  test('resolves an html input', () => {
    expect(resolveDropInput(undefined, { html: '<h1>Hi</h1>' })).toEqual({
      html: '<h1>Hi</h1>',
    });
  });

  test('resolves a files-map input', () => {
    expect(resolveDropInput(undefined, {
      files: JSON.stringify({ 'index.html': '<h1>Hi</h1>', 'assets/app.js': 'console.log(1)' }),
      title: 'Tiny app',
    })).toEqual({
      files: { 'index.html': '<h1>Hi</h1>', 'assets/app.js': 'console.log(1)' },
      title: 'Tiny app',
    });
  });

  test('rejects multiple inputs', () => {
    expect(() => resolveDropInput('./dist', { html: '<h1>Hi</h1>' })).toThrow(
      'Choose exactly one input',
    );
  });

  test('rejects invalid files JSON', () => {
    expect(() => resolveDropInput(undefined, { files: '{nope' })).toThrow(
      '--files must be valid JSON',
    );
  });

  test('formats the unlisted result with claim and expiry copy', () => {
    const text = formatDropResult({
      title: 'Counter',
      url: 'https://trial-abc.shippie.app/',
      claimUrl: '/claim/trial-abc',
      expiresAt: '2026-06-24T12:00:00Z',
      warnings: ['Live for 24h - claim to keep it.'],
    }, 'https://shippie.app');

    expect(text).toContain('Unlisted link: https://trial-abc.shippie.app/');
    expect(text).toContain('Live & unlisted');
    expect(text).toContain('Claim to keep: https://shippie.app/claim/trial-abc');
    const lower = text.toLowerCase();
    expect(lower).not.toContain('deploy');
    expect(lower).not.toContain('backend');
    expect(lower).not.toContain('sync');
  });
});
