/**
 * Glow — the ingredient library (teaching knowledge).
 *
 * Families are the unit people learn skincare in ("retinoids", "AHAs"…). Each
 * family is a calm, plain-English card: what it does, when to use it, what it
 * pairs with, what to keep apart, which goals it serves, who should go slow.
 * Individual ingredients (ACTIVE_DEFS) map up to a family.
 *
 * Pure + offline + unit-tested. Non-medical wording only.
 */
import {
  ACTIVE_DEFS,
  type ActiveDef,
  type FamilyKey,
} from './ingredients.ts';
import type { GoalKey } from '../db/schema.ts';

export type TimeOfUse = 'AM' | 'PM' | 'AM or PM';

export interface FamilyDef {
  key: FamilyKey;
  label: string;
  /** Plain-English "what this family does". */
  what: string;
  /** When to use it. */
  when: TimeOfUse;
  /** How often, for a beginner. */
  frequency: string;
  /** Families that layer well together. */
  pairsWith: FamilyKey[];
  /** Families to keep on separate days/times. */
  avoidWith: FamilyKey[];
  /** Goals this family serves. */
  goals: GoalKey[];
  /** Gentle "go slow if…" note. */
  caution: string;
}

export const FAMILIES: Record<FamilyKey, FamilyDef> = {
  retinoids: {
    key: 'retinoids',
    label: 'Retinoids',
    what: 'Vitamin-A derivatives that speed cell turnover — the most evidence-backed family for fine lines, texture and breakouts.',
    when: 'PM',
    frequency: 'Start 1–2 nights a week, build up slowly',
    pairsWith: ['niacinamide', 'ceramides', 'humectants'],
    avoidWith: ['aha', 'bha-pha', 'benzoyl-peroxide', 'vitamin-c'],
    goals: ['anti-ageing', 'texture', 'acne-control'],
    caution: 'Expect some purging/dryness at first. Avoid in pregnancy. Always wear SPF.',
  },
  aha: {
    key: 'aha',
    label: 'AHAs',
    what: 'Water-soluble acids (glycolic, lactic, mandelic) that exfoliate the surface for smoother, brighter skin.',
    when: 'PM',
    frequency: '1–3 nights a week',
    pairsWith: ['humectants', 'niacinamide', 'ceramides'],
    avoidWith: ['retinoids', 'bha-pha', 'vitamin-c'],
    goals: ['texture', 'even-tone'],
    caution: 'Over-exfoliation stings and damages the barrier — less is more. Wear SPF.',
  },
  'bha-pha': {
    key: 'bha-pha',
    label: 'BHA / PHA',
    what: 'Oil-soluble BHA (salicylic) clears inside pores; gentle PHAs exfoliate the surface and hydrate.',
    when: 'AM or PM',
    frequency: '2–4 times a week',
    pairsWith: ['niacinamide', 'humectants'],
    avoidWith: ['retinoids', 'aha'],
    goals: ['acne-control', 'texture'],
    caution: 'Can be drying with overuse. Introduce one acid at a time.',
  },
  'vitamin-c': {
    key: 'vitamin-c',
    label: 'Vitamin C',
    what: 'An antioxidant that brightens, evens tone and boosts daytime protection.',
    when: 'AM',
    frequency: 'Daily, in the morning',
    pairsWith: ['niacinamide', 'spf', 'humectants'],
    avoidWith: ['retinoids', 'aha', 'benzoyl-peroxide'],
    goals: ['even-tone', 'anti-ageing'],
    caution: 'Potent forms can sting. If it irritates, try a gentler derivative.',
  },
  niacinamide: {
    key: 'niacinamide',
    label: 'Niacinamide',
    what: 'A versatile vitamin B3 that supports the barrier, calms redness, evens tone and balances oil.',
    when: 'AM or PM',
    frequency: 'Daily',
    pairsWith: ['retinoids', 'humectants', 'ceramides', 'vitamin-c'],
    avoidWith: [],
    goals: ['barrier-repair', 'calm-redness', 'even-tone'],
    caution: 'Very well tolerated — a safe place to start.',
  },
  brightening: {
    key: 'brightening',
    label: 'Tone & brightening',
    what: 'Targeted agents (azelaic, arbutin, tranexamic, kojic) for dark spots and uneven tone.',
    when: 'AM or PM',
    frequency: 'Daily, give it weeks',
    pairsWith: ['niacinamide', 'vitamin-c', 'humectants'],
    avoidWith: [],
    goals: ['even-tone', 'calm-redness'],
    caution: 'Pigment fades slowly — consistency and SPF matter more than strength.',
  },
  'benzoyl-peroxide': {
    key: 'benzoyl-peroxide',
    label: 'Benzoyl peroxide',
    what: 'An antibacterial that tackles inflamed, bacterial acne.',
    when: 'AM or PM',
    frequency: 'Once daily or as a spot treatment',
    pairsWith: ['humectants', 'ceramides'],
    avoidWith: ['retinoids', 'vitamin-c'],
    goals: ['acne-control'],
    caution: 'Drying, and can bleach towels and pillowcases.',
  },
  ceramides: {
    key: 'ceramides',
    label: 'Ceramides',
    what: 'The lipids your barrier is built from — they reduce water loss and reactivity.',
    when: 'AM or PM',
    frequency: 'Daily',
    pairsWith: ['humectants', 'occlusives', 'niacinamide', 'retinoids'],
    avoidWith: [],
    goals: ['barrier-repair'],
    caution: 'Hard to overdo — a friend to almost every routine.',
  },
  humectants: {
    key: 'humectants',
    label: 'Humectants',
    what: 'Water-binders (glycerin, hyaluronic acid, urea) that hydrate and plump.',
    when: 'AM or PM',
    frequency: 'Daily',
    pairsWith: ['ceramides', 'occlusives', 'niacinamide'],
    avoidWith: [],
    goals: ['hydration'],
    caution: 'Apply to damp skin and seal with a moisturiser, especially in dry air.',
  },
  occlusives: {
    key: 'occlusives',
    label: 'Occlusives & emollients',
    what: 'Squalane, petrolatum and oils that smooth and seal moisture in.',
    when: 'PM',
    frequency: 'As your last step when needed',
    pairsWith: ['humectants', 'ceramides'],
    avoidWith: [],
    goals: ['barrier-repair', 'hydration'],
    caution: 'Heavy occlusives can feel greasy — a little goes a long way.',
  },
  soothing: {
    key: 'soothing',
    label: 'Soothing',
    what: 'Calming agents (panthenol, centella, allantoin) that settle redness and support recovery.',
    when: 'AM or PM',
    frequency: 'Daily, especially when reactive',
    pairsWith: ['ceramides', 'humectants', 'niacinamide'],
    avoidWith: [],
    goals: ['calm-redness', 'barrier-repair'],
    caution: 'Gentle by design — ideal alongside stronger actives.',
  },
  peptides: {
    key: 'peptides',
    label: 'Peptides',
    what: 'Signal molecules that support firmness and the barrier — gentle and easy to layer.',
    when: 'AM or PM',
    frequency: 'Daily',
    pairsWith: ['niacinamide', 'humectants', 'ceramides'],
    avoidWith: [],
    goals: ['anti-ageing', 'barrier-repair'],
    caution: 'Subtle and slow; pair with the basics for best effect.',
  },
  spf: {
    key: 'spf',
    label: 'Sunscreen',
    what: 'Mineral or chemical UV filters. The single most effective anti-ageing and even-tone step there is.',
    when: 'AM',
    frequency: 'Every morning, reapply when out',
    pairsWith: ['vitamin-c', 'niacinamide', 'humectants'],
    avoidWith: [],
    goals: ['anti-ageing', 'even-tone', 'calm-redness'],
    caution: 'It only works if you use enough, daily. Protection matters more than the filter type.',
  },
};

