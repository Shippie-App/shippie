// Ferment — the home. Leads with the next action: when a batch is active, a
// prominent next-action hero (what to do next + when, with the Q10/temperature
// pace) sits above the recent ferments; a "Start a batch" primary action and a
// quiet kitchen-temperature control stay in reach. With nothing fermenting, the
// home asks one question — "What are you fermenting?" — and offers a few
// one-tap templates. Loading samples is kept only as a quiet secondary option.

import type { FermentationBatch } from '../lib/types.ts';
import { nowOffsetHours } from '../lib/types.ts';
import {
  currentStage,
  urgencyForBatch,
  nextActionLabel,
  whyNote,
  q10Rate,
} from '../lib/engine.ts';
import { nextActionBatch, QUICK_STARTS } from '../lib/home.ts';
import { formatRelativeHours } from '../lib/time.ts';
import { C, categoryColor } from '../lib/theme.ts';
import { Icon } from './Icon.tsx';

interface Props {
  /** Batches projected at the look-ahead now (drives the recent list + scrub). */
  batches: FermentationBatch[];
  now: number;
  /** Batches projected at the real now — the hero stays honest under look-ahead. */
  heroBatches: FermentationBatch[];
  heroNow: number;
  roomTempC: number;
  scrubH: number;
  selectedBatchId?: string;
  onSelect: (id: string | undefined) => void;
  onRoomTemp: (value: number) => void;
  onScrub: (value: number) => void;
  onActionSelect?: (batchId: string, interventionId: string) => void;
  /** Primary action — open the Start a batch flow. */
  onStartBatch: () => void;
  /** One-tap empty-state quick start from a template id. */
  onQuickStart: (templateId: string) => void;
  /** Quiet path to the calculators/rules (kept off the primary nav). */
  onOpenRules?: () => void;
  onLoadSamples?: () => void;
}

export function TimelineView({
  batches,
  now,
  heroBatches,
  heroNow,
  roomTempC,
  scrubH,
  selectedBatchId,
  onSelect,
  onRoomTemp,
  onScrub,
  onStartBatch,
  onQuickStart,
  onOpenRules,
  onLoadSamples,
}: Props) {
  if (batches.length === 0) {
    return (
      <div className="ferment-flow-view">
        <EmptyQuestion
          onQuickStart={onQuickStart}
          onLoadSamples={onLoadSamples}
          onOpenRules={onOpenRules}
        />
      </div>
    );
  }

  const hero = nextActionBatch(heroBatches, heroNow);

  return (
    <div className="ferment-flow-view">
      <div className="ferment-flow-list">
        {hero && (
          <NextActionHero
            batch={hero}
            now={heroNow}
            roomTempC={roomTempC}
            onSelect={onSelect}
            onStartBatch={onStartBatch}
          />
        )}

        <div className="ferment-flow-recent-head">
          <span>Active ferments</span>
        </div>

        {batches.map((batch) => (
          <BatchFlow
            key={batch.id}
            batch={batch}
            now={now}
            selected={selectedBatchId === batch.id}
            onSelect={onSelect}
          />
        ))}

        {onOpenRules && (
          <button type="button" className="ferment-flow-rules-link" onClick={onOpenRules}>
            Baker's calculators &amp; rules
          </button>
        )}
      </div>

      <Controls roomTempC={roomTempC} scrubH={scrubH} onRoomTemp={onRoomTemp} onScrub={onScrub} />
    </div>
  );
}

