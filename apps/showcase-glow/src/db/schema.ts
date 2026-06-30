/**
 * Local-DB schema for Glow.
 *
 * Everything a person logs about their skin lives on their device — in
 * wa-sqlite + OPFS via @shippie/local-db in the container, or an in-memory
 * fallback when run standalone (see runtime.ts). Nothing leaves the device
 * unless the user explicitly triggers an export or an opt-in AI action.
 *
 * Nine tables, mirroring the manifest data_schemas:
 *   skin_profile     — singleton skin-type + concerns + sensitivity notes
 *   goals            — selected, ranked skin goals
 *   products         — the shelf
 *   routine_steps    — ordered AM/PM routine entries
 *   scan_results     — parsed ingredient scans + verdicts
 *   checkins         — weekly skin check-ins
 *   progress_photos  — photo metadata + local file keys
 *   derm_exports     — derm-prep export metadata
 *   prefs            — singleton: AI consent, onboarding, settings
 */
import type { LocalDbSchema } from '@shippie/local-runtime-contract';

export const SKIN_PROFILE_TABLE = 'skin_profile';
export const GOALS_TABLE = 'goals';
export const PRODUCTS_TABLE = 'products';
export const ROUTINE_STEPS_TABLE = 'routine_steps';
export const SCAN_RESULTS_TABLE = 'scan_results';
export const CHECKINS_TABLE = 'checkins';
export const PROGRESS_PHOTOS_TABLE = 'progress_photos';
export const DERM_EXPORTS_TABLE = 'derm_exports';
export const PREFS_TABLE = 'prefs';

export const PROFILE_SINGLETON_ID = 'singleton';
export const PREFS_SINGLETON_ID = 'singleton';

// ── Skin type ──────────────────────────────────────────────────────────────
export const SKIN_TYPES = ['normal', 'oily', 'dry', 'combination'] as const;
export type SkinType = (typeof SKIN_TYPES)[number];
export const SKIN_TYPE_LABELS: Record<SkinType, string> = {
  normal: 'Normal',
  oily: 'Oily',
  dry: 'Dry',
  combination: 'Combination',
};
export const SKIN_TYPE_BLURBS: Record<SkinType, string> = {
  normal: 'Balanced, minimal concerns',
  oily: 'Shine, enlarged pores',
  dry: 'Tightness, flakiness',
  combination: 'Mixed zones, T-zone',
};

// ── Concerns ───────────────────────────────────────────────────────────────
export const CONCERNS = [
  'acne',
  'redness',
  'sensitivity',
  'pigmentation',
  'texture',
  'fine-lines',
  'barrier',
  'dehydration',
] as const;
export type Concern = (typeof CONCERNS)[number];
export const CONCERN_LABELS: Record<Concern, string> = {
  acne: 'Acne',
  redness: 'Redness',
  sensitivity: 'Sensitivity',
  pigmentation: 'Pigmentation',
  texture: 'Texture',
  'fine-lines': 'Fine lines',
  barrier: 'Barrier',
  dehydration: 'Dehydration',
};

// ── Goals ──────────────────────────────────────────────────────────────────
export const GOALS = [
  'barrier-repair',
  'even-tone',
  'acne-control',
  'hydration',
  'calm-redness',
  'texture',
  'anti-ageing',
] as const;
export type GoalKey = (typeof GOALS)[number];
export const GOAL_LABELS: Record<GoalKey, string> = {
  'barrier-repair': 'Barrier repair',
  'even-tone': 'Even tone',
  'acne-control': 'Acne control',
  hydration: 'Hydration',
  'calm-redness': 'Calm redness',
  texture: 'Texture',
  'anti-ageing': 'Anti-ageing',
};
export const GOAL_BLURBS: Record<GoalKey, string> = {
  'barrier-repair': "Strengthen the skin's protective layer",
  'even-tone': 'Reduce hyperpigmentation and discolouration',
  'acne-control': 'Manage breakouts and prevent scarring',
  hydration: 'Improve moisture retention and softness',
  'calm-redness': 'Soothe reactivity and visible redness',
  texture: 'Smooth roughness and refine pores',
  'anti-ageing': 'Target fine lines and loss of firmness',
};
export const MAX_GOALS = 3;

