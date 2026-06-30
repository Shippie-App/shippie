import { describe, expect, it } from 'bun:test';
import {
  isSensitiveProfile,
  parseProduct,
  scoreProduct,
  verdictHeadline,
  type ScanProfile,
} from './recommendations.ts';
import type { RoutineItem } from './conflicts.ts';

const normalProfile: ScanProfile = { sensitive: false, concerns: ['acne'], goals: ['acne-control', 'hydration'] };
const sensitiveProfile: ScanProfile = { sensitive: true, concerns: ['sensitivity', 'redness'], goals: ['calm-redness', 'barrier-repair'] };

describe('isSensitiveProfile', () => {
  it('treats sensitivity/redness/barrier concerns as sensitive', () => {
    expect(isSensitiveProfile(['redness'])).toBe(true);
    expect(isSensitiveProfile(['barrier'])).toBe(true);
    expect(isSensitiveProfile(['acne'])).toBe(false);
  });
});

describe('parseProduct', () => {
  it('extracts actives, categories and flags', () => {
    const p = parseProduct('Aqua, Retinol, Glycolic Acid 10%, Parfum');
    expect(p.actives.map((a) => a.key)).toContain('retinol');
    expect(p.categories).toContain('retinoid');
    expect(p.flags.some((f) => f.kind === 'fragrance')).toBe(true);
    expect(p.flags.some((f) => f.kind === 'high-strength-acid')).toBe(true);
  });
});

describe('scoreProduct', () => {
  it('returns GOOD for a clean barrier product with no conflicts', () => {
    const p = parseProduct('Aqua, Glycerin, Ceramide NP, Squalane');
    const r = scoreProduct(p, normalProfile, []);
    expect(r.verdict).toBe('good');
    expect(r.reasons.length).toBeGreaterThan(0);
  });

  it('returns AVOID for a fragranced product on sensitive skin', () => {
    const p = parseProduct('Aqua, Glycerin, Parfum, Limonene');
    const r = scoreProduct(p, sensitiveProfile, []);
    expect(r.verdict).toBe('avoid');
    expect(r.reasons.join(' ').toLowerCase()).toContain('fragrance');
  });

  it('returns CAUTION when it conflicts with the current routine', () => {
    const routine: RoutineItem[] = [
      { id: 'r1', name: 'Retinol Serum', categories: ['retinoid'], actives: ['retinol'], flags: [] },
    ];
    const p = parseProduct('Aqua, Glycolic Acid'); // acid + existing retinoid
    const r = scoreProduct(p, normalProfile, routine);
    expect(r.verdict).toBe('caution');
    expect(r.routineConflicts.length).toBeGreaterThan(0);
  });

  it('returns HARD-conflict CAUTION when the same active is already in the routine', () => {
    const routine: RoutineItem[] = [
      { id: 'r1', name: 'Retinol 0.3%', categories: ['retinoid'], actives: ['retinol'], flags: [] },
    ];
    const p = parseProduct('Retinol, Squalane');
    const r = scoreProduct(p, normalProfile, routine);
    expect(r.verdict).toBe('caution');
    expect(r.routineConflicts.some((c) => c.severity === 'hard')).toBe(true);
  });

  it('downgrades a fragranced product to CAUTION even for non-sensitive skin', () => {
    const p = parseProduct('Aqua, Glycerin, Fragrance');
    const r = scoreProduct(p, normalProfile, []);
    expect(r.verdict).toBe('caution');
  });

  it('flags a strong exfoliant as caution for sensitive skin', () => {
    const p = parseProduct('Aqua, Salicylic Acid'); // strong, no fragrance
    const r = scoreProduct(p, sensitiveProfile, []);
    expect(r.verdict).toBe('caution');
    expect(r.reasons.join(' ').toLowerCase()).toContain('strong exfoliant');
  });
});

describe('verdictHeadline', () => {
  it('is non-medical and matches the verdict', () => {
    expect(verdictHeadline('caution').toLowerCase()).toContain('caution');
    expect(verdictHeadline('good').toLowerCase()).toContain('good');
    expect(verdictHeadline('avoid').toLowerCase()).toContain('avoid');
  });
});
