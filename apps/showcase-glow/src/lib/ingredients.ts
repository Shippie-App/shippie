/**
 * Glow — deterministic ingredient engine.
 *
 * Conservative, offline, and unit-tested. This is NOT a full dermatology
 * database — it's a small, transparent ruleset that detects common actives
 * and common irritant/fragrance/alcohol flags from an INCI-style ingredient
 * list. Everything runs on-device; no network, no AI required.
 *
 * Copy must avoid diagnosis or treatment claims — see recommendations.ts and
 * conflicts.ts for the user-facing wording ("may", "consider", "watch").
 */

import type { GoalKey } from '../db/schema.ts';

export type ActiveCategory =
  | 'retinoid'
  | 'exfoliating-acid'
  | 'vitamin-c'
  | 'benzoyl-peroxide'
  | 'brightening'
  | 'barrier'
  | 'hydration';

/** Teaching family — the unit people actually learn skincare in. */
export type FamilyKey =
  | 'retinoids'
  | 'aha'
  | 'bha-pha'
  | 'vitamin-c'
  | 'niacinamide'
  | 'brightening'
  | 'benzoyl-peroxide'
  | 'ceramides'
  | 'humectants'
  | 'occlusives'
  | 'soothing'
  | 'peptides'
  | 'spf';

export interface ActiveDef {
  key: string;
  label: string;
  category: ActiveCategory;
  /** Teaching family this ingredient belongs to. */
  family: FamilyKey;
  benefit: string;
  /** One-line, plain-English "what it does" for the ingredient card. */
  learn: string;
  /** User goals this ingredient actively helps. */
  serves: GoalKey[];
  /** Goals it can undermine (rare; most "against" comes from flags). */
  worksAgainst?: GoalKey[];
  aliases: string[];
  /** Strong exfoliant — weighs into conflict severity for sensitive skin. */
  strong?: boolean;
}

export interface DetectedActive {
  key: string;
  label: string;
  category: ActiveCategory;
  family: FamilyKey;
  benefit: string;
  learn: string;
  serves: GoalKey[];
  worksAgainst?: GoalKey[];
  /** The normalized ingredient string that matched. */
  matched: string;
}

export type FlagKind = 'fragrance' | 'essential-oil' | 'drying-alcohol' | 'high-strength-acid';

export interface DetectedFlag {
  kind: FlagKind;
  label: string;
  /** The raw ingredient token that triggered the flag. */
  ingredient: string;
}

export const FLAG_LABELS: Record<FlagKind, string> = {
  fragrance: 'Fragrance / parfum',
  'essential-oil': 'Essential oil',
  'drying-alcohol': 'Drying alcohol',
  'high-strength-acid': 'High-strength acid',
};

