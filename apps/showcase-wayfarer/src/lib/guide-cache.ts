import type { CityGuide } from '../data/seed-guides.ts';

const CACHE_VERSION = 1;

export interface CachedGuide {
  guide: CityGuide;
  passportCode?: string;
}

type WrappedGuide = {
  __wayfarerGuideCache: number;
  passportCode?: string;
  guide?: CityGuide;
};

function isWrappedGuide(value: unknown): value is WrappedGuide {
  return Boolean(
    value &&
      typeof value === 'object' &&
      (value as WrappedGuide).__wayfarerGuideCache === CACHE_VERSION,
  );
}

export function readCachedGuide(raw: string | null | undefined): CachedGuide | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (isWrappedGuide(parsed)) {
      return parsed.guide ? { guide: parsed.guide, passportCode: parsed.passportCode } : null;
    }
    return { guide: parsed as CityGuide };
  } catch {
    return null;
  }
}

export function serializeCachedGuide(guide: CityGuide, passportCode: string): string {
  return JSON.stringify({
    __wayfarerGuideCache: CACHE_VERSION,
    passportCode,
    guide,
  });
}

export function cachedGuideMatchesPassport(cached: CachedGuide, passportCode: string): boolean {
  if (cached.passportCode) return cached.passportCode === passportCode;
  return passportCode === 'GB';
}

export function canShowVisaForPassport(cached: CachedGuide | null, passportCode: string | null | undefined): boolean {
  if (!cached || !passportCode) return false;
  return cachedGuideMatchesPassport(cached, passportCode);
}
