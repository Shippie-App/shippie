import type { CodexEntry, CodexVerification } from '../src/lib/types';

export interface FactCheckArtifact {
  entryId: string;
  contentHash: string;
  model: string;
  verdict: string;
  claimsRefuted: string[];
}

export function deriveVerification(
  entry: CodexEntry,
  players: Array<{ id: string; personId?: string }>,
  artifacts: FactCheckArtifact[],
): CodexVerification;
