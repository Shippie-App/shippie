// Ferment — desktop right-column inspector. Shows the shared batch-detail body
// when a batch is selected, otherwise an empty-state prompt.

import type { FermentationBatch } from '../lib/types.ts';
import { C } from '../lib/theme.ts';
import { Icon } from './Icon.tsx';
import { BatchDetailBody, type BatchActions } from './DetailSheet.tsx';

export function Inspector({
  batch,
  now,
  actions,
}: {
  batch?: FermentationBatch;
  now: number;
  actions: BatchActions;
}) {
  if (!batch) {
    return (
      <div
        style={{
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          padding: 32,
          textAlign: 'center',
          gap: 12,
        }}
      >
        <Icon name="timeline" size={36} color={C.faint} />
        <p style={{ fontSize: 12, color: C.muted, lineHeight: 1.6 }}>
          Select a batch to inspect its stage, adjustments, and log.
        </p>
      </div>
    );
  }
  return (
    <div style={{ height: '100%', overflow: 'auto', background: C.surface }}>
      <BatchDetailBody batch={batch} now={now} actions={actions} />
    </div>
  );
}
