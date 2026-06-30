// palate. — shared type definitions
import type { Recipe, RecipeVersion, CookNote, MealPlan, TasteProfile, PantryItem, Unit } from './recipe-types.ts';
export type { Recipe, RecipeVersion, CookNote, MealPlan, TasteProfile, PantryItem, Unit };

export type TimerStatus = 'idle' | 'running' | 'paused' | 'done';
export type TimerColour = 'green' | 'amber' | 'red';
export type FermentType = 'bulk' | 'proof' | 'levain' | 'kimchi' | 'miso' | 'kombucha';
export type FermentStatus = 'active' | 'done' | 'discarded';
export type ProbeUnit = 'C' | 'F';

export interface Timer {
  id: string;
  label: string;
  context?: string; // 'oven' | 'eggs' | etc.
  duration_s: number;
  started_at?: number; // epoch ms when started/resumed
  paused_at?: number;  // epoch ms when paused (for elapsed calc)
  elapsed_before_pause_s?: number; // accumulated elapsed before last pause
  status: TimerStatus;
  colour: TimerColour;
  created_at: number;
}

export interface Ferment {
  id: string;
  name: string;
  type: FermentType;
  started_at: number;
  target_duration_s: number;
  dough_temp_c?: number;
  room_temp_c?: number;
  status: FermentStatus;
  notes?: string;
  fed_at?: number;
  folds?: number[]; // epoch ms of each fold
  updated_at: number;
}

export interface FormulaIngredient {
  id: string;
  name: string;
  bakers_pct: number;
  is_prefermented?: boolean;
  hydration_pct?: number; // for preferments — their own hydration
  sort_order: number;
}

export interface Formula {
  id: string;
  name: string;
  version: number;
  total_dough_g: number;
  notes?: string;
  ingredients: FormulaIngredient[];
  created_at: number;
  updated_at: number;
}

export interface Bake {
  id: string;
  formula_id?: string;
  baked_at: number;
  crumb_score?: number; // avg × 2 (0–10)
  rise?: number;       // 1–5
  crumb?: number;      // 1–5
  crust?: number;      // 1–5
  flavour?: number;    // 1–5
  ease?: number;       // 1–5
  what_changed?: string;
  notes?: string;
  // photo stored in separate key shippie.palate.bake-photo.<id>
}

export interface KitchenNote {
  id: string;
  content: string;
  created_at: number;
}

export interface CookTimerTemplate {
  label: string;
  duration_s: number;
  context?: string;
}

export interface CookPrepTask {
  label: string;
  when?: string;
}

export interface Cook {
  id: string;
  name: string;
  workflowId?: string;
  timers: CookTimerTemplate[];
  prep?: CookPrepTask[];
  probeTargetC?: number;
  probeCut?: string;
  formulaId?: string;
  loaves?: number;
  created_at: number;
}

export interface CookRun {
  id: string;
  cookId: string;
  cookName: string;
  started_at: number;
  finished_at?: number;
  timer_count: number;
  probe_c?: number;
  loaves?: number;
  notes?: string;
  changes?: string;
}

// Glance (cook mode) workflows. A step's shape mirrors the in-screen
// GlanceStep ({ word, mode, line, time }); the More editor authors
// label→word, kind→mode, detail→line, minutes→time.
export type GlanceMode = 'rest' | 'hands on' | 'heat';

export interface GlanceStep {
  word: string;
  mode: GlanceMode;
  line: string;
  time: string;
}

export interface GlanceWorkflow {
  id: string;
  name: string;
  steps: GlanceStep[];
}

export interface PalateState {
  version: 1 | 2;
  timers: Timer[];
  ferments: Ferment[];
  formulas: Formula[];
  activeFormulaId?: string;
  bakes: Bake[];
  notes: KitchenNote[];
  workflows: GlanceWorkflow[];
  cooks: Cook[];
  activeCookId?: string;
  activeCookRunId?: string;
  cookRuns: CookRun[];
  probe: {
    cut: string;
    unit: ProbeUnit;
    current_c: number;
  };
  glance: {
    stepIndex: number;
    workflowId: string;
  };
  dial: {
    minutes: number;
    status: 'idle' | 'running' | 'done';
    started_at?: number;
    duration_s?: number;
  };
  tonightsNote: string;
  // v2 fields — recipe remix studio
  recipes: Recipe[];
  recipeVersions: RecipeVersion[];
  cookNotes: CookNote[];
  mealPlans: MealPlan[];
  tasteProfile: TasteProfile;
  shoppingChecked: Record<string, boolean>;
  pantry: PantryItem[];
}
