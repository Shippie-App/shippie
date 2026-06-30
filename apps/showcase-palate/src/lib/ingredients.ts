// palate. — canonical ingredient identity + unit conversion
//
// This is the keystone that lets the pantry / planner / shopping list reason
// about ingredients by IDENTITY rather than by raw display string. It gives us:
//   • a curated LEXICON of common cooking ingredients with aisle + synonyms,
//   • canonicalize(rawName) → a stable id + aisle (never throws, never drops a
//     token), and
//   • convertQty(qty, from, to, density?) → pure unit conversion across mass,
//     volume, and mass↔volume when a density is known.
//
// Pure + deterministic: no Date.now(), no Math.random(), no I/O.

import type { Unit } from './recipe-types.ts';

// ─── aisle categories ─────────────────────────────────────────────────────────

export type AisleCategory =
  | 'produce'
  | 'dairy-eggs'
  | 'meat'
  | 'seafood'
  | 'bakery'
  | 'dry-goods'
  | 'spices'
  | 'canned'
  | 'condiments'
  | 'baking'
  | 'frozen'
  | 'beverages'
  | 'other';

export interface LexiconEntry {
  /** Stable canonical id (kebab-case). */
  id: string;
  /** Human display name. */
  display: string;
  /** Aisle the ingredient belongs to. */
  category: AisleCategory;
  /** Alternate names / US-UK variants / common plurals. */
  synonyms: string[];
  /** The unit this ingredient is most naturally measured in. */
  defaultUnit?: Unit;
  /** Approximate density in grams per millilitre (enables mass↔volume merges). */
  densityGPerMl?: number;
}

// ─── unit conversion constants ────────────────────────────────────────────────

// Mass → grams.
const MASS_TO_G: Record<string, number> = {
  g: 1,
  kg: 1000,
  oz: 28.3495,
  lb: 453.592,
};

// Volume → millilitres.
export const TSP_ML = 4.92892;
export const TBSP_ML = 14.7868;
export const CUP_ML = 236.588;
export const FLOZ_ML = 29.5735;

const VOL_TO_ML: Record<string, number> = {
  ml: 1,
  l: 1000,
  tsp: TSP_ML,
  tbsp: TBSP_ML,
  cup: CUP_ML,
  floz: FLOZ_ML,
};

/**
 * Convert `qty` from one unit to another.
 *
 * - Within mass (g/kg/oz/lb, base = grams).
 * - Within volume (ml/l/tsp/tbsp/cup/floz, base = millilitres).
 * - Across mass↔volume ONLY when `densityGPerMl` is supplied.
 *
 * Returns `null` when the conversion is impossible (e.g. 'piece' ↔ 'g', an
 * unknown unit, or a cross-domain conversion with no density). Pure.
 */
export function convertQty(
  qty: number,
  from: Unit,
  to: Unit,
  densityGPerMl?: number,
): number | null {
  // Identity first — cheap and always valid, even for 'piece'/unknown units.
  if (from === to) return qty;

  const fromMass = MASS_TO_G[from];
  const toMass = MASS_TO_G[to];
  const fromVol = VOL_TO_ML[from];
  const toVol = VOL_TO_ML[to];

  // mass → mass
  if (fromMass != null && toMass != null) {
    return (qty * fromMass) / toMass;
  }
  // volume → volume
  if (fromVol != null && toVol != null) {
    return (qty * fromVol) / toVol;
  }
  // mass → volume (needs density)
  if (fromMass != null && toVol != null) {
    if (densityGPerMl == null || densityGPerMl <= 0) return null;
    const grams = qty * fromMass;
    const ml = grams / densityGPerMl;
    return ml / toVol;
  }
  // volume → mass (needs density)
  if (fromVol != null && toMass != null) {
    if (densityGPerMl == null || densityGPerMl <= 0) return null;
    const ml = qty * fromVol;
    const grams = ml * densityGPerMl;
    return grams / toMass;
  }

  // At least one unit is unknown / non-convertible (e.g. 'piece').
  return null;
}

// ─── normalization helpers ────────────────────────────────────────────────────

