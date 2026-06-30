// Ferment — pure fermentation calculators (Baker's %, DDT, brine, beer).
// All functions are total and side-effect-free.

export type MixingMethod = 'hand' | 'stand' | 'spiral';

export interface BakersWeights {
  flour: number;
  water: number;
  salt: number;
  starter: number;
  total: number;
}

/** Baker's-percentage weights. Hydration/salt/starter are % of flour weight. */
export function bakersWeights(input: {
  flour: number;
  hydration: number;
  saltPct: number;
  starterPct: number;
}): BakersWeights {
  const { flour, hydration, saltPct, starterPct } = input;
  const water = Math.round((flour * hydration) / 100);
  const salt = Math.round(((flour * saltPct) / 100) * 10) / 10;
  const starter = Math.round((flour * starterPct) / 100);
  const total = Math.round(flour + water + salt + starter);
  return { flour, water, salt, starter, total };
}

const FRICTION_FACTOR: Record<MixingMethod, number> = { hand: 0, stand: 3, spiral: 5 };

/** Friction factor (°C) added by the mixing method. */
export function frictionFactor(method: MixingMethod): number {
  return FRICTION_FACTOR[method] ?? 0;
}

/**
 * Desired dough water temperature (°C).
 * waterTemp = ddt * 3 - room - flour - friction.
 * `frictionFactor` is the °C contribution (hand=0/stand=3/spiral=5).
 */
export function desiredDoughWaterTemp(input: {
  ddt: number;
  roomTemp: number;
  flourTemp: number;
  frictionFactor: number;
}): number {
  const { ddt, roomTemp, flourTemp, frictionFactor: ff } = input;
  return Math.round((ddt * 3 - roomTemp - flourTemp - ff) * 10) / 10;
}

export interface BrineResult {
  salt: number;
  totalBrine: number;
  actualSalinity: number;
}

/**
 * Brine salt. salt = (veg + water) * pct / 100.
 * actualSalinity = salt / (water + salt) * 100.
 */
export function brineSalt(input: {
  vegetableWeight: number;
  waterWeight: number;
  salinityPct: number;
}): BrineResult {
  const { vegetableWeight, waterWeight, salinityPct } = input;
  const salt = Math.round(((vegetableWeight + waterWeight) * salinityPct) / 100 * 10) / 10;
  const totalBrine = Math.round(waterWeight + salt);
  const actualSalinity = Math.round((salt / (waterWeight + salt)) * 100 * 10) / 10;
  return { salt, totalBrine, actualSalinity };
}

export interface BeerResult {
  abv: number;
  attenuation: number;
  points: number;
}

/**
 * Beer ABV & attenuation from original/final gravity.
 * abv = (og - fg) * 131.25; attenuation = (og - fg) / (og - 1) * 100;
 * points = (og - fg) * 1000.
 */
export function beerAbvAndAttenuation(input: { og: number; fg: number }): BeerResult {
  const { og, fg } = input;
  const abv = Math.round((og - fg) * 131.25 * 10) / 10;
  const attenuation = Math.round(((og - fg) / (og - 1)) * 100 * 10) / 10;
  const points = Math.round((og - fg) * 1000);
  return { abv, attenuation, points };
}
