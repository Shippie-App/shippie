// Ferment — batch templates. Mirrors the prototype `rWizTpls` options and
// builds a fully-formed FermentationBatch (stages + interventions) from a
// template + user inputs, anchored to an injected `now`.

import type {
  FermentationBatch,
  FermentationCategory,
  FermentationStage,
  FermentationIntervention,
} from './types.ts';
import { newId } from './store.ts';

interface TemplateStage {
  name: string;
  type: FermentationStage['type'];
  durationH: number;
}
interface TemplateIv {
  name: string;
  /** Hours after batch start. */
  atH: number;
  icon: string;
}

export interface FermentationTemplate {
  id: string;
  category: FermentationCategory;
  categoryLabel: string;
  name: string;
  description: string;
  defaultFormula?: Record<string, string | number>;
  stages: TemplateStage[];
  interventions: TemplateIv[];
}

// Stage chains tuned to read like the seed batches. Interventions sit at
// stage boundaries. Times are nominal at the reference room temperature.
const BLANK_STAGES: TemplateStage[] = [
  { name: 'Mix', type: 'active', durationH: 1 },
  { name: 'Ferment', type: 'rest', durationH: 12 },
  { name: 'Finish', type: 'active', durationH: 1 },
];

export const TEMPLATES: FermentationTemplate[] = [
  // ── Bread ──
  {
    id: 'country-sourdough',
    category: 'bread',
    categoryLabel: 'Bread',
    name: 'Country Sourdough',
    description: '75% hydration · 20% levain',
    stages: [
      { name: 'Autolyse', type: 'rest', durationH: 1 },
      { name: 'Mix', type: 'active', durationH: 0.5 },
      { name: 'Bulk Ferment', type: 'active', durationH: 5 },
      { name: 'Shape', type: 'active', durationH: 0.5 },
      { name: 'Cold Proof', type: 'cold', durationH: 14 },
      { name: 'Bake', type: 'active', durationH: 1 },
    ],
    interventions: [
      { name: 'Fold 1', atH: 2.5, icon: 'fold' },
      { name: 'Fold 2', atH: 4, icon: 'fold' },
      { name: 'Fold 3', atH: 5.5, icon: 'fold' },
      { name: 'Score & Bake', atH: 21, icon: 'flame' },
    ],
  },
  {
    id: 'wholewheat-miche',
    category: 'bread',
    categoryLabel: 'Bread',
    name: 'Whole Wheat Miche',
    description: '80% · extended bulk',
    stages: [
      { name: 'Autolyse', type: 'rest', durationH: 1.5 },
      { name: 'Mix', type: 'active', durationH: 0.5 },
      { name: 'Bulk Ferment', type: 'active', durationH: 6 },
      { name: 'Shape', type: 'active', durationH: 0.5 },
      { name: 'Cold Proof', type: 'cold', durationH: 16 },
      { name: 'Bake', type: 'active', durationH: 1.25 },
    ],
    interventions: [
      { name: 'Fold 1', atH: 3, icon: 'fold' },
      { name: 'Fold 2', atH: 4.5, icon: 'fold' },
      { name: 'Score & Bake', atH: 24, icon: 'flame' },
    ],
  },
  {
    id: 'baguette-poolish',
    category: 'bread',
    categoryLabel: 'Bread',
    name: 'Baguette Poolish',
    description: 'Overnight poolish · 65%',
    defaultFormula: { preferment: 'poolish', hydration: 65 },
    stages: [
      { name: 'Poolish', type: 'rest', durationH: 12 },
      { name: 'Mix', type: 'active', durationH: 0.5 },
      { name: 'Bulk Ferment', type: 'active', durationH: 2 },
      { name: 'Shape', type: 'active', durationH: 0.5 },
      { name: 'Final Proof', type: 'rest', durationH: 1 },
      { name: 'Bake', type: 'active', durationH: 0.5 },
    ],
    interventions: [
      { name: 'Pre-shape', atH: 14.5, icon: 'fold' },
      { name: 'Score & Bake', atH: 16, icon: 'flame' },
    ],
  },
  // ── Pizza ──
  {
    id: 'biga-pizza',
    category: 'pizza',
    categoryLabel: 'Pizza',
    name: 'Biga Pizza Dough',
    description: 'Biga preferment · airy rim · 68%',
    defaultFormula: { preferment: 'biga', hydration: 68, salt: 2.8, yeast: 0.1 },
    stages: [
      { name: 'Biga Preferment', type: 'rest', durationH: 16 },
      { name: 'Final Mix', type: 'active', durationH: 0.5 },
      { name: 'Room Ferment', type: 'active', durationH: 3 },
      { name: 'Ball Dough', type: 'active', durationH: 0.5 },
      { name: 'Final Proof', type: 'rest', durationH: 3 },
      { name: 'Bake', type: 'active', durationH: 0.5 },
    ],
    interventions: [
      { name: 'Mix final dough', atH: 16, icon: 'fold' },
      { name: 'Ball dough', atH: 19.5, icon: 'fold' },
      { name: 'Bake', atH: 23, icon: 'flame' },
    ],
  },
  {
    id: '72h-napoletana',
    category: 'pizza',
    categoryLabel: 'Pizza',
    name: '72h Napoletana',
    description: '68% · 0.1% dry yeast · 3-day cold',
    defaultFormula: { preferment: 'direct', hydration: 68, salt: 2.8, yeast: 0.1 },
    stages: [
      { name: 'Mix', type: 'active', durationH: 1 },
      { name: 'Room Start', type: 'active', durationH: 2 },
      { name: 'Cold Ferment', type: 'cold', durationH: 72 },
      { name: 'Ball Dough', type: 'active', durationH: 0.5 },
      { name: 'Final Proof', type: 'active', durationH: 2 },
      { name: 'Bake', type: 'active', durationH: 0.5 },
    ],
    interventions: [
      { name: 'Ball dough', atH: 75, icon: 'fold' },
      { name: 'Bake', atH: 77.5, icon: 'flame' },
    ],
  },
  {
    id: '24h-same-day',
    category: 'pizza',
    categoryLabel: 'Pizza',
    name: '24h Same Day',
    description: 'Quick room proof · 65%',
    defaultFormula: { preferment: 'direct', hydration: 65, salt: 2.6, yeast: 0.2 },
    stages: [
      { name: 'Mix', type: 'active', durationH: 0.5 },
      { name: 'Bulk Ferment', type: 'active', durationH: 6 },
      { name: 'Ball Dough', type: 'active', durationH: 0.5 },
      { name: 'Final Proof', type: 'rest', durationH: 4 },
      { name: 'Bake', type: 'active', durationH: 0.5 },
    ],
    interventions: [
      { name: 'Ball dough', atH: 6.5, icon: 'fold' },
      { name: 'Bake', atH: 11, icon: 'flame' },
    ],
  },
  // ── Beer / Cider ──
  {
    id: 'american-pale-ale',
    category: 'beer',
    categoryLabel: 'Beer',
    name: 'American Pale Ale',
    description: 'OG 1.048–1.055 · S-05',
    stages: [
      { name: 'Pitch Yeast', type: 'active', durationH: 1 },
      { name: 'Primary Fermentation', type: 'active', durationH: 95 },
      { name: 'Diacetyl Rest', type: 'rest', durationH: 48 },
      { name: 'Cold Crash', type: 'cold', durationH: 48 },
      { name: 'Bottle / Keg', type: 'active', durationH: 2 },
    ],
    interventions: [
      { name: 'Gravity check', atH: 96, icon: 'flask' },
      { name: 'Cold crash', atH: 144, icon: 'snowflake' },
      { name: 'Bottle / Keg', atH: 192, icon: 'flask' },
    ],
  },
  {
    id: 'british-bitter',
    category: 'beer',
    categoryLabel: 'Beer',
    name: 'British Bitter',
    description: 'OG 1.036–1.042 · Nottingham',
    stages: [
      { name: 'Pitch Yeast', type: 'active', durationH: 1 },
      { name: 'Primary Fermentation', type: 'active', durationH: 72 },
      { name: 'Diacetyl Rest', type: 'rest', durationH: 36 },
      { name: 'Cold Crash', type: 'cold', durationH: 36 },
      { name: 'Bottle / Keg', type: 'active', durationH: 2 },
    ],
    interventions: [
      { name: 'Gravity check', atH: 73, icon: 'flask' },
      { name: 'Bottle / Keg', atH: 145, icon: 'flask' },
    ],
  },
  {
    id: 'dry-cider',
    category: 'beer',
    categoryLabel: 'Cider',
    name: 'Dry Cider',
    description: 'SG 1.050 · Champagne yeast',
    stages: [
      { name: 'Pitch Yeast', type: 'active', durationH: 1 },
      { name: 'Primary Fermentation', type: 'active', durationH: 240 },
      { name: 'Cold Crash', type: 'cold', durationH: 48 },
      { name: 'Bottle', type: 'active', durationH: 2 },
    ],
    interventions: [
      { name: 'Gravity check', atH: 241, icon: 'flask' },
      { name: 'Bottle', atH: 289, icon: 'flask' },
    ],
  },
  // ── Lacto ──
  {
    id: 'classic-dill-pickles',
    category: 'lacto',
    categoryLabel: 'Lacto',
    name: 'Classic Dill Pickles',
    description: '3.5% brine · 3–5 days',
    stages: [
      { name: 'Brine', type: 'active', durationH: 1 },
      { name: 'Active Bubble Phase', type: 'active', durationH: 96 },
      { name: 'Taste Window', type: 'rest', durationH: 96 },
      { name: 'Fridge Hold', type: 'cold', durationH: 240 },
    ],
    interventions: [
      { name: 'Burp & check', atH: 24, icon: 'droplet' },
      { name: 'Burp & check', atH: 48, icon: 'droplet' },
      { name: 'Burp & check', atH: 72, icon: 'droplet' },
      { name: 'First taste', atH: 97, icon: 'check' },
    ],
  },
  {
    id: 'kimchi',
    category: 'lacto',
    categoryLabel: 'Lacto',
    name: 'Kimchi',
    description: '2% salt · 1–3 weeks',
    stages: [
      { name: 'Salt & Pack', type: 'active', durationH: 2 },
      { name: 'Active Ferment', type: 'active', durationH: 72 },
      { name: 'Taste Window', type: 'rest', durationH: 168 },
      { name: 'Fridge Hold', type: 'cold', durationH: 336 },
    ],
    interventions: [
      { name: 'Burp & check', atH: 24, icon: 'droplet' },
      { name: 'Burp & check', atH: 48, icon: 'droplet' },
      { name: 'First taste', atH: 74, icon: 'check' },
    ],
  },
  {
    id: 'sauerkraut',
    category: 'lacto',
    categoryLabel: 'Lacto',
    name: 'Sauerkraut',
    description: '2% weight · 3–6 weeks',
    stages: [
      { name: 'Salt & Pack', type: 'active', durationH: 2 },
      { name: 'Active Ferment', type: 'active', durationH: 168 },
      { name: 'Taste Window', type: 'rest', durationH: 336 },
      { name: 'Fridge Hold', type: 'cold', durationH: 720 },
    ],
    interventions: [
      { name: 'Burp & check', atH: 48, icon: 'droplet' },
      { name: 'Burp & check', atH: 120, icon: 'droplet' },
      { name: 'First taste', atH: 170, icon: 'check' },
    ],
  },
  // ── Kombucha / Yoghurt ──
  {
    id: 'kombucha-first-ferment',
    category: 'kombucha',
    categoryLabel: 'Kombucha',
    name: 'First Ferment',
    description: '10% starter · ~7 days',
    stages: [
      { name: 'Brew & Cool', type: 'active', durationH: 2 },
      { name: 'First Ferment', type: 'active', durationH: 168 },
      { name: 'Taste Window', type: 'rest', durationH: 48 },
    ],
    interventions: [
      { name: 'Taste check', atH: 120, icon: 'check' },
      { name: 'Bottle', atH: 170, icon: 'jar' },
    ],
  },
  {
    id: 'milk-yoghurt',
    category: 'yoghurt',
    categoryLabel: 'Yoghurt',
    name: 'Milk Yoghurt',
    description: '3% starter · 8h at 43°C',
    stages: [
      { name: 'Heat & Cool', type: 'active', durationH: 1 },
      { name: 'Incubate', type: 'rest', durationH: 8 },
      { name: 'Chill & Set', type: 'cold', durationH: 4 },
    ],
    interventions: [
      { name: 'Check set', atH: 9, icon: 'check' },
      { name: 'Refrigerate', atH: 9, icon: 'snowflake' },
    ],
  },
];

