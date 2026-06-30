// Ferment — global chronological note log across all active batches.

import type { FermentationBatch } from '../lib/types.ts';
import { nowOffsetHours } from '../lib/types.ts';
import { formatRelativeHours } from '../lib/time.ts';
import { C, FONT, categoryColor } from '../lib/theme.ts';

interface LogRow {
  id: string;
  relativeH: number;
  text: string;
  batchName: string;
  categoryLabel: string;
  color: string;
}

export function Log({ batches, now }: { batches: FermentationBatch[]; now: number }) {
  const rows: LogRow[] = [];
  for (const b of batches) {
    const off = nowOffsetHours(b, now);
    for (const n of b.notes) {
      rows.push({
        id: n.id,
        relativeH: n.atH - off,
        text: n.text,
        batchName: b.name,
        categoryLabel: b.categoryLabel,
        color: categoryColor(b.category),
      });
    }
  }
  rows.sort((a, b) => b.relativeH - a.relativeH);

  return (
    <div style={{ height: '100%', overflowY: 'auto', padding: '16px 16px 80px' }}>
      <h2 style={{ fontFamily: FONT.display, fontSize: 20, fontWeight: 500, color: C.ink, marginBottom: 4 }}>
        Batch Log
      </h2>
      <p style={{ fontSize: 11, color: C.muted, marginBottom: 18 }}>
        {rows.length} {rows.length === 1 ? 'entry' : 'entries'} across {batches.length} active{' '}
        {batches.length === 1 ? 'batch' : 'batches'}
      </p>
      {rows.length === 0 && <p style={{ fontSize: 12, color: C.muted }}>No notes logged yet.</p>}
      {rows.map((r) => (
        <div
          key={r.id}
          className="ferment-fade-in"
          style={{ display: 'flex', gap: 12, padding: '10px 0', borderBottom: `1px solid ${C.borderL}` }}
        >
          <div style={{ minWidth: 44, fontFamily: FONT.mono, fontSize: 9, color: C.faint, paddingTop: 2, lineHeight: 1.4 }}>
            {formatRelativeHours(r.relativeH)}
          </div>
          <div style={{ flex: 1 }}>
            <div style={{ display: 'flex', gap: 5, alignItems: 'center', marginBottom: 3 }}>
              <span
                style={{
                  background: r.color,
                  color: 'white',
                  borderRadius: 2,
                  padding: '1px 4px',
                  fontSize: 8,
                  fontWeight: 600,
                  textTransform: 'uppercase',
                  letterSpacing: '0.05em',
                }}
              >
                {r.categoryLabel}
              </span>
              <span style={{ fontSize: 11, fontWeight: 500, color: C.mid }}>{r.batchName}</span>
            </div>
            <div style={{ fontSize: 12, color: C.ink, lineHeight: 1.5 }}>{r.text}</div>
          </div>
        </div>
      ))}
    </div>
  );
}
