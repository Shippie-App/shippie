// Ferment — seed batches, ported from the prototype BATCHES array.
// Each batch's `startedAt` is `now - elapsedHours * 3_600_000` so its relative
// stage/intervention positions reproduce the prototype's numbers at `now`.

import type {
  FermentationBatch,
  FermentationCategory,
  FermentationIntervention,
  FermentationStage,
} from './types.ts';

const HOUR_MS = 3_600_000;

interface SeedStage {
  id: string;
  name: string;
  type: FermentationStage['type'];
  start: number;
  dur: number;
}
interface SeedIv {
  id: string;
  name: string;
  at: number;
  done: boolean;
  icon: string;
  urgent?: boolean;
}
interface SeedNote {
  h: number;
  text: string;
}
interface SeedBatch {
  id: string;
  name: string;
  cat: FermentationCategory;
  catLabel: string;
  /** Hours elapsed since this batch started, anchoring relative positions. */
  elapsedH: number;
  roomTempC?: number;
  fridgeTempC?: number;
  formula: Record<string, string | number>;
  stages: SeedStage[];
  ivs: SeedIv[];
  notes: SeedNote[];
}

// The prototype puts "now" at relative-hour 0, so elapsedH for each batch is the
// negative of its earliest stage start (the batch began |start| hours ago).
const SEED_BATCHES: SeedBatch[] = [
  {
    id: 'loaf1',
    name: 'Country Loaf',
    cat: 'bread',
    catLabel: 'Bread',
    elapsedH: 20,
    roomTempC: 22,
    fridgeTempC: 4,
    formula: { flour: 700, hydration: '78%', salt: '2.1%', starter: '20%' },
    stages: [
      { id: 'a1', name: 'Autolyse', type: 'rest', start: -20, dur: 1 },
      { id: 'a2', name: 'Mix', type: 'active', start: -19, dur: 0.5 },
      { id: 'a3', name: 'Bulk Ferment', type: 'active', start: -18.5, dur: 5 },
      { id: 'a4', name: 'Shape', type: 'active', start: -13.5, dur: 0.5 },
      { id: 'a5', name: 'Cold Proof', type: 'cold', start: -13, dur: 25 },
      { id: 'a6', name: 'Bake', type: 'active', start: 12, dur: 1 },
      { id: 'a7', name: 'Cool', type: 'rest', start: 13, dur: 2 },
    ],
    ivs: [
      { id: 'f1', name: 'Fold 1', at: -17.5, done: true, icon: 'fold' },
      { id: 'f2', name: 'Fold 2', at: -16, done: true, icon: 'fold' },
      { id: 'f3', name: 'Fold 3', at: -14.5, done: true, icon: 'fold' },
      { id: 'bk', name: 'Score & Bake', at: 12, done: false, icon: 'flame' },
    ],
    notes: [
      { h: -18.5, text: 'Levain passed float test — good activity' },
      { h: -13, text: 'Clean shaping, good gluten tension' },
    ],
  },
  {
    id: 'pizza1',
    name: '72h Pizza Dough',
    cat: 'pizza',
    catLabel: 'Pizza',
    elapsedH: 24,
    roomTempC: 22,
    fridgeTempC: 4,
    formula: { flour: 500, hydration: '68%', salt: '2.8%', yeast: '0.1%' },
    stages: [
      { id: 'b1', name: 'Mix', type: 'active', start: -24, dur: 1 },
      { id: 'b2', name: 'Room Start', type: 'active', start: -23, dur: 2 },
      { id: 'b3', name: 'Cold Ferment', type: 'cold', start: -21, dur: 72 },
      { id: 'b4', name: 'Ball Dough', type: 'active', start: 51, dur: 0.5 },
      { id: 'b5', name: 'Final Proof', type: 'active', start: 51.5, dur: 2 },
      { id: 'b6', name: 'Bake', type: 'active', start: 53.5, dur: 0.5 },
    ],
    ivs: [
      { id: 'bd', name: 'Ball dough', at: 51, done: false, icon: 'fold' },
      { id: 'bk', name: 'Bake', at: 53.5, done: false, icon: 'flame' },
    ],
    notes: [{ h: -24, text: '00 flour (Caputo Pizzeria), room 22°C' }],
  },
  {
    id: 'pickles1',
    name: 'Dill Pickles',
    cat: 'lacto',
    catLabel: 'Lacto',
    elapsedH: 72,
    roomTempC: 22,
    formula: { vegWeight: '800g', salinity: '3.5%' },
    stages: [
      { id: 'c1', name: 'Brine', type: 'active', start: -72, dur: 1 },
      { id: 'c2', name: 'Active Bubble Phase', type: 'active', start: -71, dur: 96 },
      { id: 'c3', name: 'Taste Window', type: 'rest', start: 25, dur: 96 },
      { id: 'c4', name: 'Fridge Hold', type: 'cold', start: 121, dur: 240 },
    ],
    ivs: [
      { id: 'u1', name: 'Burp & check', at: -48, done: true, icon: 'droplet' },
      { id: 'u2', name: 'Burp & check', at: -24, done: true, icon: 'droplet' },
      { id: 'u3', name: 'Burp & check', at: -0.5, done: false, icon: 'droplet', urgent: true },
      { id: 'u4', name: 'Burp & check', at: 24, done: false, icon: 'droplet' },
      { id: 'ts', name: 'First taste', at: 25, done: false, icon: 'check' },
    ],
    notes: [
      { h: -72, text: 'Garden cucumbers, fresh dill, 4 garlic, peppercorns' },
      { h: -48, text: 'Slight bubbling — clean, brine-forward' },
      { h: -24, text: 'Active CO2, good lacto character' },
    ],
  },
  {
    id: 'ale1',
    name: 'Pale Ale',
    cat: 'beer',
    catLabel: 'Beer',
    elapsedH: 120,
    roomTempC: 18,
    formula: { OG: 1.052, FG: 1.01, volume: '20L', yeast: 'S-05' },
    stages: [
      { id: 'd1', name: 'Pitch Yeast', type: 'active', start: -120, dur: 1 },
      { id: 'd2', name: 'Primary Fermentation', type: 'active', start: -119, dur: 95 },
      { id: 'd3', name: 'Diacetyl Rest', type: 'rest', start: -24, dur: 48 },
      { id: 'd4', name: 'Cold Crash', type: 'cold', start: 24, dur: 48 },
      { id: 'd5', name: 'Bottle / Keg', type: 'active', start: 72, dur: 2 },
    ],
    ivs: [
      { id: 'g1', name: 'Gravity check', at: -24, done: true, icon: 'flask' },
      { id: 'g2', name: 'Gravity check', at: 0.5, done: false, icon: 'flask', urgent: true },
      { id: 'cc', name: 'Cold crash', at: 24, done: false, icon: 'snowflake' },
      { id: 'bk', name: 'Bottle / Keg', at: 72, done: false, icon: 'flask' },
    ],
    notes: [
      { h: -120, text: 'OG: 1.052 — pitched S-05 at 18°C' },
      { h: -24, text: 'Gravity: 1.012 — diacetyl rest started' },
    ],
  },
];

