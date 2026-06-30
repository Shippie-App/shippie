// Ferment — batch detail. The body (next action, stages, formula, actions, log,
// add-note) is shared; DetailSheet wraps it as a mobile bottom sheet, Inspector
// wraps it inline on desktop.

import { useEffect, useState, type CSSProperties } from 'react';
import type { FermentationBatch, FermentationIntervention } from '../lib/types.ts';
import { nowOffsetHours } from '../lib/types.ts';
import { currentStage, nextIntervention, urgencyForBatch, whyNote } from '../lib/engine.ts';
import { formatRelativeHours, formatDurationHours } from '../lib/time.ts';
import { C, FONT, categoryColor, stageColor } from '../lib/theme.ts';
import { Icon } from './Icon.tsx';

export interface BatchActions {
  onMarkDone: (batchId: string) => void;
  onAddNote: (batchId: string, text: string) => void;
  onToggleAction: (batchId: string, interventionId: string) => void;
  onRemoveAction: (batchId: string, interventionId: string) => void;
  onComplete: (batchId: string) => void;
  onArchive: (batchId: string) => void;
  onClose: () => void;
}

function BatchDetailBody({
  batch,
  now,
  actions,
}: {
  batch: FermentationBatch;
  now: number;
  actions: BatchActions;
}) {
  const [noteText, setNoteText] = useState('');
  const [addingNote, setAddingNote] = useState(false);
  const off = nowOffsetHours(batch, now);
  const curr = currentStage(batch, now);
  const next = nextIntervention(batch, now);
  const urgency = urgencyForBatch(batch, now);
  const nextRel = next ? next.atH - off : null;
  const actionColor = urgency === 'urgent' ? C.tc : urgency === 'due' ? C.amber : C.ink;
  const actionBg = urgency === 'urgent' ? C.tcBg : urgency === 'due' ? C.amberBg : C.bgDark;

  function submitNote() {
    const text = noteText.trim();
    if (!text) {
      setAddingNote(false);
      return;
    }
    actions.onAddNote(batch.id, text);
    setNoteText('');
    setAddingNote(false);
  }

  const sortedNotes = [...batch.notes].sort((a, b) => b.atH - a.atH);

  return (
    <>
      {/* Header */}
      <div
        style={{
          position: 'sticky',
          top: 0,
          background: C.surface,
          zIndex: 1,
          borderBottom: `1px solid ${C.border}`,
          padding: '12px 16px',
          display: 'flex',
          alignItems: 'flex-start',
          gap: 10,
        }}
      >
        <div style={{ flex: 1 }}>
          <div style={{ fontFamily: FONT.display, fontSize: 16, fontWeight: 500, color: C.ink, lineHeight: 1.2 }}>
            {batch.name}
          </div>
          <div style={{ display: 'flex', gap: 5, alignItems: 'center', marginTop: 3 }}>
            <span
              style={{
                background: categoryColor(batch.category),
                color: 'white',
                borderRadius: 2,
                padding: '1px 5px',
                fontSize: 9,
                fontWeight: 600,
                textTransform: 'uppercase',
                letterSpacing: '0.05em',
              }}
            >
              {batch.categoryLabel}
            </span>
            {curr && <span style={{ fontSize: 11, color: C.muted }}>{curr.name}</span>}
          </div>
        </div>
        <button
          onClick={actions.onClose}
          aria-label="Close detail"
          style={{
            border: 'none',
            background: C.bgDark,
            width: 28,
            height: 28,
            borderRadius: 14,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
          }}
        >
          <Icon name="close" size={12} color={C.mid} />
        </button>
      </div>

      <BatchTimeSummary batch={batch} now={now} />

      {/* Next action */}
      <div style={{ padding: '12px 16px', background: actionBg, borderBottom: `1px solid ${C.border}` }}>
        <div style={{ fontSize: 9, color: C.muted, textTransform: 'uppercase', letterSpacing: '0.07em', marginBottom: 4 }}>
          Next action
        </div>
        <div style={{ fontFamily: FONT.display, fontSize: 17, fontWeight: 500, color: actionColor, lineHeight: 1.2 }}>
          {next ? next.name : 'Tracking — no pending actions'}
        </div>
        <div style={{ fontSize: 11, color: C.muted, marginTop: 5, fontStyle: 'italic', lineHeight: 1.5 }}>
          {whyNote(batch, now)}
        </div>
        {nextRel != null && (
          <div style={{ fontFamily: FONT.mono, fontSize: 10, color: C.mid, marginTop: 6 }}>
            {formatRelativeHours(nextRel)} from now
          </div>
        )}
      </div>

      {/* Timeline */}
      <div style={{ padding: '12px 16px' }}>
        <div style={{ fontSize: 9, color: C.faint, textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 8, fontWeight: 600 }}>
          Timeline
        </div>
        <VerticalStageTimeline batch={batch} now={now} currentStageId={curr?.id} />
      </div>

      {/* Formula */}
      {Object.keys(batch.formula).length > 0 && (
        <div style={{ padding: '10px 16px', borderTop: `1px solid ${C.border}`, background: C.bgDark }}>
          <div style={{ fontSize: 9, color: C.faint, textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 6, fontWeight: 600 }}>
            Formula
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 16px' }}>
            {Object.entries(batch.formula).map(([k, v]) => (
              <div key={k} style={{ display: 'flex', gap: 4, alignItems: 'baseline' }}>
                <span style={{ fontSize: 9, color: C.muted }}>{k}</span>
                <span style={{ fontSize: 11, fontFamily: FONT.mono, color: C.mid }}>{String(v)}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Actions */}
      <div style={{ padding: '10px 16px', borderTop: `1px solid ${C.border}` }}>
        <div style={{ fontSize: 9, color: C.faint, textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 8, fontWeight: 600 }}>
          Actions
        </div>
        <ActionList batch={batch} now={now} actions={actions} />
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 10 }}>
          <ActionButton icon="note" color={C.cold} label="Add note" onClick={() => setAddingNote(true)} />
          <ActionButton icon="check" color={C.muted} label="Complete" onClick={() => actions.onComplete(batch.id)} />
          <ActionButton icon="close" color={C.muted} label="Archive" onClick={() => actions.onArchive(batch.id)} />
        </div>
      </div>

      {/* Log */}
      <div style={{ padding: '10px 16px', borderTop: `1px solid ${C.border}` }}>
        <div style={{ fontSize: 9, color: C.faint, textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 8, fontWeight: 600 }}>
          Log
        </div>
        {sortedNotes.length === 0 && <div style={{ fontSize: 11, color: C.muted }}>No notes yet.</div>}
        {sortedNotes.map((n) => (
          <div key={n.id} style={{ display: 'flex', gap: 10, padding: '7px 0', borderBottom: `1px solid ${C.borderL}` }}>
            <div style={{ fontSize: 8, fontFamily: FONT.mono, color: C.faint, minWidth: 38, paddingTop: 1 }}>
              {formatRelativeHours(n.atH - off)}
            </div>
            <div style={{ fontSize: 11, color: C.mid, lineHeight: 1.5 }}>{n.text}</div>
          </div>
        ))}
        {addingNote && (
          <div style={{ marginTop: 8 }}>
            <textarea
              className="ferment-textarea"
              value={noteText}
              placeholder="Observation…"
              onChange={(e) => setNoteText(e.target.value)}
              style={{ height: 56 }}
            />
            <div style={{ display: 'flex', gap: 6, marginTop: 5 }}>
              <button
                onClick={() => {
                  setAddingNote(false);
                  setNoteText('');
                }}
                style={{ flex: 1, padding: '8px', border: `1px solid ${C.border}`, borderRadius: 5, background: 'transparent', fontSize: 12, color: C.muted }}
              >
                Cancel
              </button>
              <button
                onClick={submitNote}
                style={{ flex: 1, padding: '8px', border: 'none', borderRadius: 5, background: C.amber, fontSize: 12, color: 'white', fontWeight: 500 }}
              >
                Save
              </button>
            </div>
          </div>
        )}
      </div>
      <div style={{ height: 16 }} />
    </>
  );
}

function BatchTimeSummary({ batch, now }: { batch: FermentationBatch; now: number }) {
  const total = batchEndHours(batch);
  const readyAt = batch.startedAt + total * 3_600_000;
  const off = nowOffsetHours(batch, now);
  const progress = Math.max(0, Math.min(1, off / total));
  return (
    <div
      style={{
        padding: '12px 16px',
        background: C.bgDark,
        borderBottom: `1px solid ${C.border}`,
      }}
    >
      <div className="ferment-detail-clock">
        <span>
          <em>Started</em>
          <strong>{formatAbsoluteTime(batch.startedAt)}</strong>
        </span>
        <span>
          <em>Ready</em>
          <strong>{formatAbsoluteTime(readyAt)}</strong>
        </span>
      </div>
      <div className="ferment-detail-progress" aria-label={`Batch is ${Math.round(progress * 100)} percent through the planned flow`}>
        <span style={{ width: `${progress * 100}%` }} />
        <i style={{ left: `${progress * 100}%` }} />
      </div>
      <div className="ferment-detail-clock-foot">
        <span>Start</span>
        <span>Now</span>
        <span>Ready</span>
      </div>
    </div>
  );
}

function VerticalStageTimeline({
  batch,
  now,
  currentStageId,
}: {
  batch: FermentationBatch;
  now: number;
  currentStageId?: string;
}) {
  const off = nowOffsetHours(batch, now);
  const rows = batch.stages.map((stage) => {
    const start = batch.startedAt + stage.startH * 3_600_000;
    const endH = stage.startH + stage.durationH;
    const end = batch.startedAt + endH * 3_600_000;
    const done = endH < off;
    const current = currentStageId === stage.id;
    const actions = batch.interventions
      .filter((action) => stage.startH <= action.atH && action.atH <= endH)
      .sort((a, b) => a.atH - b.atH);
    return { stage, start, end, done, current, actions };
  });

  return (
    <div className="ferment-vertical-timeline">
      {rows.map(({ stage, start, end, done, current, actions }) => (
        <div
          key={stage.id}
          className={`ferment-vertical-row ${done ? 'done' : ''} ${current ? 'current' : ''}`}
          style={{ '--stage-color': stageColor(stage.type, false) } as CSSProperties}
        >
          <div className="ferment-vertical-time">
            <strong>{formatAbsoluteTime(start)}</strong>
            <span>{formatAbsoluteTime(end)}</span>
          </div>
          <div className="ferment-vertical-pin" aria-hidden="true" />
          <div className="ferment-vertical-copy">
            <strong>{stage.name}</strong>
            <span>{formatDurationHours(stage.durationH)}</span>
            {actions.length > 0 && (
              <div className="ferment-vertical-actions">
                {actions.map((action) => (
                  <span key={action.id} className={action.done ? 'done' : ''}>
                    <Icon name={action.done ? 'check' : action.icon} size={10} color={action.done ? C.sage : C.mid} />
                    {action.name}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

function batchEndHours(batch: FermentationBatch): number {
  return Math.max(
    1,
    ...batch.stages.map((s) => s.startH + s.durationH),
    ...batch.interventions.map((iv) => iv.atH + 1),
  );
}

function formatAbsoluteTime(ms: number): string {
  return new Date(ms).toLocaleString('en-GB', {
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function ActionList({
  batch,
  now,
  actions,
}: {
  batch: FermentationBatch;
  now: number;
  actions: BatchActions;
}) {
  const off = nowOffsetHours(batch, now);
  const sorted = [...batch.interventions].sort((a, b) => a.atH - b.atH);
  if (sorted.length === 0) {
    return <div style={{ fontSize: 11, color: C.muted }}>No planned actions.</div>;
  }
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      {sorted.map((iv) => (
        <ActionRow key={iv.id} batchId={batch.id} action={iv} relativeH={iv.atH - off} actions={actions} />
      ))}
    </div>
  );
}

function ActionRow({
  batchId,
  action,
  relativeH,
  actions,
}: {
  batchId: string;
  action: FermentationIntervention;
  relativeH: number;
  actions: BatchActions;
}) {
  const overdue = !action.done && relativeH < -0.25;
  const due = !action.done && relativeH >= -1 && relativeH <= 2;
  const color = action.done ? C.sage : overdue ? C.tc : due ? C.amber : C.mid;
  const status = action.done
    ? 'Done'
    : overdue
      ? `${formatRelativeHours(relativeH).replace('−', '')} overdue`
      : due
        ? 'Due soon'
        : `Due ${formatRelativeHours(relativeH)}`;
  return (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: '1fr 44px',
        gap: 6,
        alignItems: 'stretch',
      }}
    >
      <button
        type="button"
        onClick={() => actions.onToggleAction(batchId, action.id)}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 9,
          minHeight: 44,
          padding: '8px 10px',
          borderRadius: 7,
          border: `1px solid ${action.done ? C.sage + '33' : overdue ? C.tc + '44' : C.border}`,
          background: action.done ? C.sageBg : overdue ? C.tcBg : C.surface,
          textAlign: 'left',
        }}
      >
        <Icon name={action.done ? 'check' : action.icon} size={13} color={color} />
        <span style={{ flex: 1, minWidth: 0 }}>
          <span style={{ display: 'block', fontSize: 11, color: C.ink, fontWeight: 500 }}>{action.name}</span>
          <span style={{ display: 'block', fontFamily: FONT.mono, fontSize: 9, color }}>{status}</span>
        </span>
      </button>
      <button
        type="button"
        aria-label={`Remove ${action.name}`}
        onClick={() => actions.onRemoveAction(batchId, action.id)}
        style={{
          border: `1px solid ${C.border}`,
          borderRadius: 7,
          background: 'transparent',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Icon name="close" size={11} color={C.muted} />
      </button>
    </div>
  );
}

function ActionButton({
  icon,
  color,
  label,
  onClick,
  disabled,
}: {
  icon: string;
  color: string;
  label: string;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 5,
        padding: '8px 10px',
        minHeight: 36,
        borderRadius: 5,
        border: `1px solid ${C.border}`,
        background: 'transparent',
        fontSize: 10,
        color: disabled ? C.faint : C.mid,
        opacity: disabled ? 0.6 : 1,
        cursor: disabled ? 'default' : 'pointer',
      }}
    >
      <Icon name={icon} size={11} color={disabled ? C.faint : color} />
      {label}
    </button>
  );
}

/** Mobile bottom sheet. */
export function DetailSheet({
  batch,
  now,
  actions,
}: {
  batch: FermentationBatch;
  now: number;
  actions: BatchActions;
}) {
  const { onClose } = actions;
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);
  return (
    <div
      className="ferment-detail-in"
      role="dialog"
      aria-label={`${batch.name} detail`}
      style={{
        position: 'fixed',
        bottom: 0,
        left: 0,
        right: 0,
        zIndex: 30,
        maxHeight: '75vh',
        overflow: 'auto',
        background: C.surface,
        borderTop: `1px solid ${C.border}`,
        borderRadius: '14px 14px 0 0',
        boxShadow: '0 -6px 32px rgba(30,25,18,.14)',
        paddingBottom: 'env(safe-area-inset-bottom)',
      }}
    >
      <div style={{ paddingTop: 8, display: 'flex', justifyContent: 'center' }}>
        <div style={{ width: 32, height: 3, borderRadius: 2, background: C.border }} />
      </div>
      <BatchDetailBody batch={batch} now={now} actions={actions} />
    </div>
  );
}

export { BatchDetailBody };
