import { describe, expect, test } from 'vitest';
import {
  appDetailPath,
  domainList,
  legacyRunPath,
  publicAppPath,
  publicAppUrl,
  runtimeSubdomainUrl,
  runtimeUrlForApp,
} from './url-policy';

describe('url policy', () => {
  test('builds human-facing public paths', () => {
    expect(publicAppPath('my-tool')).toBe('/my-tool');
    expect(publicAppPath('my-tool', '?invite=abc')).toBe('/my-tool?invite=abc');
    expect(appDetailPath('my-tool')).toBe('/apps/my-tool');
    expect(legacyRunPath('my-tool')).toBe('/run/my-tool');
  });

  test('derives public and runtime origins from the current origin', () => {
    expect(publicAppUrl('https://next.shippie.app', 'my-tool')).toBe('https://next.shippie.app/my-tool');
    expect(runtimeSubdomainUrl('https://next.shippie.app', 'my-tool')).toBe('https://my-tool.next.shippie.app/');
    expect(runtimeSubdomainUrl('http://localhost:4101', 'my-tool')).toBe('http://my-tool.localhost:4101/');
  });

  test('uses verified custom canonical domains as runtime origins', () => {
    expect(runtimeUrlForApp('https://shippie.app', 'my-tool', {
      canonical: 'https://tools.example.com',
    })).toBe('https://tools.example.com/');
    expect(domainList({ canonical: 'https://tools.example.com', custom: ['https://alt.example.com'] })).toEqual([
      'https://tools.example.com',
      'https://alt.example.com',
    ]);
  });
});