// ── Active dictionary ────────────────────────────────────────────────────────
// Keep aliases lowercase + normalized (no % or parentheticals). Order matters
// only for display; detection dedupes by key.
export const ACTIVE_DEFS: ActiveDef[] = [
  // Retinoids — family: retinoids
  { key: 'retinol', label: 'Retinol', category: 'retinoid', family: 'retinoids', benefit: 'Cell turnover · anti-ageing', learn: 'A vitamin-A derivative that speeds cell turnover — smooths texture, softens fine lines, and helps with breakouts over time. Start low and slow.', serves: ['anti-ageing', 'texture', 'acne-control', 'even-tone'], aliases: ['retinol'] },
  { key: 'retinal', label: 'Retinaldehyde', category: 'retinoid', family: 'retinoids', benefit: 'Cell turnover · anti-ageing', learn: 'A step stronger than retinol but still gentle for many — converts to retinoic acid in one step, so it can work a little faster.', serves: ['anti-ageing', 'texture', 'acne-control', 'even-tone'], aliases: ['retinal', 'retinaldehyde'] },
  { key: 'tretinoin', label: 'Tretinoin', category: 'retinoid', family: 'retinoids', benefit: 'Prescription retinoid', learn: 'A prescription-strength retinoid. Effective but more irritating — use exactly as a clinician directs.', serves: ['anti-ageing', 'texture', 'acne-control'], aliases: ['tretinoin', 'retinoic acid'] },
  { key: 'adapalene', label: 'Adapalene', category: 'retinoid', family: 'retinoids', benefit: 'Retinoid · acne', learn: 'A retinoid that targets clogged pores and breakouts; gentler on the barrier than older retinoids.', serves: ['acne-control', 'texture'], aliases: ['adapalene'] },
  { key: 'retinyl-palmitate', label: 'Retinyl palmitate', category: 'retinoid', family: 'retinoids', benefit: 'Gentle retinoid ester', learn: 'The mildest retinoid — a good starting point if stronger ones irritate, though slower to show results.', serves: ['anti-ageing'], aliases: ['retinyl palmitate'] },
  { key: 'granactive-retinoid', label: 'Granactive retinoid', category: 'retinoid', family: 'retinoids', benefit: 'Next-gen retinoid', learn: 'A newer retinoid said to deliver results with less irritation than classic retinol.', serves: ['anti-ageing', 'texture'], aliases: ['hydroxypinacolone retinoate', 'granactive retinoid'] },
  // Exfoliating acids (AHA) — family: aha
  { key: 'glycolic-acid', label: 'Glycolic acid', category: 'exfoliating-acid', family: 'aha', benefit: 'AHA · surface exfoliation', learn: 'The smallest AHA, so it penetrates well — great for dullness and texture, but the most likely to sting sensitive skin.', serves: ['texture', 'even-tone'], aliases: ['glycolic acid'], strong: true },
  { key: 'lactic-acid', label: 'Lactic acid', category: 'exfoliating-acid', family: 'aha', benefit: 'AHA · gentle exfoliation', learn: 'A gentler AHA that also hydrates — a good first acid for smoothing and brightening.', serves: ['texture', 'even-tone', 'hydration'], aliases: ['lactic acid'] },
  { key: 'mandelic-acid', label: 'Mandelic acid', category: 'exfoliating-acid', family: 'aha', benefit: 'AHA · gentle exfoliation', learn: 'A large, slow AHA — one of the kindest for sensitive or reactive skin and for evening tone.', serves: ['texture', 'even-tone'], aliases: ['mandelic acid'] },
  // BHA / PHA — family: bha-pha
  { key: 'salicylic-acid', label: 'Salicylic acid', category: 'exfoliating-acid', family: 'bha-pha', benefit: 'BHA · unclogs pores', learn: 'An oil-soluble BHA that gets inside pores to clear congestion and blackheads — a staple for oily, acne-prone skin.', serves: ['acne-control', 'texture'], aliases: ['salicylic acid', 'bha'], strong: true },
  { key: 'pha', label: 'PHA', category: 'exfoliating-acid', family: 'bha-pha', benefit: 'PHA · mildest exfoliation', learn: 'The gentlest exfoliating acids (gluconolactone, lactobionic) — they also draw in water, so good for sensitive skin.', serves: ['texture', 'hydration'], aliases: ['gluconolactone', 'pha', 'lactobionic acid'] },
  // Vitamin C — family: vitamin-c
  { key: 'ascorbic-acid', label: 'Vitamin C (L-ascorbic acid)', category: 'vitamin-c', family: 'vitamin-c', benefit: 'Antioxidant · brightening', learn: 'The gold-standard antioxidant — brightens, evens tone, and boosts daytime protection. Potent but can sting; best in the AM.', serves: ['even-tone', 'anti-ageing'], aliases: ['ascorbic acid', 'l-ascorbic acid', 'vitamin c'], strong: true },
  { key: 'ascorbyl-glucoside', label: 'Vitamin C derivative', category: 'vitamin-c', family: 'vitamin-c', benefit: 'Gentle antioxidant', learn: 'A stable, gentler form of vitamin C — less punchy than L-ascorbic acid but easier on reactive skin.', serves: ['even-tone'], aliases: ['ascorbyl glucoside', 'sodium ascorbyl phosphate', 'magnesium ascorbyl phosphate', 'tetrahexyldecyl ascorbate'] },
  // Benzoyl peroxide — family: benzoyl-peroxide
  { key: 'benzoyl-peroxide', label: 'Benzoyl peroxide', category: 'benzoyl-peroxide', family: 'benzoyl-peroxide', benefit: 'Antibacterial · acne', learn: 'Kills acne-causing bacteria — effective for inflamed breakouts, but drying and can bleach fabrics.', serves: ['acne-control'], aliases: ['benzoyl peroxide'] },
  // Niacinamide — family: niacinamide
  { key: 'niacinamide', label: 'Niacinamide', category: 'brightening', family: 'niacinamide', benefit: 'Barrier · tone · oil control', learn: 'A do-it-all vitamin B3 — supports the barrier, calms redness, evens tone, and helps regulate oil. Plays well with almost everything.', serves: ['barrier-repair', 'calm-redness', 'even-tone'], aliases: ['niacinamide', 'nicotinamide'] },
  // Brightening / tone — family: brightening
  { key: 'azelaic-acid', label: 'Azelaic acid', category: 'brightening', family: 'brightening', benefit: 'Tone · redness · texture', learn: 'A gentle multitasker for redness, breakouts and uneven tone — well tolerated, including in pregnancy (check with a clinician).', serves: ['even-tone', 'calm-redness', 'acne-control'], aliases: ['azelaic acid'] },
  { key: 'alpha-arbutin', label: 'Alpha arbutin', category: 'brightening', family: 'brightening', benefit: 'Brightening · even tone', learn: 'Targets dark spots and post-acne marks by slowing pigment production — gentle and slow.', serves: ['even-tone'], aliases: ['alpha arbutin', 'arbutin'] },
  { key: 'tranexamic-acid', label: 'Tranexamic acid', category: 'brightening', family: 'brightening', benefit: 'Even tone · discolouration', learn: 'Helps stubborn discolouration and melasma-type pigment — often paired with niacinamide or vitamin C.', serves: ['even-tone'], aliases: ['tranexamic acid'] },
  { key: 'kojic-acid', label: 'Kojic acid', category: 'brightening', family: 'brightening', benefit: 'Brightening · even tone', learn: 'A brightening agent for dark spots; can be sensitising for some, so introduce gradually.', serves: ['even-tone'], aliases: ['kojic acid'] },
  // Ceramides / barrier lipids — family: ceramides
  { key: 'ceramide', label: 'Ceramides', category: 'barrier', family: 'ceramides', benefit: 'Barrier support', learn: 'The lipids your skin barrier is built from — replenishing them reduces water loss and helps skin feel less tight and reactive.', serves: ['barrier-repair'], aliases: ['ceramide', 'ceramide np', 'ceramide ap', 'ceramide eop'] },
  // Soothing — family: soothing
  { key: 'panthenol', label: 'Panthenol', category: 'barrier', family: 'soothing', benefit: 'Soothing · barrier support', learn: 'Provitamin B5 — calms, hydrates and supports healing. A quiet workhorse in barrier and after-sun products.', serves: ['calm-redness', 'barrier-repair'], aliases: ['panthenol', 'provitamin b5'] },
  { key: 'centella', label: 'Centella asiatica', category: 'barrier', family: 'soothing', benefit: 'Soothing · calming', learn: 'A botanical (cica) prized for calming irritation and redness and supporting recovery.', serves: ['calm-redness', 'barrier-repair'], aliases: ['centella asiatica', 'madecassoside', 'cica'] },
  { key: 'allantoin', label: 'Allantoin', category: 'barrier', family: 'soothing', benefit: 'Soothing · softening', learn: 'A gentle soother that softens skin and calms irritation — common in sensitive-skin formulas.', serves: ['calm-redness', 'barrier-repair'], aliases: ['allantoin'] },
  // Humectants — family: humectants
  { key: 'glycerin', label: 'Glycerin', category: 'hydration', family: 'humectants', benefit: 'Humectant · hydration', learn: 'The most reliable humectant — pulls water into the skin. Quietly in almost every good moisturiser.', serves: ['hydration'], aliases: ['glycerin', 'glycerol'] },
  { key: 'hyaluronic-acid', label: 'Hyaluronic acid', category: 'hydration', family: 'humectants', benefit: 'Humectant · plumping hydration', learn: 'Holds many times its weight in water for plump, hydrated skin. Apply to damp skin and seal with a moisturiser.', serves: ['hydration'], aliases: ['hyaluronic acid', 'sodium hyaluronate', 'hydrolyzed hyaluronic acid'] },
  { key: 'urea', label: 'Urea', category: 'hydration', family: 'humectants', benefit: 'Humectant · softening', learn: 'Both hydrates and gently softens rough or flaky skin, depending on the concentration.', serves: ['hydration', 'texture'], aliases: ['urea'] },
  // Occlusives — family: occlusives
  { key: 'squalane', label: 'Squalane', category: 'barrier', family: 'occlusives', benefit: 'Emollient · barrier support', learn: 'A lightweight, well-tolerated emollient that smooths and helps seal in moisture without heaviness.', serves: ['barrier-repair', 'hydration'], aliases: ['squalane'] },
  { key: 'petrolatum', label: 'Petrolatum', category: 'barrier', family: 'occlusives', benefit: 'Occlusive · seals moisture', learn: 'An occlusive that locks in water — excellent for very dry or compromised skin ("slugging").', serves: ['barrier-repair', 'hydration'], aliases: ['petrolatum'] },
  // Peptides — family: peptides
  { key: 'peptides', label: 'Peptides', category: 'barrier', family: 'peptides', benefit: 'Support · firmness', learn: 'Signal molecules that support firmness and barrier function — gentle, and easy to layer with other actives.', serves: ['anti-ageing', 'barrier-repair'], aliases: ['palmitoyl tripeptide', 'palmitoyl pentapeptide', 'matrixyl', 'copper tripeptide', 'peptide'] },
  // SPF actives — family: spf
  { key: 'zinc-oxide', label: 'Zinc oxide', category: 'barrier', family: 'spf', benefit: 'Mineral sunscreen', learn: 'A mineral UV filter that protects broadly and tends to suit sensitive skin. Sunscreen is the single best anti-ageing step.', serves: ['anti-ageing', 'even-tone', 'calm-redness'], aliases: ['zinc oxide'] },
  { key: 'titanium-dioxide', label: 'Titanium dioxide', category: 'barrier', family: 'spf', benefit: 'Mineral sunscreen', learn: 'A mineral UV filter, often paired with zinc oxide for gentle broad-spectrum protection.', serves: ['anti-ageing', 'even-tone'], aliases: ['titanium dioxide'] },
  { key: 'chemical-spf', label: 'Chemical UV filters', category: 'barrier', family: 'spf', benefit: 'Chemical sunscreen', learn: 'Filters like avobenzone or Tinosorb absorb UV. Often cosmetically lighter than mineral — protection matters more than the type.', serves: ['anti-ageing', 'even-tone'], aliases: ['avobenzone', 'octocrylene', 'tinosorb', 'uvinul', 'homosalate'] },
  // Gentle retinoid alternative — taught with retinoids, but no retinoid conflict.
  { key: 'bakuchiol', label: 'Bakuchiol', category: 'barrier', family: 'retinoids', benefit: 'Plant retinol alternative', learn: 'A plant-derived ingredient that mimics some retinol benefits with little irritation — a gentle option, including for sensitive skin.', serves: ['anti-ageing', 'texture', 'calm-redness'], aliases: ['bakuchiol'] },
  // More BHA
  { key: 'betaine-salicylate', label: 'Betaine salicylate', category: 'exfoliating-acid', family: 'bha-pha', benefit: 'Gentle BHA', learn: 'A milder cousin of salicylic acid that clears pores with less sting.', serves: ['acne-control', 'texture'], aliases: ['betaine salicylate'] },
  // Antioxidant taught alongside vitamin C
  { key: 'ferulic-acid', label: 'Ferulic acid', category: 'barrier', family: 'vitamin-c', benefit: 'Antioxidant booster', learn: 'An antioxidant that stabilises and boosts vitamin C and E — common in brightening serums.', serves: ['anti-ageing', 'even-tone'], aliases: ['ferulic acid'] },
  // More tone & brightening
  { key: 'liquorice-root', label: 'Liquorice root', category: 'brightening', family: 'brightening', benefit: 'Brightening · calming', learn: 'A botanical (glabridin) that gently brightens dark spots and calms redness.', serves: ['even-tone', 'calm-redness'], aliases: ['licorice', 'liquorice', 'glabridin', 'glycyrrhiza'] },
  // More barrier lipids
  { key: 'cholesterol', label: 'Cholesterol', category: 'barrier', family: 'ceramides', benefit: 'Barrier lipid', learn: 'A natural barrier lipid — works best alongside ceramides and fatty acids to rebuild the skin barrier.', serves: ['barrier-repair'], aliases: ['cholesterol'] },
  // More soothing
  { key: 'green-tea', label: 'Green tea', category: 'barrier', family: 'soothing', benefit: 'Antioxidant · calming', learn: 'Rich in antioxidants (EGCG) that calm and protect — gentle and well tolerated.', serves: ['calm-redness', 'anti-ageing'], aliases: ['green tea', 'camellia sinensis', 'egcg'] },
  { key: 'aloe', label: 'Aloe vera', category: 'hydration', family: 'soothing', benefit: 'Soothing · hydrating', learn: 'A classic soother that hydrates and calms — nice after sun or for reactive days.', serves: ['calm-redness', 'hydration'], aliases: ['aloe', 'aloe barbadensis'] },
  { key: 'bisabolol', label: 'Bisabolol', category: 'barrier', family: 'soothing', benefit: 'Soothing', learn: 'A chamomile-derived calming agent that settles redness and irritation.', serves: ['calm-redness'], aliases: ['bisabolol'] },
  { key: 'oat', label: 'Colloidal oatmeal', category: 'barrier', family: 'soothing', benefit: 'Soothing · barrier', learn: 'Calms itch and irritation and supports the barrier — a dermatologist favourite for sensitive skin.', serves: ['calm-redness', 'barrier-repair'], aliases: ['avena', 'colloidal oatmeal', 'oat'] },
  { key: 'snail-mucin', label: 'Snail mucin', category: 'hydration', family: 'soothing', benefit: 'Hydration · repair', learn: 'A hydrating, barrier-supporting ingredient popular for plumpness and recovery.', serves: ['hydration', 'barrier-repair'], aliases: ['snail secretion filtrate', 'snail mucin'] },
  // More humectants
  { key: 'sodium-pca', label: 'Sodium PCA', category: 'hydration', family: 'humectants', benefit: 'Humectant', learn: 'A natural moisturising factor that binds water into the skin.', serves: ['hydration'], aliases: ['sodium pca'] },
  { key: 'propanediol', label: 'Propanediol', category: 'hydration', family: 'humectants', benefit: 'Humectant · solvent', learn: 'A gentle humectant and carrier that improves spread and hydration.', serves: ['hydration'], aliases: ['propanediol'] },
  { key: 'beta-glucan', label: 'Beta-glucan', category: 'hydration', family: 'humectants', benefit: 'Hydration · soothing', learn: 'A soothing humectant that hydrates deeply and calms — gentle alternative to hyaluronic acid.', serves: ['hydration', 'calm-redness'], aliases: ['beta-glucan', 'beta glucan'] },
  // More occlusives / emollients
  { key: 'shea-butter', label: 'Shea butter', category: 'barrier', family: 'occlusives', benefit: 'Rich emollient', learn: 'A nourishing emollient that softens and seals moisture — lovely for dry skin, richer in texture.', serves: ['barrier-repair', 'hydration'], aliases: ['shea butter', 'butyrospermum'] },
  { key: 'jojoba-oil', label: 'Jojoba oil', category: 'barrier', family: 'occlusives', benefit: 'Lightweight oil', learn: 'A lightweight oil close to skin’s own sebum — conditioning without feeling heavy.', serves: ['barrier-repair', 'hydration'], aliases: ['jojoba', 'simmondsia'] },
  { key: 'rosehip-oil', label: 'Rosehip oil', category: 'barrier', family: 'occlusives', benefit: 'Oil · tone support', learn: 'An oil rich in fatty acids and provitamin A — supports tone and texture while nourishing.', serves: ['barrier-repair', 'even-tone'], aliases: ['rosehip', 'rosa canina', 'rosa moschata'] },
  { key: 'tocopherol', label: 'Vitamin E', category: 'barrier', family: 'occlusives', benefit: 'Antioxidant emollient', learn: 'An antioxidant that protects oils from going off and supports the barrier — often paired with vitamin C.', serves: ['anti-ageing', 'barrier-repair'], aliases: ['tocopherol', 'vitamin e', 'tocopheryl acetate'] },
];

