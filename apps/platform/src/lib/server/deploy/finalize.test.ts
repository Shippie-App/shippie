import { describe, expect, test } from 'vitest';
import { validateGithubBuildEvidence } from './finalize';

describe('validateGithubBuildEvidence', () => {
  test('accepts a matching R2 prefix and relative HTML root path', () => {
    expect(
      validateGithubBuildEvidence({
        slug: 'demo',
        version: 7,
        evidence: {
          filesCount: 4,
          totalBytes: 1200,
          r2Prefix: 'apps/demo/v7',
          rootPath: 'index.html',
        },
      }),
    ).toEqual({ ok: true });
  });

  test('rejects mismatched R2 prefixes', () => {
    expect(
      validateGithubBuildEvidence({
        slug: 'demo',
        version: 7,
        evidence: {
          filesCount: 4,
          totalBytes: 1200,
          r2Prefix: 'apps/other/v7',
          rootPath: 'index.html',
        },
      }),
    ).toMatchObject({ ok: false, reason: 'r2_prefix_mismatch: expected apps/demo/v7' });
  });

  test('rejects unsafe root paths', () => {
    expect(
      validateGithubBuildEvidence({
        slug: 'demo',
        version: 7,
        evidence: {
          filesCount: 4,
          totalBytes: 1200,
          r2Prefix: 'apps/demo/v7',
          rootPath: '../index.html',
        },
      }),
    ).toMatchObject({ ok: false, reason: 'root_path_must_be_relative_html' });
  });
});