function NextActionHero({
  batch,
  now,
  roomTempC,
  onSelect,
  onStartBatch,
}: {
  batch: FermentationBatch;
  now: number;
  roomTempC: number;
  onSelect: (id: string | undefined) => void;
  onStartBatch: () => void;
}) {
  const urgency = urgencyForBatch(batch, now);
  const nextLabel = nextActionLabel(batch, now);
  const why = whyNote(batch, now);
  const stage = currentStage(batch, now);
  const stageLabel = stage ? stage.name : 'In progress';
  const rate = q10Rate(roomTempC);
  const paceTxt =
    rate > 1.08 ? 'warm — moving faster' : rate < 0.92 ? 'cool — slowing down' : 'steady pace';
  const urgencyLabel =
    urgency === 'urgent' ? 'Do this now' : urgency === 'due' ? 'Coming up' : 'On track';

  return (
    <section className={`ferment-next-hero ${urgency}`}>
      <button
        type="button"
        className="ferment-next-card"
        onClick={() => onSelect(batch.id)}
        aria-label={`${batch.name}. ${nextLabel}. Open details.`}
      >
        <span className="ferment-next-eyebrow">
          <Icon
            name={urgency === 'urgent' ? 'alert' : 'timer'}
            size={11}
            color={urgency === 'urgent' ? C.tc : C.amber}
            pulse={urgency === 'urgent'}
          />
          Next up · {batch.name}
        </span>
        <strong className="ferment-next-action">{nextLabel}</strong>
        <span className="ferment-next-why">{why}</span>
        <span className="ferment-next-meta">
          <span className={`ferment-next-chip ${urgency}`}>{urgencyLabel}</span>
          <span className="ferment-next-stage">{stageLabel}</span>
          <span className="ferment-next-temp">
            <Icon name="thermo" size={11} color={C.cold} />
            Kitchen {roomTempC}° · {paceTxt}
          </span>
        </span>
      </button>
      <button type="button" className="ferment-next-primary" onClick={onStartBatch}>
        <Icon name="plus" size={14} color="white" />
        Start a batch
      </button>
    </section>
  );
}

function EmptyQuestion({
  onQuickStart,
  onLoadSamples,
  onOpenRules,
}: {
  onQuickStart: (templateId: string) => void;
  onLoadSamples?: () => void;
  onOpenRules?: () => void;
}) {
  return (
    <div className="ferment-empty-question">
      <div className="ferment-empty-q-head">
        <h2>What are you fermenting?</h2>
        <p>Pick one to start tracking it. Timing adapts to your kitchen temperature.</p>
      </div>
      <div className="ferment-quick-grid">
        {QUICK_STARTS.map((q) => (
          <button
            key={q.templateId}
            type="button"
            className="ferment-quick-card"
            onClick={() => onQuickStart(q.templateId)}
          >
            <Icon name={q.icon} size={20} color={C.amber} />
            <span className="ferment-quick-label">{q.label}</span>
            <span className="ferment-quick-blurb">{q.blurb}</span>
          </button>
        ))}
      </div>
      <div className="ferment-empty-secondary">
        {onLoadSamples && (
          <button type="button" onClick={onLoadSamples}>
            Load sample batches
          </button>
        )}
        {onOpenRules && (
          <button type="button" onClick={onOpenRules}>
            Baker's calculators
          </button>
        )}
      </div>
    </div>
  );
}

