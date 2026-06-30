// Ferment — core data model.
// Time convention: `startedAt` is an epoch ms. All stage/intervention/note
// positions (`startH`, `atH`) are HOURS RELATIVE to that batch's `startedAt`.
// The "now offset" for a batch is (now - startedAt) / 3_600_000.
// A position's time-from-now is therefore (atH - nowOffset).

export type FermentationCategory =
  | 'bread'
  | 'pizza'
  | 'beer'
  | 'lacto'
  | 'kombucha'
  | 'yoghurt'
  | 'custom';

export type FermentationStageType = 'active' | 'rest' | 'cold';

export interface FermentationStage {
  id: string;
  name: string;
  type: FermentationStageType;
  startH: number;
  durationH: number;
}

export interface FermentationIntervention {
  id: string;
  name: string;
  atH: number;
  done: boolean;
  icon: string;
  urgent?: boolean;
  completedAt?: number;
}

export interface FermentationNote {
  id: string;
  atH: number;
  text: string;
  createdAt: number;
}

export interface FermentationBatch {
  id: string;
  name: string;
  category: FermentationCategory;
  categoryLabel: string;
  startedAt: number;
  roomTempC?: number;
  fridgeTempC?: number;
  formula: Record<string, string | number>;
  stages: FermentationStage[];
  interventions: FermentationIntervention[];
  notes: FermentationNote[];
  status: 'active' | 'complete' | 'archived';
}

export interface FermentationState {
  version: 1;
  roomTempC: number;
  scrubH: number;
  selectedBatchId?: string;
  batches: FermentationBatch[];
}

/** Hours elapsed since a batch started, at the supplied `now` (epoch ms). */
export function nowOffsetHours(batch: Pick<FermentationBatch, 'startedAt'>, now: number): number {
  return (now - batch.startedAt) / 3_600_000;
}