/** All templates for a category (Blank is offered separately). */
export function templatesForCategory(category: FermentationCategory): FermentationTemplate[] {
  return TEMPLATES.filter((t) => t.category === category);
}

const CATEGORY_LABELS: Record<FermentationCategory, string> = {
  bread: 'Bread',
  pizza: 'Pizza',
  beer: 'Beer',
  lacto: 'Lacto',
  kombucha: 'Kombucha',
  yoghurt: 'Yoghurt',
  custom: 'Custom',
};

/** A synthetic "Blank" template for a category. */
export function blankTemplate(category: FermentationCategory): FermentationTemplate {
  return {
    id: `blank-${category}`,
    category,
    categoryLabel: CATEGORY_LABELS[category],
    name: 'Blank',
    description: 'Start from scratch',
    stages: BLANK_STAGES.map((s) => ({ ...s })),
    interventions: [{ name: 'Check', atH: 6, icon: 'check' }],
  };
}

export interface BuildBatchInputs {
  /** Optional display name; defaults to the template name. */
  name?: string;
  /** Free-form formula key/values to attach to the batch. */
  formula?: Record<string, string | number>;
  roomTempC?: number;
  fridgeTempC?: number;
}

/** Build a real, persisted-shape batch from a template, anchored to `now`. */
export function buildBatchFromTemplate(
  template: FermentationTemplate,
  inputs: BuildBatchInputs,
  now: number,
): FermentationBatch {
  let cursor = 0;
  const stages: FermentationStage[] = template.stages.map((s) => {
    const stage: FermentationStage = {
      id: newId(),
      name: s.name,
      type: s.type,
      startH: cursor,
      durationH: s.durationH,
    };
    cursor += s.durationH;
    return stage;
  });

  const interventions: FermentationIntervention[] = template.interventions.map((iv) => ({
    id: newId(),
    name: iv.name,
    atH: iv.atH,
    done: false,
    icon: iv.icon,
  }));

  return {
    id: newId(),
    name: inputs.name?.trim() || template.name,
    category: template.category,
    categoryLabel: template.categoryLabel,
    startedAt: now,
    ...(inputs.roomTempC != null ? { roomTempC: inputs.roomTempC } : {}),
    ...(inputs.fridgeTempC != null ? { fridgeTempC: inputs.fridgeTempC } : {}),
    formula: { ...(template.defaultFormula ?? {}), ...(inputs.formula ?? {}) },
    stages,
    interventions,
    notes: [],
    status: 'active',
  };
}