function BatchFlow({
  batch,
  now,
  selected,
  onSelect,
}: {
  batch: FermentationBatch;
  now: number;
  selected: boolean;
  onSelect: (id: string | undefined) => void;
}) {
  const off = nowOffsetHours(batch, now);
  const curr = currentStage(batch, now);
  const urgency = urgencyForBatch(batch, now);
  const totalH = batchEndHours(batch);
  const progress = Math.max(0, Math.min(1, off / totalH));
  const dueAt = batch.startedAt + totalH * 3_600_000;
  const stageLabel = curr ? curr.name : off < 0 ? 'Starts soon' : 'Finishing window';
  const urgencyClass =
    urgency === 'urgent' ? 'urgent' : urgency === 'due' ? 'due' : selected ? 'selected' : '';
  const startedLabel = formatAbsoluteTime(batch.startedAt);
  const dueLabel = formatAbsoluteTime(dueAt);
  const nextLabel = nextActionLabel(batch, now);
  const urgencyLabel = urgency === 'urgent' ? 'Action now' : urgency === 'due' ? 'Due soon' : null;

  const toggleSelect = () => onSelect(selected ? undefined : batch.id);

  return (
    <div
      className={`ferment-batch-flow ${urgencyClass}`}
      onClick={toggleSelect}
      onKeyDown={(event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        toggleSelect();
      }}
      role="button"
      tabIndex={0}
      aria-pressed={selected}
      aria-label={`${batch.name}. Started ${startedLabel}. Ready ${dueLabel}. ${stageLabel}. ${nextLabel}. Open timeline.`}
    >
      <span className="ferment-batch-head">
        <span className="ferment-batch-title">
          <span
            className="ferment-batch-tag"
            style={{ background: categoryColor(batch.category) }}
          >
            {batch.categoryLabel}
          </span>
          <strong>{batch.name}</strong>
        </span>
        <span className="ferment-batch-head-actions">
          {urgencyLabel && (
            <span className={`ferment-urgency-chip ${urgency}`}>
              <Icon name="alert" size={10} color={urgency === 'urgent' ? C.tc : C.amber} pulse={urgency === 'urgent'} />
              {urgencyLabel}
            </span>
          )}
          <span className="ferment-batch-time">Open timeline</span>
        </span>
      </span>

      <span className="ferment-batch-window">
        <span>
          <em>Started</em>
          <strong>{startedLabel}</strong>
        </span>
        <span>
          <em>Ready</em>
          <strong>{dueLabel}</strong>
        </span>
      </span>

      <span className="ferment-life-line" aria-label={`Progress ${Math.round(progress * 100)} percent`}>
        <span className="ferment-life-fill" style={{ width: `${progress * 100}%` }} />
        <span className="ferment-life-marker start" />
        <span className="ferment-life-marker now" style={{ left: `${progress * 100}%` }} />
        <span className="ferment-life-marker end" />
        <span className="ferment-life-labels" aria-hidden="true">
          <span>Start</span>
          <span>Now</span>
          <span>Ready</span>
        </span>
      </span>

      <span className="ferment-batch-next">
        <span>
          <em>Current</em>
          <strong>{stageLabel}</strong>
        </span>
        <span>
          <em>Next</em>
          <strong>{nextLabel}</strong>
        </span>
      </span>
    </div>
  );
}

function Controls({
  roomTempC,
  scrubH,
  onRoomTemp,
  onScrub,
}: {
  roomTempC: number;
  scrubH: number;
  onRoomTemp: (value: number) => void;
  onScrub: (value: number) => void;
}) {
  const rate = q10Rate(roomTempC);
  const rateTxt =
    roomTempC > 25.5 ? 'Warmer — moving faster' : roomTempC < 21 ? 'Cooler — slowing down' : `Rate ×${rate.toFixed(2)}`;
  const setTemp = (value: number) => {
    if (!Number.isFinite(value)) return;
    onRoomTemp(Math.max(0, Math.min(45, Math.round(value * 2) / 2)));
  };
  return (
    <div className="ferment-time-lens">
      <span className="ferment-time-lens-label">
        <Icon name="timer" size={12} color={C.cold} />
        View
      </span>
      <div className="ferment-temp-control" aria-label="Room temperature">
        <button type="button" aria-label="Lower room temperature" onClick={() => setTemp(roomTempC - 0.5)}>
          -
        </button>
        <label>
          <span>Temp</span>
          <input
            type="number"
            inputMode="decimal"
            min={0}
            max={45}
            step={0.5}
            value={roomTempC}
            onChange={(event) => setTemp(Number(event.currentTarget.value))}
          />
        </label>
        <button type="button" aria-label="Raise room temperature" onClick={() => setTemp(roomTempC + 0.5)}>
          +
        </button>
      </div>
      <div className="ferment-lookahead-buttons" aria-label="Look ahead presets">
        {[0, 12, 24, 72].map((h) => (
          <button
            type="button"
            key={h}
            onClick={() => onScrub(h)}
            aria-pressed={scrubH === h}
            style={{
              border: `1px solid ${scrubH === h ? C.cold : C.border}`,
              background: scrubH === h ? C.coldBg : 'transparent',
              color: scrubH === h ? C.cold : C.muted,
              borderRadius: 999,
              padding: '4px 8px',
              fontSize: 10,
              minHeight: 26,
            }}
          >
            {h === 0 ? 'Now' : h === 72 ? '3 days' : `+${h}h`}
          </button>
        ))}
      </div>
      <span className="ferment-tl-rate">{rateTxt}</span>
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

// Re-export for callers that want the formatter near the timeline.
export { formatRelativeHours };