// ── Product categories ───────────────────────────────────────────────────────
export const PRODUCT_CATEGORIES = [
  'cleanser',
  'exfoliant',
  'toner',
  'essence',
  'serum',
  'treatment',
  'moisturiser',
  'eye-cream',
  'oil',
  'mask',
  'sunscreen',
] as const;
export type ProductCategory = (typeof PRODUCT_CATEGORIES)[number];
export const PRODUCT_CATEGORY_LABELS: Record<ProductCategory, string> = {
  cleanser: 'Cleanser',
  exfoliant: 'Exfoliant',
  toner: 'Toner',
  essence: 'Essence',
  serum: 'Serum',
  treatment: 'Treatment',
  moisturiser: 'Moisturiser',
  'eye-cream': 'Eye cream',
  oil: 'Oil',
  mask: 'Mask',
  sunscreen: 'Sunscreen',
};

export type ProductStatus = 'active' | 'archived' | 'retired';
export type Efficacy = 'helping' | 'neutral' | 'poor';
export const EFFICACY_LABELS: Record<Efficacy, string> = {
  helping: 'Helping',
  neutral: 'No change',
  poor: "Didn't work for me",
};
export type TimeOfDay = 'am' | 'pm' | 'both';
export const TIME_OF_DAY_LABELS: Record<TimeOfDay, string> = {
  am: 'AM',
  pm: 'PM',
  both: 'AM/PM',
};

// ── Verdict ──────────────────────────────────────────────────────────────────
export type Verdict = 'good' | 'caution' | 'avoid';
export const VERDICT_LABELS: Record<Verdict, string> = {
  good: 'Good for your skin',
  caution: 'Caution — review before adding',
  avoid: 'Avoid for now',
};

// ── Table schemas ────────────────────────────────────────────────────────────
export const skinProfileSchema: LocalDbSchema = {
  id: 'text primary key',
  skin_type: 'text',
  concerns_json: 'text',
  sensitivity_notes: 'text',
  onboarded_at: 'datetime',
  created_at: 'datetime',
};

export const goalsSchema: LocalDbSchema = {
  id: 'text primary key',
  key: 'text not null',
  rank: 'integer',
  created_at: 'datetime',
};

export const productsSchema: LocalDbSchema = {
  id: 'text primary key',
  name: 'text not null',
  brand: 'text',
  category: 'text',
  ingredients_json: 'text',
  actives_json: 'text',
  concerns_json: 'text',
  opened_at: 'text',
  expiry_months: 'integer',
  status: 'text',
  efficacy: 'text',
  retired_reason: 'text',
  notes: 'text',
  created_at: 'datetime',
};

export const routineStepsSchema: LocalDbSchema = {
  id: 'text primary key',
  product_id: 'text',
  name: 'text not null',
  category: 'text',
  actives_json: 'text',
  time_of_day: 'text',
  sort_order: 'integer',
  created_at: 'datetime',
};

export const scanResultsSchema: LocalDbSchema = {
  id: 'text primary key',
  product_name: 'text',
  brand: 'text',
  raw_ingredients: 'text',
  ingredients_json: 'text',
  actives_json: 'text',
  flags_json: 'text',
  verdict: 'text',
  source: 'text',
  created_at: 'datetime',
};

export const checkinsSchema: LocalDbSchema = {
  id: 'text primary key',
  date: 'text not null',
  week: 'integer',
  redness: 'integer',
  texture: 'integer',
  hydration: 'integer',
  breakouts: 'integer',
  sensitivity: 'integer',
  tags_json: 'text',
  note: 'text',
  created_at: 'datetime',
};

export const progressPhotosSchema: LocalDbSchema = {
  id: 'text primary key',
  date: 'text not null',
  week: 'integer',
  file_key: 'text',
  caption: 'text',
  created_at: 'datetime',
};

export const dermExportsSchema: LocalDbSchema = {
  id: 'text primary key',
  created_at: 'datetime',
  range_weeks: 'integer',
  summary: 'text',
};