/** Slugify a raw name into a stable kebab-case id. */
export function slug(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

// Words that describe preparation / size / state, not identity. Stripped from
// anywhere in the name during canonicalization.
const DESCRIPTORS = new Set([
  'minced', 'diced', 'chopped', 'sliced', 'grated', 'shredded', 'crushed',
  'mashed', 'cubed', 'crumbled', 'julienned', 'quartered', 'halved', 'whole',
  'fresh', 'freshly', 'dried', 'frozen', 'canned', 'jarred', 'raw', 'cooked',
  'ground', 'finely', 'roughly', 'coarsely', 'thinly', 'thickly',
  'large', 'small', 'medium', 'extra', 'jumbo', 'baby',
  'ripe', 'peeled', 'unpeeled', 'seeded', 'deseeded', 'cored', 'trimmed',
  'boneless', 'skinless', 'bone-in', 'lean',
  'melted', 'softened', 'soft', 'room-temperature', 'cold', 'warm', 'hot',
  'beaten', 'whisked', 'packed', 'sifted', 'toasted', 'roasted', 'smoked',
  'organic', 'unsalted', 'salted', 'low-fat', 'reduced-fat', 'full-fat',
  'plus', 'more', 'extra-virgin', 'pure', 'good-quality', 'quality',
  'yellow', 'red', 'green', 'white', 'brown', 'golden',
]);

// Measure / packaging words that precede or trail a real ingredient. Removed
// only when their removal still leaves a token behind (so the spice "cloves"
// survives but "garlic cloves" → "garlic").
const MEASURE_WORDS = new Set([
  'clove', 'cloves', 'can', 'cans', 'tin', 'tins', 'package', 'packages',
  'packet', 'packets', 'pkg', 'jar', 'jars', 'bottle', 'bottles',
  'bunch', 'bunches', 'head', 'heads', 'stalk', 'stalks', 'stick', 'sticks',
  'sprig', 'sprigs', 'pinch', 'pinches', 'dash', 'dashes', 'handful',
  'handfuls', 'slice', 'slices', 'strip', 'strips', 'piece', 'pieces',
]);

// Unit tokens (consumed as quantity, never identity).
const UNIT_TOKENS = new Set([
  'g', 'gram', 'grams', 'kg', 'kilogram', 'kilograms',
  'ml', 'l', 'liter', 'litre', 'liters', 'litres',
  'tsp', 'teaspoon', 'teaspoons', 'tbsp', 'tablespoon', 'tablespoons',
  'cup', 'cups', 'oz', 'ounce', 'ounces', 'floz',
  'lb', 'lbs', 'pound', 'pounds',
]);

const NUMERIC_RE = /^[0-9]+([.,/][0-9]+)?$/;
const UNICODE_FRACTION_RE = /^[¼½¾⅓⅔⅛⅜⅝⅞]+$/;
const RANGE_RE = /^[0-9]+-[0-9]+$/;

/** True if a token is a quantity (number, fraction, unicode fraction, range). */
function isQtyToken(tok: string): boolean {
  return (
    NUMERIC_RE.test(tok) ||
    UNICODE_FRACTION_RE.test(tok) ||
    RANGE_RE.test(tok) ||
    tok === 'x'
  );
}

/** Singularize the LAST word of a (possibly multi-word) name. */
function singularize(name: string): string {
  const parts = name.split(' ');
  const last = parts[parts.length - 1];
  if (!last || last.length <= 3) return name;
  let s = last;
  if (/[^aeiou]ies$/.test(s)) {
    s = s.slice(0, -3) + 'y'; // berries → berry
  } else if (/(oes|ses|shes|ches|xes|zes)$/.test(s)) {
    s = s.slice(0, -2); // tomatoes → tomato, dishes → dish
  } else if (/[^s]s$/.test(s) && !/us$/.test(s)) {
    s = s.slice(0, -1); // carrots → carrot (but keep "hummus", "couscous")
  }
  parts[parts.length - 1] = s;
  return parts.join(' ');
}

/**
 * Reduce a raw ingredient string to its identity tokens: lowercase, drop a
 * leading parenthetical/qty, strip prep descriptors + measure words, and
 * singularize. Used for BOTH lexicon keys and query lookup so they meet.
 */
function normalizeForMatch(raw: string): string {
  let s = raw.toLowerCase().trim();
  // remove parentheticals: "butter (softened)" → "butter "
  s = s.replace(/\([^)]*\)/g, ' ');
  // remove common trailing qualifiers
  s = s.replace(/\bto taste\b/g, ' ');
  s = s.replace(/\bfor (?:serving|garnish|dusting|drizzling|frying|the .*)\b/g, ' ');
  s = s.replace(/\b(?:as needed|or more|plus extra|optional|divided)\b/g, ' ');
  // everything after the first comma is usually prep ("garlic, minced")
  const commaIdx = s.indexOf(',');
  if (commaIdx > 0) s = s.slice(0, commaIdx);
  // punctuation → spaces (keep hyphen so "all-purpose" stays joined as we split below)
  s = s.replace(/[^a-z0-9\-\s/¼½¾⅓⅔⅛⅜⅝⅞]/g, ' ');

  const tokens = s.split(/\s+/).filter(Boolean);
  const kept: string[] = [];
  for (const tok of tokens) {
    if (isQtyToken(tok)) continue;
    if (UNIT_TOKENS.has(tok)) continue;
    if (DESCRIPTORS.has(tok)) continue;
    kept.push(tok);
  }

  // Drop measure words, but never to nothing (keeps the spice "cloves").
  const withoutMeasures = kept.filter((t) => !MEASURE_WORDS.has(t));
  const finalTokens = withoutMeasures.length > 0 ? withoutMeasures : kept;

  return singularize(finalTokens.join(' ').trim());
}

// ─── lexicon lookup index ─────────────────────────────────────────────────────

/**
 * Normalize a lexicon KEY (id / display / synonym). Lighter than the query
 * normalizer — synonyms are already clean — but uses the same singularizer so a
 * normalized query lands on it.
 */
function normalizeKey(raw: string): string {
  const s = raw.toLowerCase().trim().replace(/[^a-z0-9\-\s/]/g, ' ').replace(/\s+/g, ' ').trim();
  return singularize(s);
}

const LOOKUP = new Map<string, LexiconEntry>();

function indexEntry(entry: LexiconEntry): void {
  const keys = [entry.id.replace(/-/g, ' '), entry.display, ...entry.synonyms];
  for (const k of keys) {
    const nk = normalizeKey(k);
    if (nk && !LOOKUP.has(nk)) LOOKUP.set(nk, entry);
    // Also index the descriptor-stripped form so e.g. a synonym "spring onions"
    // resolves the same way a noisy query would.
    const nf = normalizeForMatch(k);
    if (nf && !LOOKUP.has(nf)) LOOKUP.set(nf, entry);
  }
}

// ─── canonicalize ──────────────────────────────────────────────────────────────

export interface Canonical {
  id: string;
  display: string;
  category: string;
  defaultUnit?: Unit;
  densityGPerMl?: number;
  matched: boolean;
}

/**
 * Resolve a raw ingredient name to a canonical identity. Never throws; on no
 * match returns a slug-id'd, 'other'-aisle entry that preserves the token.
 */
export function canonicalize(rawName: string): Canonical {
  const display = rawName.trim();
  // Try the LIGHT key first (keeps qualifier words: "green onion" → spring-onion);
  // only then the descriptor-stripped form (rescues noisy queries like
  // "2 cloves garlic, minced" → garlic). Light-first stops "green onion"
  // collapsing to "onion" once "green" is stripped as a descriptor.
  const lightKey = normalizeKey(rawName);
  const heavyKey = normalizeForMatch(rawName);
  const hit =
    (lightKey ? LOOKUP.get(lightKey) ?? LOOKUP.get(singularize(lightKey)) : undefined) ??
    (heavyKey ? LOOKUP.get(heavyKey) ?? LOOKUP.get(singularize(heavyKey)) : undefined);
  if (hit) {
    return {
      id: hit.id,
      // Preserve what the user wrote (trimmed); the canonical id is what unifies.
      display: display || hit.display,
      category: hit.category,
      defaultUnit: hit.defaultUnit,
      densityGPerMl: hit.densityGPerMl,
      matched: true,
    };
  }

  const fallbackId = slug(heavyKey || lightKey || display);
  return {
    id: fallbackId || 'unknown',
    display: display || rawName,
    category: 'other',
    matched: false,
  };
}