// ── Flag dictionaries ────────────────────────────────────────────────────────
const FRAGRANCE_TERMS = ['fragrance', 'parfum', 'perfume', 'aroma'];

// Common fragrance allergens + named essential oils. Conservative list.
const ESSENTIAL_OIL_TERMS = [
  'limonene', 'linalool', 'citronellol', 'geraniol', 'eugenol', 'citral', 'coumarin',
  'benzyl benzoate', 'benzyl salicylate', 'farnesol', 'eucalyptol',
  'lavandula', 'lavender oil', 'peppermint oil', 'mentha piperita', 'tea tree',
  'melaleuca', 'eucalyptus oil', 'citrus oil', 'ylang', 'rosemary oil', 'geranium oil',
  'clove oil', 'cinnamon oil', 'lemongrass oil', 'bergamot oil', 'essential oil',
];

// Drying alcohols — must NOT match fatty alcohols (cetyl/stearyl/cetearyl).
const DRYING_ALCOHOL_TERMS = ['alcohol denat', 'denatured alcohol', 'sd alcohol', 'ethanol', 'isopropyl alcohol'];
const FATTY_ALCOHOLS = ['cetyl alcohol', 'stearyl alcohol', 'cetearyl alcohol', 'behenyl alcohol', 'myristyl alcohol', 'lauryl alcohol'];