export const prefsSchema: LocalDbSchema = {
  id: 'text primary key',
  ai_consent: 'integer',
  onboarding_complete: 'integer',
  last_checkin_week: 'integer',
  settings_json: 'text',
};

// ── Row types ────────────────────────────────────────────────────────────────
export interface SkinProfile {
  id: string;
  skin_type?: SkinType | null;
  concerns_json?: string | null;
  sensitivity_notes?: string | null;
  onboarded_at?: string | null;
  created_at?: string;
}

export interface SkinProfileView {
  skinType: SkinType | null;
  concerns: Concern[];
  sensitivityNotes: string;
}

export interface Goal {
  id: string;
  key: string;
  rank?: number | null;
  created_at?: string;
}

export interface Product {
  id: string;
  name: string;
  brand?: string | null;
  category?: ProductCategory | null;
  ingredients_json?: string | null;
  actives_json?: string | null;
  concerns_json?: string | null;
  opened_at?: string | null;
  expiry_months?: number | null;
  status?: ProductStatus | null;
  efficacy?: Efficacy | null;
  retired_reason?: string | null;
  notes?: string | null;
  created_at?: string;
}

export interface RoutineStep {
  id: string;
  product_id?: string | null;
  name: string;
  category?: ProductCategory | null;
  actives_json?: string | null;
  time_of_day?: TimeOfDay | null;
  sort_order?: number | null;
  created_at?: string;
}

export interface ScanResult {
  id: string;
  product_name?: string | null;
  brand?: string | null;
  raw_ingredients?: string | null;
  ingredients_json?: string | null;
  actives_json?: string | null;
  flags_json?: string | null;
  verdict?: Verdict | null;
  source?: string | null;
  created_at?: string;
}

export interface Checkin {
  id: string;
  date: string;
  week?: number | null;
  /** 1–5 reads (1 worst, 5 best) for comfort-oriented signals. */
  redness?: number | null;
  texture?: number | null;
  hydration?: number | null;
  breakouts?: number | null;
  sensitivity?: number | null;
  tags_json?: string | null;
  note?: string | null;
  created_at?: string;
}

export interface ProgressPhoto {
  id: string;
  date: string;
  week?: number | null;
  file_key?: string | null;
  caption?: string | null;
  created_at?: string;
}

export interface DermExport {
  id: string;
  created_at?: string;
  range_weeks?: number | null;
  summary?: string | null;
}

export interface Prefs {
  id: string;
  ai_consent?: number | null;
  onboarding_complete?: number | null;
  last_checkin_week?: number | null;
  settings_json?: string | null;
}

/** An item the user wants to avoid — a specific ingredient, a whole family, or free text. */
export interface AvoidItem {
  kind: 'ingredient' | 'family' | 'custom';
  value: string;
  label: string;
  reason?: string;
}

export interface PrefsView {
  aiConsent: boolean;
  onboardingComplete: boolean;
  lastCheckinWeek: number;
  avoid: AvoidItem[];
}

/** Check-in metric keys used by the progress trend + letter engines. */
export const CHECKIN_METRICS = ['redness', 'texture', 'hydration', 'breakouts', 'sensitivity'] as const;
export type CheckinMetric = (typeof CHECKIN_METRICS)[number];
export const CHECKIN_METRIC_LABELS: Record<CheckinMetric, string> = {
  redness: 'Redness',
  texture: 'Texture',
  hydration: 'Hydration',
  breakouts: 'Breakouts',
  sensitivity: 'Sensitivity',
};

/** Optional context tags on a check-in (sleep/stress are also intent-consumed). */
export const CHECKIN_TAGS = ['poor-sleep', 'high-stress', 'travel', 'hormonal', 'new-product', 'sun-exposure'] as const;
export type CheckinTag = (typeof CHECKIN_TAGS)[number];
export const CHECKIN_TAG_LABELS: Record<CheckinTag, string> = {
  'poor-sleep': 'Poor sleep',
  'high-stress': 'High stress',
  travel: 'Travel',
  hormonal: 'Hormonal',
  'new-product': 'New product',
  'sun-exposure': 'Sun exposure',
};
