import { describe, expect, it } from 'vitest';
import { deriveVerification } from '../../scripts/verify-codex.mjs';
import { contentHash } from './codex-checks';
import type { CodexEntry } from './types';

const base: CodexEntry = {
  id: 'trophy:t',
  kind: 'trophy',
  continuity: 'historical',
  title: 'T',
  lede: 'A clean lede.',
  chapters: [],
  timeline: [],
  facts: [],
  links: [],
  tags: [],
  claims: [],
};
const H = contentHash(base);
const goodArtifacts = [
  { entryId: 'trophy:t', contentHash: H, model: 'a', verdict: 'confirm', claimsRefuted: [] },
  { entryId: 'trophy:t', contentHash: H, model: 'b', verdict: 'confirm', claimsRefuted: [] },
  { entryId: 'trophy:t', contentHash: H, model: 'c', verdict: 'unverified', claimsRefuted: [] },
];

describe('deriveVerification', () => {
  it('marks verified on ≥2/3 confirm, zero refutes, matching hash, no check failures', () => {
    const v = deriveVerification(base, [], goodArtifacts);
    expect(v.status).toBe('verified');
    expect(v.checks.every((c) => c.status === 'pass')).toBe(true);
  });
  it('fails when a checker hard-refutes', () => {
    const arts = [
      ...goodArtifacts.slice(0, 2),
      { entryId: 'trophy:t', contentHash: H, model: 'c', verdict: 'refute', claimsRefuted: ['c1'] },
    ];
    expect(deriveVerification(base, [], arts).status).toBe('failed');
  });
  it('fails when fewer than 2 confirms', () => {
    const arts = goodArtifacts.map((a) => ({ ...a, verdict: 'unverified' }));
    expect(deriveVerification(base, [], arts).status).toBe('failed');
  });
  it('fails when a deterministic check fails', () => {
    const bad = { ...base, timeline: [{ year: '2099', event: 'x' }] };
    const arts = [
      { entryId: 'trophy:t', contentHash: contentHash(bad), model: 'a', verdict: 'confirm', claimsRefuted: [] },
      { entryId: 'trophy:t', contentHash: contentHash(bad), model: 'b', verdict: 'confirm', claimsRefuted: [] },
    ];
    expect(deriveVerification(bad, [], arts).status).toBe('failed');
  });
  it('fails when the artifact content hash is stale', () => {
    const arts = goodArtifacts.map((a) => ({ ...a, contentHash: 'fnv1a:deadbeef' }));
    expect(deriveVerification(base, [], arts).status).toBe('failed');
  });
});
