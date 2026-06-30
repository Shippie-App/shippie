import { describe, expect, it } from 'vitest';
import {
  areIndependentSources,
  fingerprintTokens,
  jaccard,
  parseSources,
  registeredDomain,
  DEFAULT_SOURCES,
} from './sources';

describe('registeredDomain (eTLD+1)', () => {
  it('collapses subdomains and paths of one outlet to one registered domain', () => {
    expect(registeredDomain('https://www.bbc.co.uk/sport/x')).toBe('bbc.co.uk');
    expect(registeredDomain('https://news.bbc.co.uk/other')).toBe('bbc.co.uk');
    expect(registeredDomain('https://www.theguardian.com/football/arsenal')).toBe('theguardian.com');
    expect(registeredDomain('sport.sky.com')).toBe('sky.com');
  });
});

describe('fingerprint + jaccard', () => {
  it('near-identical bodies overlap heavily', () => {
    const a = fingerprintTokens('Arsenal have completed the signing of a new midfielder on a five-year deal');
    const b = fingerprintTokens('Arsenal complete the signing of a new midfielder on a five year deal');
    expect(jaccard(a, b)).toBeGreaterThan(0.6);
  });
  it('unrelated stories barely overlap', () => {
    const a = fingerprintTokens('Arsenal sign a midfielder from Lyon for sixty million pounds');
    const b = fingerprintTokens('Saka signs a new long term contract to stay at the club');
    expect(jaccard(a, b)).toBeLessThan(0.3);
  });
});

describe('areIndependentSources', () => {
  const fp = (domain: string, body: string) => ({ domain, tokens: fingerprintTokens(body) });

  it('same domain → not independent', () => {
    expect(
      areIndependentSources(fp('bbc.co.uk', 'one story about arsenal'), fp('bbc.co.uk', 'a totally different arsenal tale here')),
    ).toBe(false);
  });

  it('different domains but near-duplicate body (syndicated wire) → not independent', () => {
    const wire = 'Arsenal have completed the signing of a midfielder on a five-year deal from Lyon';
    const rewrite = 'Arsenal complete the signing of a midfielder on a five year deal from Lyon';
    expect(areIndependentSources(fp('bbc.co.uk', wire), fp('skysports.com', rewrite))).toBe(false);
  });

  it('different domains AND different content → independent', () => {
    expect(
      areIndependentSources(
        fp('bbc.co.uk', 'Arsenal sign midfielder from Lyon for sixty million'),
        fp('theguardian.com', 'Arteta confirms the player passed a medical at the training ground'),
      ),
    ).toBe(true);
  });
});

describe('parseSources', () => {
  it('falls back to the tiered defaults when unset', () => {
    expect(parseSources(undefined)).toBe(DEFAULT_SOURCES);
    expect(parseSources('')).toBe(DEFAULT_SOURCES);
    expect(DEFAULT_SOURCES.some((s) => s.tier === 'official')).toBe(true);
    expect(DEFAULT_SOURCES.filter((s) => s.tier === 'major').length).toBeGreaterThanOrEqual(3);
    expect(DEFAULT_SOURCES.some((s) => s.name === 'BBC Football')).toBe(true);
    expect(DEFAULT_SOURCES.some((s) => s.name === 'The Guardian Football')).toBe(true);
  });

  it('parses bare urls and Name|tier|url entries', () => {
    const out = parseSources('https://a.com/feed.xml\nBBC|major|https://bbc.co.uk/feed.xml');
    expect(out).toHaveLength(2);
    expect(out[1]).toMatchObject({ name: 'BBC', tier: 'major', url: 'https://bbc.co.uk/feed.xml' });
    expect(out[0].url).toBe('https://a.com/feed.xml');
  });
});