function toStage(s: SeedStage): FermentationStage {
  return { id: s.id, name: s.name, type: s.type, startH: s.start, durationH: s.dur };
}
function toIv(s: SeedIv): FermentationIntervention {
  return {
    id: s.id,
    name: s.name,
    atH: s.at,
    done: s.done,
    icon: s.icon,
    ...(s.urgent ? { urgent: true } : {}),
  };
}

/** Build the four demo batches anchored to `nowMs`. */
export function seedBatches(nowMs: number): FermentationBatch[] {
  return SEED_BATCHES.map((sb) => {
    const startedAt = nowMs - sb.elapsedH * HOUR_MS;
    const notes = sb.notes.map((n, i) => ({
      id: `${sb.id}-n${i}`,
      atH: n.h,
      text: n.text,
      createdAt: Math.round(startedAt + n.h * HOUR_MS),
    }));
    return {
      id: sb.id,
      name: sb.name,
      category: sb.cat,
      categoryLabel: sb.catLabel,
      startedAt,
      ...(sb.roomTempC != null ? { roomTempC: sb.roomTempC } : {}),
      ...(sb.fridgeTempC != null ? { fridgeTempC: sb.fridgeTempC } : {}),
      formula: sb.formula,
      stages: sb.stages.map(toStage),
      interventions: sb.ivs.map(toIv),
      notes,
      status: 'active' as const,
    };
  });
}