/**
 * Normalize a single ingredient token: lowercase, collapse whitespace, drop a
 * leading bullet/number, and strip a trailing percentage or parenthetical.
 */
export function normalizeIngredient(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ') // (drop parentheticals)
    .replace(/\b\d+(\.\d+)?\s*%/g, ' ') // drop "2%"
    .replace(/[*•·•]/g, ' ')
    .replace(/^\s*\d+[.)]\s*/, '') // leading "1." list markers
    .replace(/[.;]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Parse a free-text ingredient list (comma / newline / semicolon separated)
 * into normalized, de-duplicated, non-empty tokens. Preserves order.
 */
export function parseIngredients(text: string): string[] {
  if (!text) return [];
  const rawTokens = text
    .split(/[,\n;]+/)
    .map((t) => normalizeIngredient(t))
    .filter(Boolean);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const t of rawTokens) {
    if (!seen.has(t)) {
      seen.add(t);
      out.push(t);
    }
  }
  return out;
}

/** Detect known actives from a normalized ingredient list. Deduped by key. */
export function detectActives(ingredients: string[]): DetectedActive[] {
  const found = new Map<string, DetectedActive>();
  for (const ing of ingredients) {
    for (const def of ACTIVE_DEFS) {
      if (found.has(def.key)) continue;
      for (const alias of def.aliases) {
        if (matchesAlias(ing, alias)) {
          found.set(def.key, {
            key: def.key,
            label: def.label,
            category: def.category,
            family: def.family,
            benefit: def.benefit,
            learn: def.learn,
            serves: def.serves,
            worksAgainst: def.worksAgainst,
            matched: ing,
          });
          break;
        }
      }
    }
  }
  return [...found.values()];
}