/** Ordered family list for the library browser. */
export const FAMILY_ORDER: FamilyKey[] = [
  'retinoids',
  'vitamin-c',
  'niacinamide',
  'aha',
  'bha-pha',
  'brightening',
  'benzoyl-peroxide',
  'ceramides',
  'humectants',
  'occlusives',
  'soothing',
  'peptides',
  'spf',
];

export function allFamilies(): FamilyDef[] {
  return FAMILY_ORDER.map((k) => FAMILIES[k]);
}

export function familyFor(key: FamilyKey): FamilyDef {
  return FAMILIES[key];
}

export function ingredientsInFamily(key: FamilyKey): ActiveDef[] {
  return ACTIVE_DEFS.filter((d) => d.family === key);
}

export function findIngredient(key: string): ActiveDef | undefined {
  return ACTIVE_DEFS.find((d) => d.key === key);
}

/**
 * A few common non-active ingredients people often worry about — included so
 * the glossary reassures, not just hypes actives. Reference-only (no goals).
 */
export interface GlossaryEntry {
  label: string;
  what: string;
  aliases: string[];
}

export const COMMON_INGREDIENTS: GlossaryEntry[] = [
  { label: 'Water (Aqua)', what: 'The base most products are built on — nothing to worry about.', aliases: ['water', 'aqua', 'eau'] },
  { label: 'Dimethicone', what: 'A silicone that gives a smooth, soft finish and helps lock in moisture. Non-comedogenic for most.', aliases: ['dimethicone'] },
  { label: 'Fatty alcohols', what: 'Cetyl/cetearyl/stearyl alcohol are moisturising thickeners — NOT the drying kind of alcohol.', aliases: ['cetyl alcohol', 'cetearyl alcohol', 'stearyl alcohol'] },
  { label: 'Phenoxyethanol', what: 'A widely used, gentle preservative that keeps products safe from microbes.', aliases: ['phenoxyethanol'] },
  { label: 'Glycerin', what: 'A humectant that draws water into the skin — quietly in almost every good moisturiser.', aliases: ['glycerin', 'glycerol'] },
];

export interface LibrarySearchResult {
  families: FamilyDef[];
  ingredients: ActiveDef[];
}

/** Search families + ingredients by label/alias. Empty query → everything. */
export function searchLibrary(query: string): LibrarySearchResult {
  const q = query.trim().toLowerCase();
  if (!q) return { families: allFamilies(), ingredients: [...ACTIVE_DEFS] };
  const families = allFamilies().filter(
    (f) => f.label.toLowerCase().includes(q) || f.what.toLowerCase().includes(q),
  );
  const ingredients = ACTIVE_DEFS.filter(
    (d) =>
      d.label.toLowerCase().includes(q) ||
      d.aliases.some((a) => a.includes(q)) ||
      d.benefit.toLowerCase().includes(q),
  );
  return { families, ingredients };
}
