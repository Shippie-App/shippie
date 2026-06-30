// Ferment — desktop left-rail list of active batches with urgency dots.

import type { FermentationBatch } from '../lib/types.ts';
import { urgencyForBatch, nextActionLabel } from '../lib/engine.ts';
import { C } from '../lib/theme.ts';

export function BatchList({
  batches,
  now,
  selectedBatchId,
  onSelect,
}: {
  batches: FermentationBatch[];
  now: number;
  selectedBatchId?: string;
  onSelect: (id: string | undefined) => void;
}) {
  return (
    <div style={{ flex: 1, overflowY: 'auto', padding: '8px 0' }}>
      <div
        style={{
          padding: '8px 14px 4px',
          fontSize: 9,
          letterSpacing: '0.1em',
          textTransform: 'uppercase',
          color: C.faint,
          fontWeight: 600,
        }}
      >
        Active Batches
      </div>
      {batches.length === 0 && (
        <div style={{ padding: '8px 14px', fontSize: 11, color: C.muted }}>No active batches.</div>
      )}
      {batches.map((b) => {
        const isSel = selectedBatchId === b.id;
        const urgency = urgencyForBatch(b, now);
        const uc = urgency === 'urgent' ? C.tc : urgency === 'due' ? C.amber : C.muted;
        return (
          <button
            key={b.id}
            onClick={() => onSelect(isSel ? undefined : b.id)}
            style={{
              width: '100%',
              display: 'flex',
              flexDirection: 'column',
              padding: '7px 14px',
              border: 'none',
              background: isSel ? C.amberBg : 'transparent',
              textAlign: 'left',
              gap: 2,
              borderLeft: isSel ? `2px solid ${C.amber}` : '2px solid transparent',
            }}
          >
            <span style={{ fontSize: 11, fontWeight: 500, color: C.ink }}>{b.name}</span>
            <span style={{ fontSize: 10, color: uc, display: 'flex', alignItems: 'center', gap: 3 }}>
              {urgency !== 'ok' && (
                <span
                  className={urgency === 'urgent' ? 'ferment-pulse-dot' : undefined}
                  style={{ width: 4, height: 4, borderRadius: '50%', background: uc, display: 'inline-block' }}
                />
              )}
              {nextActionLabel(b, now)}
            </span>
          </button>
        );
      })}
    </div>
  );
}
