import { describe, expect, test } from 'vitest';
import { match } from './appslug';

describe('appslug matcher', () => {
  test('accepts normal public app slugs', () => {
    expect(match('golazo')).toBe(true);
    expect(match('my-tool')).toBe(true);
  });

  test('rejects platform routes so they cannot fall through to app pages', () => {
    expect(match('admin')).toBe(false);
    expect(match('apps')).toBe(false);
    expect(match('api')).toBe(false);
    expect(match('run')).toBe(false);
    expect(match('restore')).toBe(false);
    expect(match('v')).toBe(false);
  });

  test('rejects case variants of reserved routes', () => {
    expect(match('Admin')).toBe(false);
  });
});