/** Direct lexicon lookup by raw name (returns the entry or undefined). */
export function getIngredient(rawName: string): LexiconEntry | undefined {
  const normalized = normalizeForMatch(rawName);
  return LOOKUP.get(normalized) ?? (normalized ? LOOKUP.get(singularize(normalized)) : undefined);
}

// ─── the curated lexicon ───────────────────────────────────────────────────────

// densities (g/ml) for common dry/liquid staples; sources are typical cooking
// references and intentionally approximate.
export const LEXICON: LexiconEntry[] = [
  // ── produce ───────────────────────────────────────────────────────────────
  { id: 'onion', display: 'Onion', category: 'produce', synonyms: ['yellow onion', 'brown onion', 'white onion', 'cooking onion'], defaultUnit: 'piece' },
  { id: 'red-onion', display: 'Red onion', category: 'produce', synonyms: ['red onions'], defaultUnit: 'piece' },
  { id: 'spring-onion', display: 'Spring onion', category: 'produce', synonyms: ['scallion', 'scallions', 'green onion', 'green onions', 'spring onions', 'salad onion'], defaultUnit: 'piece' },
  { id: 'shallot', display: 'Shallot', category: 'produce', synonyms: ['shallots', 'echalion'], defaultUnit: 'piece' },
  { id: 'garlic', display: 'Garlic', category: 'produce', synonyms: ['garlic clove', 'garlic cloves', 'clove of garlic', 'garlic bulb'], defaultUnit: 'piece' },
  { id: 'leek', display: 'Leek', category: 'produce', synonyms: ['leeks'], defaultUnit: 'piece' },
  { id: 'ginger', display: 'Ginger', category: 'produce', synonyms: ['fresh ginger', 'root ginger', 'ginger root'] },
  { id: 'carrot', display: 'Carrot', category: 'produce', synonyms: ['carrots'], defaultUnit: 'piece' },
  { id: 'celery', display: 'Celery', category: 'produce', synonyms: ['celery stalk', 'celery stalks'] },
  { id: 'potato', display: 'Potato', category: 'produce', synonyms: ['potatoes', 'baking potato', 'maris piper', 'russet'], defaultUnit: 'piece' },
  { id: 'sweet-potato', display: 'Sweet potato', category: 'produce', synonyms: ['sweet potatoes', 'yam', 'yams'], defaultUnit: 'piece' },
  { id: 'tomato', display: 'Tomato', category: 'produce', synonyms: ['tomatoes', 'vine tomato', 'salad tomato'], defaultUnit: 'piece' },
  { id: 'cherry-tomato', display: 'Cherry tomato', category: 'produce', synonyms: ['cherry tomatoes'] },
  { id: 'bell-pepper', display: 'Bell pepper', category: 'produce', synonyms: ['bell peppers', 'pepper', 'peppers', 'capsicum', 'red pepper', 'green pepper', 'sweet pepper'], defaultUnit: 'piece' },
  { id: 'chilli', display: 'Chilli', category: 'produce', synonyms: ['chili', 'chillies', 'chilies', 'chile', 'fresh chilli', 'red chilli', 'green chilli', 'jalapeno', 'jalapeño'], defaultUnit: 'piece' },
  { id: 'cucumber', display: 'Cucumber', category: 'produce', synonyms: ['cucumbers'], defaultUnit: 'piece' },
  { id: 'courgette', display: 'Courgette', category: 'produce', synonyms: ['zucchini', 'zucchinis', 'courgettes'], defaultUnit: 'piece' },
  { id: 'aubergine', display: 'Aubergine', category: 'produce', synonyms: ['eggplant', 'eggplants', 'aubergines', 'brinjal'], defaultUnit: 'piece' },
  { id: 'mushroom', display: 'Mushroom', category: 'produce', synonyms: ['mushrooms', 'button mushroom', 'chestnut mushroom', 'cremini', 'portobello'] },
  { id: 'broccoli', display: 'Broccoli', category: 'produce', synonyms: ['tenderstem broccoli', 'broccolini'] },
  { id: 'cauliflower', display: 'Cauliflower', category: 'produce', synonyms: ['cauliflowers'] },
  { id: 'cabbage', display: 'Cabbage', category: 'produce', synonyms: ['white cabbage', 'green cabbage', 'savoy cabbage'] },
  { id: 'red-cabbage', display: 'Red cabbage', category: 'produce', synonyms: [] },
  { id: 'spinach', display: 'Spinach', category: 'produce', synonyms: ['baby spinach', 'fresh spinach'] },
  { id: 'kale', display: 'Kale', category: 'produce', synonyms: ['cavolo nero', 'curly kale'] },
  { id: 'lettuce', display: 'Lettuce', category: 'produce', synonyms: ['romaine', 'cos lettuce', 'iceberg', 'gem lettuce'] },
  { id: 'rocket', display: 'Rocket', category: 'produce', synonyms: ['arugula'] },
  { id: 'green-beans', display: 'Green beans', category: 'produce', synonyms: ['french beans', 'string beans', 'runner beans'] },
  { id: 'peas', display: 'Peas', category: 'produce', synonyms: ['garden peas', 'petit pois'] },
  { id: 'sweetcorn', display: 'Sweetcorn', category: 'produce', synonyms: ['corn', 'corn on the cob', 'sweet corn'] },
  { id: 'asparagus', display: 'Asparagus', category: 'produce', synonyms: [] },
  { id: 'beetroot', display: 'Beetroot', category: 'produce', synonyms: ['beet', 'beets'] },
  { id: 'butternut-squash', display: 'Butternut squash', category: 'produce', synonyms: ['squash', 'butternut'] },
  { id: 'pumpkin', display: 'Pumpkin', category: 'produce', synonyms: [] },
  { id: 'avocado', display: 'Avocado', category: 'produce', synonyms: ['avocados'], defaultUnit: 'piece' },
  { id: 'lemon', display: 'Lemon', category: 'produce', synonyms: ['lemons'], defaultUnit: 'piece' },
  { id: 'lime', display: 'Lime', category: 'produce', synonyms: ['limes'], defaultUnit: 'piece' },
  { id: 'orange', display: 'Orange', category: 'produce', synonyms: ['oranges'], defaultUnit: 'piece' },
  { id: 'apple', display: 'Apple', category: 'produce', synonyms: ['apples'], defaultUnit: 'piece' },
  { id: 'banana', display: 'Banana', category: 'produce', synonyms: ['bananas'], defaultUnit: 'piece' },
  { id: 'strawberry', display: 'Strawberry', category: 'produce', synonyms: ['strawberries'] },
  { id: 'blueberry', display: 'Blueberry', category: 'produce', synonyms: ['blueberries'] },
  { id: 'raspberry', display: 'Raspberry', category: 'produce', synonyms: ['raspberries'] },
  { id: 'grape', display: 'Grape', category: 'produce', synonyms: ['grapes'] },
  { id: 'mango', display: 'Mango', category: 'produce', synonyms: ['mangoes', 'mangos'], defaultUnit: 'piece' },
  { id: 'pineapple', display: 'Pineapple', category: 'produce', synonyms: [] },
  { id: 'pear', display: 'Pear', category: 'produce', synonyms: ['pears'], defaultUnit: 'piece' },
  { id: 'basil', display: 'Basil', category: 'produce', synonyms: ['basil leaves', 'fresh basil', 'thai basil'] },
  { id: 'parsley', display: 'Parsley', category: 'produce', synonyms: ['flat-leaf parsley', 'curly parsley', 'fresh parsley'] },
  { id: 'coriander', display: 'Coriander', category: 'produce', synonyms: ['cilantro', 'fresh coriander', 'coriander leaves'] },
  { id: 'mint', display: 'Mint', category: 'produce', synonyms: ['fresh mint', 'mint leaves'] },
  { id: 'dill', display: 'Dill', category: 'produce', synonyms: ['fresh dill'] },
  { id: 'rosemary', display: 'Rosemary', category: 'produce', synonyms: ['fresh rosemary'] },
  { id: 'thyme', display: 'Thyme', category: 'produce', synonyms: ['fresh thyme'] },
  { id: 'sage', display: 'Sage', category: 'produce', synonyms: ['fresh sage'] },
  { id: 'chive', display: 'Chives', category: 'produce', synonyms: ['chives', 'fresh chives'] },

  // ── dairy & eggs ──────────────────────────────────────────────────────────
  { id: 'milk', display: 'Milk', category: 'dairy-eggs', synonyms: ['whole milk', 'semi-skimmed milk', 'skimmed milk', 'full-fat milk'], defaultUnit: 'ml', densityGPerMl: 1.03 },
  { id: 'butter', display: 'Butter', category: 'dairy-eggs', synonyms: ['unsalted butter', 'salted butter'], defaultUnit: 'g', densityGPerMl: 0.96 },
  { id: 'egg', display: 'Egg', category: 'dairy-eggs', synonyms: ['eggs', 'large egg', 'medium egg', 'free-range egg'], defaultUnit: 'piece' },
  { id: 'cheese', display: 'Cheese', category: 'dairy-eggs', synonyms: ['cheddar', 'cheddar cheese', 'grated cheese'], defaultUnit: 'g' },
  { id: 'parmesan', display: 'Parmesan', category: 'dairy-eggs', synonyms: ['parmigiano', 'parmigiano reggiano', 'grana padano'] },
  { id: 'mozzarella', display: 'Mozzarella', category: 'dairy-eggs', synonyms: ['mozzarella cheese', 'buffalo mozzarella'] },
  { id: 'feta', display: 'Feta', category: 'dairy-eggs', synonyms: ['feta cheese'] },
  { id: 'cream-cheese', display: 'Cream cheese', category: 'dairy-eggs', synonyms: ['soft cheese', 'philadelphia'] },
  { id: 'heavy-cream', display: 'Heavy cream', category: 'dairy-eggs', synonyms: ['double cream', 'heavy whipping cream', 'whipping cream'], defaultUnit: 'ml', densityGPerMl: 0.99 },
  { id: 'single-cream', display: 'Single cream', category: 'dairy-eggs', synonyms: ['light cream', 'half and half', 'pouring cream'], defaultUnit: 'ml', densityGPerMl: 1.01 },
  { id: 'sour-cream', display: 'Sour cream', category: 'dairy-eggs', synonyms: ['soured cream', 'creme fraiche', 'crème fraîche'], densityGPerMl: 1.0 },
  { id: 'yogurt', display: 'Yogurt', category: 'dairy-eggs', synonyms: ['yoghurt', 'greek yogurt', 'greek yoghurt', 'natural yogurt', 'plain yogurt'], densityGPerMl: 1.03 },
  { id: 'mascarpone', display: 'Mascarpone', category: 'dairy-eggs', synonyms: ['mascarpone cheese'] },
  { id: 'ricotta', display: 'Ricotta', category: 'dairy-eggs', synonyms: ['ricotta cheese'] },

  // ── meat ──────────────────────────────────────────────────────────────────
  { id: 'chicken-breast', display: 'Chicken breast', category: 'meat', synonyms: ['chicken breasts', 'chicken fillet', 'chicken fillets'] },
  { id: 'chicken-thigh', display: 'Chicken thigh', category: 'meat', synonyms: ['chicken thighs'] },
  { id: 'chicken', display: 'Chicken', category: 'meat', synonyms: ['whole chicken', 'chicken pieces'] },
  { id: 'beef-mince', display: 'Beef mince', category: 'meat', synonyms: ['ground beef', 'minced beef', 'mince', 'hamburger meat'] },
  { id: 'beef-steak', display: 'Beef steak', category: 'meat', synonyms: ['steak', 'sirloin', 'ribeye', 'rib-eye', 'beef'] },
  { id: 'pork-mince', display: 'Pork mince', category: 'meat', synonyms: ['ground pork', 'minced pork'] },
  { id: 'pork-chop', display: 'Pork chop', category: 'meat', synonyms: ['pork chops', 'pork loin'] },
  { id: 'sausage', display: 'Sausage', category: 'meat', synonyms: ['sausages', 'pork sausage', 'bratwurst'] },
  { id: 'bacon', display: 'Bacon', category: 'meat', synonyms: ['streaky bacon', 'back bacon', 'bacon rashers', 'pancetta'] },
  { id: 'ham', display: 'Ham', category: 'meat', synonyms: ['cooked ham', 'gammon'] },
  { id: 'lamb', display: 'Lamb', category: 'meat', synonyms: ['lamb chops', 'leg of lamb', 'lamb mince', 'ground lamb'] },
  { id: 'turkey', display: 'Turkey', category: 'meat', synonyms: ['turkey breast', 'ground turkey', 'turkey mince'] },
  { id: 'chorizo', display: 'Chorizo', category: 'meat', synonyms: [] },

  // ── seafood ───────────────────────────────────────────────────────────────
  { id: 'salmon', display: 'Salmon', category: 'seafood', synonyms: ['salmon fillet', 'salmon fillets'] },
  { id: 'tuna', display: 'Tuna', category: 'seafood', synonyms: ['tuna steak', 'fresh tuna'] },
  { id: 'cod', display: 'Cod', category: 'seafood', synonyms: ['cod fillet', 'cod fillets'] },
  { id: 'haddock', display: 'Haddock', category: 'seafood', synonyms: ['smoked haddock'] },
  { id: 'prawn', display: 'Prawns', category: 'seafood', synonyms: ['prawns', 'shrimp', 'king prawns', 'jumbo shrimp'] },
  { id: 'white-fish', display: 'White fish', category: 'seafood', synonyms: ['fish fillet', 'fish fillets', 'sea bass', 'pollock'] },
  { id: 'crab', display: 'Crab', category: 'seafood', synonyms: ['crab meat'] },
  { id: 'mussels', display: 'Mussels', category: 'seafood', synonyms: ['mussel'] },
  { id: 'squid', display: 'Squid', category: 'seafood', synonyms: ['calamari'] },

  // ── bakery ────────────────────────────────────────────────────────────────
  { id: 'bread', display: 'Bread', category: 'bakery', synonyms: ['loaf', 'sliced bread', 'white bread', 'wholemeal bread', 'sourdough'] },
  { id: 'baguette', display: 'Baguette', category: 'bakery', synonyms: ['french bread', 'french stick'] },
  { id: 'tortilla', display: 'Tortilla', category: 'bakery', synonyms: ['tortillas', 'wraps', 'wrap', 'flour tortilla'] },
  { id: 'pita', display: 'Pita', category: 'bakery', synonyms: ['pitta', 'pitta bread', 'pita bread'] },
  { id: 'bagel', display: 'Bagel', category: 'bakery', synonyms: ['bagels'] },
  { id: 'breadcrumbs', display: 'Breadcrumbs', category: 'bakery', synonyms: ['bread crumbs', 'panko', 'panko breadcrumbs'] },
  { id: 'naan', display: 'Naan', category: 'bakery', synonyms: ['naan bread'] },
  { id: 'burger-bun', display: 'Burger bun', category: 'bakery', synonyms: ['burger buns', 'brioche bun', 'bun', 'buns'] },

  // ── dry goods ─────────────────────────────────────────────────────────────
  { id: 'flour', display: 'Plain flour', category: 'dry-goods', synonyms: ['all-purpose flour', 'all purpose flour', 'plain flour', 'white flour', 'ap flour'], defaultUnit: 'g', densityGPerMl: 0.53 },
  { id: 'self-raising-flour', display: 'Self-raising flour', category: 'dry-goods', synonyms: ['self raising flour', 'self-rising flour', 'self rising flour'], defaultUnit: 'g', densityGPerMl: 0.53 },
  { id: 'bread-flour', display: 'Bread flour', category: 'dry-goods', synonyms: ['strong flour', 'strong white flour', 'strong bread flour'], defaultUnit: 'g', densityGPerMl: 0.53 },
  { id: 'wholemeal-flour', display: 'Wholemeal flour', category: 'dry-goods', synonyms: ['whole wheat flour', 'wholewheat flour', 'whole-wheat flour'], defaultUnit: 'g', densityGPerMl: 0.55 },
  { id: 'cornflour', display: 'Cornflour', category: 'dry-goods', synonyms: ['cornstarch', 'corn starch', 'corn flour'], defaultUnit: 'g', densityGPerMl: 0.63 },
  { id: 'rice', display: 'Rice', category: 'dry-goods', synonyms: ['white rice', 'basmati rice', 'long grain rice', 'jasmine rice'], defaultUnit: 'g', densityGPerMl: 0.85 },
  { id: 'brown-rice', display: 'Brown rice', category: 'dry-goods', synonyms: ['wholegrain rice'], defaultUnit: 'g', densityGPerMl: 0.82 },
  { id: 'risotto-rice', display: 'Risotto rice', category: 'dry-goods', synonyms: ['arborio rice', 'arborio'], defaultUnit: 'g', densityGPerMl: 0.85 },
  { id: 'pasta', display: 'Pasta', category: 'dry-goods', synonyms: ['spaghetti', 'penne', 'fusilli', 'macaroni', 'tagliatelle', 'rigatoni', 'linguine', 'farfalle', 'dried pasta'], defaultUnit: 'g' },
  { id: 'noodles', display: 'Noodles', category: 'dry-goods', synonyms: ['egg noodles', 'rice noodles', 'udon', 'soba'], defaultUnit: 'g' },
  { id: 'lasagne', display: 'Lasagne sheets', category: 'dry-goods', synonyms: ['lasagna', 'lasagne', 'lasagna sheets', 'lasagne sheet'] },
  { id: 'couscous', display: 'Couscous', category: 'dry-goods', synonyms: ['cous cous'], defaultUnit: 'g', densityGPerMl: 0.72 },
  { id: 'quinoa', display: 'Quinoa', category: 'dry-goods', synonyms: [], defaultUnit: 'g', densityGPerMl: 0.85 },
  { id: 'oats', display: 'Oats', category: 'dry-goods', synonyms: ['rolled oats', 'porridge oats', 'oatmeal', 'jumbo oats'], defaultUnit: 'g', densityGPerMl: 0.41 },
  { id: 'lentils', display: 'Lentils', category: 'dry-goods', synonyms: ['red lentils', 'green lentils', 'puy lentils', 'lentil'], defaultUnit: 'g', densityGPerMl: 0.85 },
  { id: 'polenta', display: 'Polenta', category: 'dry-goods', synonyms: ['cornmeal'], defaultUnit: 'g', densityGPerMl: 0.67 },
  { id: 'bulgur', display: 'Bulgur wheat', category: 'dry-goods', synonyms: ['bulgur', 'bulghur', 'cracked wheat'], defaultUnit: 'g' },

  // ── nuts, seeds & dried fruit (dry-goods) ──────────────────────────────────
  { id: 'almonds', display: 'Almonds', category: 'dry-goods', synonyms: ['almond', 'flaked almonds', 'ground almonds', 'almond flour'] },
  { id: 'walnuts', display: 'Walnuts', category: 'dry-goods', synonyms: ['walnut'] },
  { id: 'cashews', display: 'Cashews', category: 'dry-goods', synonyms: ['cashew', 'cashew nuts'] },
  { id: 'peanuts', display: 'Peanuts', category: 'dry-goods', synonyms: ['peanut'] },
  { id: 'pine-nuts', display: 'Pine nuts', category: 'dry-goods', synonyms: ['pine nut', 'pignoli'] },
  { id: 'pistachios', display: 'Pistachios', category: 'dry-goods', synonyms: ['pistachio'] },
  { id: 'sesame-seeds', display: 'Sesame seeds', category: 'dry-goods', synonyms: ['sesame seed', 'sesame'] },
  { id: 'sunflower-seeds', display: 'Sunflower seeds', category: 'dry-goods', synonyms: ['sunflower seed'] },
  { id: 'pumpkin-seeds', display: 'Pumpkin seeds', category: 'dry-goods', synonyms: ['pepitas', 'pumpkin seed'] },
  { id: 'chia-seeds', display: 'Chia seeds', category: 'dry-goods', synonyms: ['chia seed', 'chia'] },
  { id: 'raisins', display: 'Raisins', category: 'dry-goods', synonyms: ['raisin', 'sultanas', 'sultana'] },
  { id: 'dates', display: 'Dates', category: 'dry-goods', synonyms: ['date', 'medjool dates'] },
  { id: 'dried-apricots', display: 'Dried apricots', category: 'dry-goods', synonyms: ['dried apricot', 'apricots'] },
  { id: 'desiccated-coconut', display: 'Desiccated coconut', category: 'dry-goods', synonyms: ['shredded coconut', 'coconut flakes'] },

  // ── spices & seasoning ─────────────────────────────────────────────────────
  { id: 'salt', display: 'Salt', category: 'spices', synonyms: ['sea salt', 'table salt', 'kosher salt', 'flaky salt', 'fine salt'], defaultUnit: 'tsp', densityGPerMl: 1.2 },
  { id: 'black-pepper', display: 'Black pepper', category: 'spices', synonyms: ['pepper', 'ground black pepper', 'peppercorns', 'cracked pepper'], defaultUnit: 'tsp' },
  { id: 'cumin', display: 'Cumin', category: 'spices', synonyms: ['ground cumin', 'cumin seeds'], defaultUnit: 'tsp' },
  { id: 'coriander-seed', display: 'Coriander seeds', category: 'spices', synonyms: ['ground coriander', 'coriander powder'], defaultUnit: 'tsp' },
  { id: 'paprika', display: 'Paprika', category: 'spices', synonyms: ['smoked paprika', 'sweet paprika'], defaultUnit: 'tsp' },
  { id: 'turmeric', display: 'Turmeric', category: 'spices', synonyms: ['ground turmeric'], defaultUnit: 'tsp' },
  { id: 'cinnamon', display: 'Cinnamon', category: 'spices', synonyms: ['ground cinnamon', 'cinnamon stick', 'cinnamon sticks'], defaultUnit: 'tsp' },
  { id: 'nutmeg', display: 'Nutmeg', category: 'spices', synonyms: ['ground nutmeg', 'grated nutmeg'], defaultUnit: 'tsp' },
  { id: 'ginger-ground', display: 'Ground ginger', category: 'spices', synonyms: ['ginger powder'], defaultUnit: 'tsp' },
  { id: 'chilli-powder', display: 'Chilli powder', category: 'spices', synonyms: ['chili powder', 'cayenne', 'cayenne pepper', 'red pepper flakes', 'chilli flakes', 'chili flakes'], defaultUnit: 'tsp' },
  { id: 'curry-powder', display: 'Curry powder', category: 'spices', synonyms: ['madras curry powder'], defaultUnit: 'tsp' },
  { id: 'garam-masala', display: 'Garam masala', category: 'spices', synonyms: [], defaultUnit: 'tsp' },
  { id: 'oregano', display: 'Oregano', category: 'spices', synonyms: ['dried oregano'], defaultUnit: 'tsp' },
  { id: 'mixed-herbs', display: 'Mixed herbs', category: 'spices', synonyms: ['italian herbs', 'herbs de provence', 'dried mixed herbs'], defaultUnit: 'tsp' },
  { id: 'bay-leaf', display: 'Bay leaves', category: 'spices', synonyms: ['bay leaf', 'bay leaves'] },
  { id: 'cardamom', display: 'Cardamom', category: 'spices', synonyms: ['cardamom pods', 'ground cardamom'], defaultUnit: 'tsp' },
  { id: 'cloves-spice', display: 'Cloves', category: 'spices', synonyms: ['ground cloves', 'whole cloves'], defaultUnit: 'tsp' },
  { id: 'fennel-seed', display: 'Fennel seeds', category: 'spices', synonyms: ['fennel seed'], defaultUnit: 'tsp' },
  { id: 'mustard-seed', display: 'Mustard seeds', category: 'spices', synonyms: ['mustard seed', 'black mustard seeds'], defaultUnit: 'tsp' },
  { id: 'vanilla', display: 'Vanilla', category: 'spices', synonyms: ['vanilla extract', 'vanilla essence', 'vanilla pod', 'vanilla bean', 'vanilla paste'], defaultUnit: 'tsp' },
  { id: 'stock-cube', display: 'Stock cube', category: 'spices', synonyms: ['stock cubes', 'bouillon', 'bouillon cube', 'oxo cube'] },

  // ── canned & jarred ────────────────────────────────────────────────────────
  { id: 'chopped-tomatoes', display: 'Chopped tomatoes', category: 'canned', synonyms: ['canned tomatoes', 'tinned tomatoes', 'plum tomatoes', 'crushed tomatoes', 'diced tomatoes'] },
  { id: 'tomato-puree', display: 'Tomato purée', category: 'canned', synonyms: ['tomato puree', 'tomato paste', 'passata'] },
  { id: 'chickpeas', display: 'Chickpeas', category: 'canned', synonyms: ['chickpea', 'garbanzo', 'garbanzos', 'garbanzo beans'] },
  { id: 'kidney-beans', display: 'Kidney beans', category: 'canned', synonyms: ['red kidney beans', 'kidney bean'] },
  { id: 'black-beans', display: 'Black beans', category: 'canned', synonyms: ['black bean'] },
  { id: 'cannellini-beans', display: 'Cannellini beans', category: 'canned', synonyms: ['white beans', 'butter beans', 'haricot beans'] },
  { id: 'baked-beans', display: 'Baked beans', category: 'canned', synonyms: [] },
  { id: 'coconut-milk', display: 'Coconut milk', category: 'canned', synonyms: ['coconut cream', 'tinned coconut milk'], defaultUnit: 'ml', densityGPerMl: 0.97 },
  { id: 'sweetcorn-canned', display: 'Canned sweetcorn', category: 'canned', synonyms: ['tinned sweetcorn', 'canned corn'] },
  { id: 'tuna-canned', display: 'Canned tuna', category: 'canned', synonyms: ['tinned tuna', 'tuna in oil', 'tuna in brine'] },
  { id: 'olives', display: 'Olives', category: 'canned', synonyms: ['olive', 'black olives', 'green olives', 'kalamata olives'] },
  { id: 'capers', display: 'Capers', category: 'canned', synonyms: ['caper'] },
  { id: 'anchovies', display: 'Anchovies', category: 'canned', synonyms: ['anchovy', 'anchovy fillets'] },
  { id: 'stock', display: 'Stock', category: 'canned', synonyms: ['chicken stock', 'vegetable stock', 'beef stock', 'broth', 'chicken broth', 'vegetable broth'], defaultUnit: 'ml', densityGPerMl: 1.0 },

  // ── condiments & oils ──────────────────────────────────────────────────────
  { id: 'olive-oil', display: 'Olive oil', category: 'condiments', synonyms: ['extra virgin olive oil', 'extra-virgin olive oil', 'evoo'], defaultUnit: 'ml', densityGPerMl: 0.91 },
  { id: 'vegetable-oil', display: 'Vegetable oil', category: 'condiments', synonyms: ['sunflower oil', 'rapeseed oil', 'canola oil', 'cooking oil', 'oil'], defaultUnit: 'ml', densityGPerMl: 0.92 },
  { id: 'sesame-oil', display: 'Sesame oil', category: 'condiments', synonyms: ['toasted sesame oil'], defaultUnit: 'ml', densityGPerMl: 0.92 },
  { id: 'coconut-oil', display: 'Coconut oil', category: 'condiments', synonyms: [], defaultUnit: 'g', densityGPerMl: 0.92 },
  { id: 'soy-sauce', display: 'Soy sauce', category: 'condiments', synonyms: ['light soy sauce', 'dark soy sauce', 'tamari'], defaultUnit: 'tbsp', densityGPerMl: 1.15 },
  { id: 'vinegar', display: 'Vinegar', category: 'condiments', synonyms: ['white vinegar', 'white wine vinegar', 'red wine vinegar', 'cider vinegar', 'apple cider vinegar', 'rice vinegar'], defaultUnit: 'tbsp', densityGPerMl: 1.01 },
  { id: 'balsamic-vinegar', display: 'Balsamic vinegar', category: 'condiments', synonyms: ['balsamic'], defaultUnit: 'tbsp', densityGPerMl: 1.05 },
  { id: 'ketchup', display: 'Ketchup', category: 'condiments', synonyms: ['tomato ketchup', 'tomato sauce'] },
  { id: 'mayonnaise', display: 'Mayonnaise', category: 'condiments', synonyms: ['mayo'] },
  { id: 'mustard', display: 'Mustard', category: 'condiments', synonyms: ['dijon mustard', 'dijon', 'wholegrain mustard', 'english mustard'], defaultUnit: 'tsp' },
  { id: 'honey', display: 'Honey', category: 'condiments', synonyms: ['runny honey', 'clear honey'], defaultUnit: 'tbsp', densityGPerMl: 1.42 },
  { id: 'maple-syrup', display: 'Maple syrup', category: 'condiments', synonyms: ['pure maple syrup'], defaultUnit: 'tbsp', densityGPerMl: 1.37 },
  { id: 'peanut-butter', display: 'Peanut butter', category: 'condiments', synonyms: ['smooth peanut butter', 'crunchy peanut butter'] },
  { id: 'tahini', display: 'Tahini', category: 'condiments', synonyms: ['sesame paste'] },
  { id: 'worcestershire-sauce', display: 'Worcestershire sauce', category: 'condiments', synonyms: ['worcester sauce'] },
  { id: 'fish-sauce', display: 'Fish sauce', category: 'condiments', synonyms: ['nam pla'] },
  { id: 'hot-sauce', display: 'Hot sauce', category: 'condiments', synonyms: ['tabasco', 'sriracha', 'chilli sauce'] },
  { id: 'pesto', display: 'Pesto', category: 'condiments', synonyms: ['green pesto', 'red pesto', 'basil pesto'] },
  { id: 'curry-paste', display: 'Curry paste', category: 'condiments', synonyms: ['thai curry paste', 'red curry paste', 'green curry paste'] },
  { id: 'jam', display: 'Jam', category: 'condiments', synonyms: ['jelly', 'preserve', 'marmalade', 'fruit jam'] },

  // ── baking ─────────────────────────────────────────────────────────────────
  { id: 'sugar', display: 'Sugar', category: 'baking', synonyms: ['caster sugar', 'granulated sugar', 'white sugar', 'superfine sugar'], defaultUnit: 'g', densityGPerMl: 0.85 },
  { id: 'brown-sugar', display: 'Brown sugar', category: 'baking', synonyms: ['light brown sugar', 'dark brown sugar', 'muscovado', 'muscovado sugar', 'demerara'], defaultUnit: 'g', densityGPerMl: 0.93 },
  { id: 'icing-sugar', display: 'Icing sugar', category: 'baking', synonyms: ['confectioners sugar', "confectioners' sugar", 'powdered sugar'], defaultUnit: 'g', densityGPerMl: 0.56 },
  { id: 'baking-powder', display: 'Baking powder', category: 'baking', synonyms: [], defaultUnit: 'tsp', densityGPerMl: 0.9 },
  { id: 'bicarbonate-of-soda', display: 'Bicarbonate of soda', category: 'baking', synonyms: ['baking soda', 'bicarb', 'sodium bicarbonate'], defaultUnit: 'tsp', densityGPerMl: 0.9 },
  { id: 'yeast', display: 'Yeast', category: 'baking', synonyms: ['dried yeast', 'instant yeast', 'active dry yeast', 'fast-action yeast', 'fresh yeast'], defaultUnit: 'g' },
  { id: 'cocoa-powder', display: 'Cocoa powder', category: 'baking', synonyms: ['cocoa', 'unsweetened cocoa', 'cacao powder'], defaultUnit: 'g', densityGPerMl: 0.51 },
  { id: 'chocolate', display: 'Chocolate', category: 'baking', synonyms: ['dark chocolate', 'milk chocolate', 'chocolate chips', 'chocolate chip', 'cooking chocolate'], defaultUnit: 'g' },
  { id: 'golden-syrup', display: 'Golden syrup', category: 'baking', synonyms: ['corn syrup', 'light corn syrup'], defaultUnit: 'tbsp', densityGPerMl: 1.43 },
  { id: 'condensed-milk', display: 'Condensed milk', category: 'baking', synonyms: ['sweetened condensed milk'], densityGPerMl: 1.29 },
  { id: 'evaporated-milk', display: 'Evaporated milk', category: 'baking', synonyms: [], densityGPerMl: 1.07 },
  { id: 'gelatine', display: 'Gelatine', category: 'baking', synonyms: ['gelatin', 'gelatine leaves', 'gelatin sheets'] },
  { id: 'food-colouring', display: 'Food colouring', category: 'baking', synonyms: ['food coloring', 'gel colouring'] },

  // ── frozen ─────────────────────────────────────────────────────────────────
  { id: 'frozen-peas', display: 'Frozen peas', category: 'frozen', synonyms: [] },
  { id: 'frozen-berries', display: 'Frozen berries', category: 'frozen', synonyms: ['frozen fruit', 'mixed frozen berries'] },
  { id: 'ice-cream', display: 'Ice cream', category: 'frozen', synonyms: ['vanilla ice cream'] },
  { id: 'puff-pastry', display: 'Puff pastry', category: 'frozen', synonyms: ['puff pastry sheet', 'ready-rolled puff pastry'] },
  { id: 'shortcrust-pastry', display: 'Shortcrust pastry', category: 'frozen', synonyms: ['short crust pastry', 'pie crust', 'pastry'] },
  { id: 'filo-pastry', display: 'Filo pastry', category: 'frozen', synonyms: ['phyllo', 'phyllo pastry', 'filo'] },
  { id: 'frozen-spinach', display: 'Frozen spinach', category: 'frozen', synonyms: [] },

  // ── beverages ──────────────────────────────────────────────────────────────
  { id: 'water', display: 'Water', category: 'beverages', synonyms: ['cold water', 'boiling water', 'warm water'], defaultUnit: 'ml', densityGPerMl: 1.0 },
  { id: 'white-wine', display: 'White wine', category: 'beverages', synonyms: ['dry white wine'], defaultUnit: 'ml', densityGPerMl: 0.99 },
  { id: 'red-wine', display: 'Red wine', category: 'beverages', synonyms: ['dry red wine'], defaultUnit: 'ml', densityGPerMl: 0.99 },
  { id: 'beer', display: 'Beer', category: 'beverages', synonyms: ['lager', 'ale'], defaultUnit: 'ml', densityGPerMl: 1.0 },
  { id: 'orange-juice', display: 'Orange juice', category: 'beverages', synonyms: ['oj'], defaultUnit: 'ml', densityGPerMl: 1.05 },
  { id: 'coffee', display: 'Coffee', category: 'beverages', synonyms: ['instant coffee', 'ground coffee', 'espresso'] },
  { id: 'tea', display: 'Tea', category: 'beverages', synonyms: ['tea bag', 'tea bags', 'black tea'] },
  { id: 'apple-juice', display: 'Apple juice', category: 'beverages', synonyms: [], defaultUnit: 'ml', densityGPerMl: 1.05 },
  { id: 'almond-milk', display: 'Almond milk', category: 'beverages', synonyms: ['oat milk', 'soy milk', 'plant milk', 'dairy-free milk'], defaultUnit: 'ml', densityGPerMl: 1.0 },

  // ── other / tofu etc. ──────────────────────────────────────────────────────
  { id: 'tofu', display: 'Tofu', category: 'other', synonyms: ['firm tofu', 'silken tofu', 'beancurd'] },
  { id: 'halloumi', display: 'Halloumi', category: 'dairy-eggs', synonyms: ['halloumi cheese'] },
  { id: 'gnocchi', display: 'Gnocchi', category: 'dry-goods', synonyms: [] },
];

// Build the lookup index once at module load (deterministic, order-stable).
for (const entry of LEXICON) {
  indexEntry(entry);
}