/** Active category set present in an ingredient list. */
export function activeCategories(ingredients: string[]): ActiveCategory[] {
  const cats = new Set<ActiveCategory>();
  for (const a of detectActives(ingredients)) cats.add(a.category);
  return [...cats];
}

/** Whether any detected exfoliating acid (or LAA vitamin C) is a strong one. */
export function hasStrongExfoliant(ingredients: string[]): boolean {
  for (const ing of ingredients) {
    for (const def of ACTIVE_DEFS) {
      if (!def.strong) continue;
      if (def.aliases.some((a) => matchesAlias(ing, a))) return true;
    }
  }
  return false;
}

/** Detect irritant / fragrance / alcohol / high-strength flags. */
export function detectFlags(rawIngredients: string[]): DetectedFlag[] {
  const flags: DetectedFlag[] = [];
  const pushOnce = (kind: FlagKind, ingredient: string) => {
    if (!flags.some((f) => f.kind === kind)) {
      flags.push({ kind, label: FLAG_LABELS[kind], ingredient });
    }
  };

  for (const raw of rawIngredients) {
    const norm = normalizeIngredient(raw);

    if (FRAGRANCE_TERMS.some((t) => norm === t || norm.includes(t))) {
      pushOnce('fragrance', norm);
    }
    if (ESSENTIAL_OIL_TERMS.some((t) => norm.includes(t))) {
      pushOnce('essential-oil', norm);
    }
    // Drying alcohol, but not fatty alcohols.
    if (
      !FATTY_ALCOHOLS.some((f) => norm.includes(f)) &&
      DRYING_ALCOHOL_TERMS.some((t) => norm === t || norm.startsWith(t) || norm.includes(t))
    ) {
      pushOnce('drying-alcohol', norm);
    }
    // High-strength acid: a percentage >= 8 on the RAW token next to an acid word.
    const pct = extractPercent(raw);
    if (pct !== null && pct >= 8 && /(acid|aha|bha|glycolic|lactic|mandelic|salicylic)/.test(norm)) {
      pushOnce('high-strength-acid', norm);
    }
  }
  return flags;
}

function extractPercent(raw: string): number | null {
  const m = raw.match(/(\d+(?:\.\d+)?)\s*%/);
  return m ? Number(m[1]) : null;
}

/**
 * Alias match: whole-word containment so "lactic acid" matches
 * "lactic acid" inside "10% lactic acid" but "pha" does NOT match
 * "alpha arbutin". Multi-word aliases use substring; single short tokens
 * (<=4 chars) use word-boundary matching to avoid false hits.
 */
function matchesAlias(ingredient: string, alias: string): boolean {
  if (alias.includes(' ')) {
    return ingredient.includes(alias);
  }
  if (alias.length <= 4) {
    return new RegExp(`\\b${escapeRegExp(alias)}\\b`).test(ingredient);
  }
  return ingredient.includes(alias);
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
