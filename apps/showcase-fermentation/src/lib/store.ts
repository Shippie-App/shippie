// Ferment — localStorage persistence.
// Single debounced blob at shippie.fermentation.timeline.v1, mirroring Palate.

import type { FermentationBatch, FermentationState } from './types.ts';

export const STORAGE_KEY = 'shippie.fermentation.timeline.v1';

const ROOM_MIN = 14;
const ROOM_MAX = 30;
const SCRUB_MIN = 0;
const SCRUB_MAX = 72;

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

/** Fresh state. Samples are loaded only after an explicit user action. */
export function defaultState(_now: number = Date.now()): FermentationState {
  return {
    version: 1,
    roomTempC: 22,
    scrubH: 0,
    selectedBatchId: undefined,
    batches: [],
  };
}

function isBatch(value: unknown): value is FermentationBatch {
  if (!value || typeof value !== 'object') return false;
  const b = value as Partial<FermentationBatch>;
  return typeof b.id === 'string' && typeof b.name === 'string' && typeof b.startedAt === 'number';
}

/** Ensure a parsed batch has all array fields and a valid status. */
function healBatch(batch: FermentationBatch): FermentationBatch {
  return {
    ...batch,
    formula: batch.formula && typeof batch.formula === 'object' ? batch.formula : {},
    stages: Array.isArray(batch.stages) ? batch.stages : [],
    interventions: Array.isArray(batch.interventions) ? batch.interventions : [],
    notes: Array.isArray(batch.notes) ? batch.notes : [],
    status:
      batch.status === 'complete' || batch.status === 'archived' ? batch.status : 'active',
  };
}

export function load(now: number = Date.now()): FermentationState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultState(now);
    const parsed = JSON.parse(raw) as Partial<FermentationState>;
    if (parsed.version !== 1) return defaultState(now);

    const batches = Array.isArray(parsed.batches)
      ? parsed.batches.filter(isBatch).map(healBatch)
      : [];

    const roomTempC = clamp(
      typeof parsed.roomTempC === 'number' ? parsed.roomTempC : 22,
      ROOM_MIN,
      ROOM_MAX,
    );
    const scrubH = clamp(
      typeof parsed.scrubH === 'number' ? parsed.scrubH : 0,
      SCRUB_MIN,
      SCRUB_MAX,
    );

    // Drop a dangling selectedBatchId.
    const selectedBatchId =
      parsed.selectedBatchId && batches.some((b) => b.id === parsed.selectedBatchId)
        ? parsed.selectedBatchId
        : undefined;

    return { version: 1, roomTempC, scrubH, selectedBatchId, batches };
  } catch {
    return defaultState(now);
  }
}

let _saveTimer: ReturnType<typeof setTimeout> | null = null;

export function save(state: FermentationState): void {
  if (_saveTimer != null) clearTimeout(_saveTimer);
  _saveTimer = setTimeout(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // QuotaExceededError — skip this save; the session stays usable.
    }
    _saveTimer = null;
  }, 300);
}

export function newId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}
