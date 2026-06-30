import { describe, it, expect } from 'bun:test';
import { nearestCities, searchAtlas, CITIES_ATLAS, countryColour } from './cities-atlas.ts';

describe('CITIES_ATLAS', () => {
  it('has at least 250 cities', () => {
    expect(CITIES_ATLAS.length).toBeGreaterThanOrEqual(250);
  });
  it('every city has required fields', () => {
    for (const c of CITIES_ATLAS) {
      expect(typeof c.name).toBe('string');
      expect(typeof c.country).toBe('string');
      expect(typeof c.colour).toBe('string');
      expect(typeof c.lat).toBe('number');
      expect(typeof c.lon).toBe('number');
    }
  });
});

describe('nearestCities', () => {
  it('returns n cities', () => {
    expect(nearestCities(51.5, -0.1, 3).length).toBe(3); // London coords
  });
  it('returns closest first', () => {
    const results = nearestCities(35.6762, 139.6503, 3); // Tokyo
    expect(results[0]!.name).toBe('Tokyo');
  });
  it('handles n larger than atlas', () => {
    const results = nearestCities(0, 0, 999);
    expect(results.length).toBe(CITIES_ATLAS.length);
  });
});

describe('searchAtlas', () => {
  it('empty query returns empty array', () => {
    expect(searchAtlas('')).toEqual([]);
  });
  it('prefix match beats contains', () => {
    const results = searchAtlas('Lon');
    expect(results.length).toBeGreaterThan(0);
    expect(results[0]!.name).toBe('London');
  });
  it('case insensitive', () => {
    expect(searchAtlas('tokyo').length).toBeGreaterThan(0);
    expect(searchAtlas('TOKYO')[0]!.name).toBe('Tokyo');
  });
  it('returns empty for no match', () => {
    expect(searchAtlas('zzznomatch').length).toBe(0);
  });
});

describe('countryColour', () => {
  it('returns correct hex for Japan', () => {
    expect(countryColour('Japan')).toBe('#bc002d');
  });
  it('returns correct hex for France', () => {
    expect(countryColour('France')).toBe('#0055a4');
  });
  it('returns correct hex for Brazil', () => {
    expect(countryColour('Brazil')).toBe('#009739');
  });
  it('returns default for unknown country', () => {
    expect(countryColour('Atlantis')).toBe('#6b6661');
  });
});

describe('CITIES_ATLAS expanded', () => {
  it('has at least 900 cities', () => {
    expect(CITIES_ATLAS.length).toBeGreaterThanOrEqual(900);
  });
  it('has no duplicate city names', () => {
    const names = CITIES_ATLAS.map((c) => c.name);
    const unique = new Set(names);
    expect(unique.size).toBe(names.length);
  });
  it('all cities have the 6 required fields', () => {
    for (const c of CITIES_ATLAS) {
      expect(typeof c.name).toBe('string');
      expect(c.name.length).toBeGreaterThan(0);
      expect(typeof c.country).toBe('string');
      expect(typeof c.region).toBe('string');
      expect(typeof c.lat).toBe('number');
      expect(typeof c.lon).toBe('number');
      expect(typeof c.colour).toBe('string');
      expect(c.colour).toMatch(/^#[0-9a-f]{6}$/i);
    }
  });
  it('searchAtlas still ranks prefix before contains at scale', () => {
    const results = searchAtlas('Par');
    expect(results.length).toBeGreaterThan(0);
    expect(results[0]!.name).toBe('Paris');
  });
  it('nearestCities still returns correct closest at scale', () => {
    const results = nearestCities(35.6762, 139.6503, 1);
    expect(results[0]!.name).toBe('Tokyo');
  });
});
