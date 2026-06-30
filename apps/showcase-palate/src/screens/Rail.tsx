// palate. — The Rail (home screen)
// Expo tickets sorted by remaining time; hero is most urgent non-long item.

import { useState } from 'react';
import type { Timer, Ferment, Cook, Formula, GlanceWorkflow, CookRun } from '../lib/types.ts';
import { remainingSeconds, q10Remaining, fmtSeconds } from '../lib/engine.ts';
import { newId } from '../lib/store.ts';
import { AddChooser, type AddKind } from '../components/AddChooser.tsx';

export interface RailItem {
  id: string;
  title: string;
  sub?: string;
  remaining_s: number;
  kind: 'timer' | 'ferment';
  isHeat: boolean;
  isLong: boolean;
}

interface Props {
  timers: Timer[];
  ferments: Ferment[];
  cooks: Cook[];
  activeCookId?: string;
  activeCookRunId?: string;
  glanceStepIndex: number;
  formulas: Formula[];
  workflows: GlanceWorkflow[];
  cookRuns: CookRun[];
  now: number;
  onAddTimer: (label: string, duration_s: number, context?: string) => void;
  onQuickTimer: (label: string, duration_s: number, context?: string) => void;
  onPickAdd: (kind: AddKind) => void;
  onStartCook: (id: string) => void;
  onRepeatCook: (id: string) => void;
  onAdvanceCookStep: () => void;
  onFinishCook: (draft: { notes?: string; changes?: string }) => void;
  onExtendTimer: (id: string) => void;
  onClearTimer: (id: string) => void;
  onStartTimer: (id: string) => void;
}

function buildItems(timers: Timer[], ferments: Ferment[], now: number): RailItem[] {
  const timerItems: RailItem[] = timers
    .filter((t) => t.status !== 'done')
    .map((t) => ({
      id: t.id,
      title: t.label,
      sub: t.context ?? undefined,
      remaining_s: remainingSeconds(t, now),
      kind: 'timer' as const,
      isHeat: t.context === 'oven',
      isLong: false,
    }));

  const fermentItems: RailItem[] = ferments
    .filter((f) => f.status === 'active')
    .map((f) => {
      const elapsed_s = (now - f.started_at) / 1000;
      const remaining_s = f.dough_temp_c != null
        ? q10Remaining(f.target_duration_s, elapsed_s, f.dough_temp_c)
        : Math.max(0, f.target_duration_s - elapsed_s);
      const dayCount = Math.floor(elapsed_s / 86400) + 1;
      const totalDays = Math.ceil(f.target_duration_s / 86400);
      const isLong = f.target_duration_s >= 3 * 3600; // 3h+ is "long"
      return {
        id: f.id,
        title: f.name,
        sub: isLong ? `day ${dayCount} of ${totalDays} · burp the jar` : f.notes ?? undefined,
        remaining_s,
        kind: 'ferment' as const,
        isHeat: false,
        isLong,
      };
    });

  const allItems = [...timerItems, ...fermentItems];
  // Sort: short timers first, long ferments sink to bottom
  allItems.sort((a, b) => {
    if (a.isLong && !b.isLong) return 1;
    if (!a.isLong && b.isLong) return -1;
    return a.remaining_s - b.remaining_s;
  });
  return allItems;
}

interface AddSheetState {
  label: string;
  hours: string;
  minutes: string;
  context: string;
}

export interface RailGroups {
  now: RailItem[];
  next: RailItem[];
  later: RailItem[];
}

function cookSummary(cook: Cook, formulas: Formula[], workflows: GlanceWorkflow[]): string {
  const parts: string[] = [];
  if (cook.timers.length > 0) {
    parts.push(`${cook.timers.length} timer${cook.timers.length !== 1 ? 's' : ''}`);
  }
  if (cook.probeTargetC != null) {
    parts.push(`probe ${cook.probeTargetC}°`);
  }
  const formula = cook.formulaId ? formulas.find((f) => f.id === cook.formulaId) : null;
  if (formula) {
    parts.push(`${formula.name.toLowerCase()} ×${cook.loaves ?? 1}`);
  }
  const workflow = cook.workflowId ? workflows.find((w) => w.id === cook.workflowId) : null;
  if (workflow && !formula) {
    parts.push(workflow.name.toLowerCase());
  }
  return parts.join(' · ') || 'ready when you are';
}

function latestFinishedRun(cookRuns: CookRun[]): CookRun | null {
  return cookRuns
    .filter((run) => run.finished_at != null)
    .sort((a, b) => (b.finished_at ?? 0) - (a.finished_at ?? 0))[0] ?? null;
}

function workflowForCook(cook: Cook | null, workflows: GlanceWorkflow[]): GlanceWorkflow | null {
  if (!cook?.workflowId) return null;
  return workflows.find((workflow) => workflow.id === cook.workflowId) ?? null;
}

export function Rail({
  timers,
  ferments,
  cooks,
  activeCookId,
  activeCookRunId,
  glanceStepIndex,
  formulas,
  workflows,
  cookRuns,
  now,
  onAddTimer,
  onQuickTimer,
  onPickAdd,
  onStartCook,
  onRepeatCook,
  onAdvanceCookStep,
  onFinishCook,
  onExtendTimer,
  onClearTimer,
  onStartTimer,
}: Props) {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [showChooser, setShowChooser] = useState(false);
  const [selectedCookId, setSelectedCookId] = useState<string | null>(activeCookId ?? cooks[0]?.id ?? null);
  const [finishNotes, setFinishNotes] = useState('');
  const [finishChanges, setFinishChanges] = useState('');
  const [addForm, setAddForm] = useState<AddSheetState>({ label: '', hours: '0', minutes: '5', context: '' });

  const items = buildItems(timers, ferments, now);
  const shortItems = items.filter((i) => !i.isLong);

  const hero = shortItems[0] ?? null;
  const groups = groupRailItems(items.filter((item) => item.id !== hero?.id));

  const heroTimer = hero ? timers.find((t) => t.id === hero.id) : null;

  function toggleExpand(id: string) {
    setExpandedId((prev) => (prev === id ? null : id));
  }

  const addHours = Math.min(23, Math.max(0, parseInt(addForm.hours) || 0));
  const addMinutes = Math.min(59, Math.max(0, parseInt(addForm.minutes) || 0));
  const addDurationS = addHours * 3600 + addMinutes * 60;
  const addValid = addForm.label.trim().length > 0 && addDurationS > 0;

  function handleAddSubmit() {
    if (!addValid) return;
    onAddTimer(addForm.label.trim(), addDurationS, addForm.context || undefined);
    setShowAdd(false);
    setAddForm({ label: '', hours: '0', minutes: '5', context: '' });
  }

  const isEmpty = items.length === 0;
  const selectedCook = cooks.find((cook) => cook.id === selectedCookId) ?? cooks.find((cook) => cook.id === activeCookId) ?? cooks[0] ?? null;
  const activeCook = activeCookId ? cooks.find((cook) => cook.id === activeCookId) ?? null : null;
  const activeWorkflow = workflowForCook(activeCook, workflows);
  const activeRun = activeCookRunId ? cookRuns.find((run) => run.id === activeCookRunId) : undefined;
  const lastFinished = latestFinishedRun(cookRuns);
  const activeCookRunning = Boolean(selectedCook && selectedCook.id === activeCookId);

  function openTimerSheet() {
    setShowChooser(false);
    setShowAdd(true);
  }

  function handleChooserPick(kind: AddKind) {
    if (kind === 'timer') {
      openTimerSheet();
      return;
    }
    setShowChooser(false);
    onPickAdd(kind);
  }

  function finishActiveCook() {
    onFinishCook({ notes: finishNotes.trim() || undefined, changes: finishChanges.trim() || undefined });
    setFinishNotes('');
    setFinishChanges('');
  }

  return (
    <div className="rail-screen">
      {!isEmpty && (
        <div className="rail-header">
          <span className="rail-count">{`${items.length} on the rail`}</span>
        </div>
      )}

      <div className="rail-body">
        {selectedCook && !showAdd && (
          <div className={`cook-card${!isEmpty ? ' cook-card-slim' : ''}`}>
            {cooks.length > 1 && !isEmpty ? (
              <select
                className="cook-card-select"
                value={selectedCook.id}
                onChange={(e) => setSelectedCookId(e.target.value)}
                aria-label="Choose tonight's cook"
              >
                {cooks.map((cook) => <option key={cook.id} value={cook.id}>{cook.name}</option>)}
              </select>
            ) : (
              <div className="cook-card-kicker">tonight</div>
            )}
            <div className="cook-card-main">
              <div>
                <div className="cook-card-title">{selectedCook.name}</div>
                <div className="cook-card-summary">{cookSummary(selectedCook, formulas, workflows)}</div>
              </div>
              <button
                type="button"
                className="cook-start"
                onClick={() => onStartCook(selectedCook.id)}
              >
                {activeCookRunning ? 'restart' : 'start'}
              </button>
            </div>
            {cooks.length > 1 && isEmpty && (
              <select
                className="cook-card-select cook-card-select-full"
                value={selectedCook.id}
                onChange={(e) => setSelectedCookId(e.target.value)}
                aria-label="Choose tonight's cook"
              >
                {cooks.map((cook) => <option key={cook.id} value={cook.id}>{cook.name}</option>)}
              </select>
            )}
          </div>
        )}

        {activeCook && (
          <CookSession
            cook={activeCook}
            workflow={activeWorkflow}
            glanceStepIndex={glanceStepIndex}
            run={activeRun}
            notes={finishNotes}
            changes={finishChanges}
            onNotes={setFinishNotes}
            onChanges={setFinishChanges}
            onNextStep={onAdvanceCookStep}
            onFinish={finishActiveCook}
          />
        )}

        {!activeCook && lastFinished && !showAdd && !showChooser && (
          <div className="cook-last-run">
            <div>
              <div className="cook-last-kicker">last cook</div>
              <div className="cook-last-title">{lastFinished.cookName.toLowerCase()}</div>
              <div className="cook-last-meta">
                {lastFinished.changes ? lastFinished.changes : `${lastFinished.timer_count} timer${lastFinished.timer_count !== 1 ? 's' : ''} · ${lastFinished.loaves ?? 1}×`}
              </div>
            </div>
            <button className="cook-last-repeat" onClick={() => onRepeatCook(lastFinished.cookId)}>repeat</button>
          </div>
        )}

        {/* Empty state — first run / cleared rail */}
        {isEmpty && !selectedCook && !showAdd && !showChooser && (
          <div className="rail-empty">
            <div className="rail-empty-mark" aria-hidden="true" />
            <div className="rail-empty-title">nothing on the rail</div>
            <p className="rail-empty-sub">
              timers and ferments land here as you start them — the most urgent sits up top, long ferments sink to the bottom.
            </p>
            <button className="rail-empty-add" onClick={() => setShowChooser(true)}>
              + add
            </button>
          </div>
        )}

        {/* Hero card */}
        {hero && (
          <div
            className={`hero-card${hero.remaining_s === 0 ? ' hero-done' : ''}`}
            onClick={() => {
              if (hero.kind === 'timer' && heroTimer?.status === 'idle') {
                onStartTimer(hero.id);
              } else if (hero.remaining_s === 0) {
                onClearTimer(hero.id);
              }
            }}
          >
            <div className="hero-notch hero-notch-left" />
            <div className="hero-notch hero-notch-right" />
            <div className="hero-top">
              <span className="hero-title">{hero.title}</span>
              <span className="hero-tag">{hero.remaining_s === 0 ? 'now' : 'next up'}</span>
            </div>
            {hero.sub && <div className="hero-sub">{hero.sub}</div>}
            <div className="hero-divider" />
            <div className="hero-time">{fmtSeconds(hero.remaining_s)}</div>
            <div className="hero-caption">
              {hero.remaining_s === 0 ? 'needs you — tap to clear' : 'tap to clear when handled'}
            </div>
          </div>
        )}

        <RailGroup title="now" items={groups.now} timers={timers} expandedId={expandedId} onToggle={toggleExpand} onExtendTimer={onExtendTimer} onClearTimer={onClearTimer} onStartTimer={onStartTimer} />
        <RailGroup title="next" items={groups.next} timers={timers} expandedId={expandedId} onToggle={toggleExpand} onExtendTimer={onExtendTimer} onClearTimer={onClearTimer} onStartTimer={onStartTimer} />
        <RailGroup title="later" items={groups.later} timers={timers} expandedId={expandedId} onToggle={toggleExpand} onExtendTimer={onExtendTimer} onClearTimer={onClearTimer} onStartTimer={onStartTimer} />

        {/* Quick timers — one tap starts a running timer, no form */}
        {!showAdd && !showChooser && (
          <div className="quick-timers">
            <span className="quick-timers-label">quick</span>
            {[['5 min', 300], ['10 min', 600], ['15 min', 900], ['20 min', 1200]].map(([label, secs]) => (
              <button
                key={label}
                type="button"
                className="quick-timer"
                onClick={() => onQuickTimer(label as string, secs as number)}
              >
                {(secs as number) / 60}m
              </button>
            ))}
          </div>
        )}

        {/* Add timer row */}
        {!showAdd && !showChooser && (
          <button className="add-ticket-row" onClick={() => setShowChooser(true)}>
            + add
          </button>
        )}

        {showChooser && (
          <AddChooser
            onPick={handleChooserPick}
            onClose={() => setShowChooser(false)}
          />
        )}

        {showAdd && (
          <div className="add-sheet">
            <input
              className="add-input"
              placeholder="what is it?"
              value={addForm.label}
              onChange={(e) => setAddForm((s) => ({ ...s, label: e.target.value }))}
              autoFocus
            />
            <div className="add-duration-row">
              <input
                className="add-input add-input-short"
                type="number"
                min="0"
                max="23"
                value={addForm.hours}
                onChange={(e) => setAddForm((s) => ({ ...s, hours: e.target.value }))}
              />
              <span className="add-unit">h</span>
              <input
                className="add-input add-input-short"
                type="number"
                min="0"
                max="59"
                value={addForm.minutes}
                onChange={(e) => setAddForm((s) => ({ ...s, minutes: e.target.value }))}
              />
              <span className="add-unit">min</span>
            </div>
            <input
              className="add-input"
              placeholder="context (optional — 'oven' for heat tint)"
              value={addForm.context}
              onChange={(e) => setAddForm((s) => ({ ...s, context: e.target.value }))}
            />
            <div className="add-sheet-actions">
              <button className="ticket-btn ticket-btn-extend" onClick={() => setShowAdd(false)}>cancel</button>
              <button className="ticket-btn ticket-btn-done" onClick={handleAddSubmit} disabled={!addValid}>add</button>
            </div>
            {!addValid && (
              <div className="add-hint">
                {addForm.label.trim().length === 0 ? 'name it, then set a time' : 'set a time above 0:00'}
              </div>
            )}
          </div>
        )}

        {/* Kitchen note slot (mobile) */}
        {!isEmpty && (
          <div className="rail-footer">
            tickets fall away as you clear them · long ferments sink to the bottom
          </div>
        )}
      </div>
    </div>
  );
}

function CookSession({
  cook,
  workflow,
  glanceStepIndex,
  run,
  notes,
  changes,
  onNotes,
  onChanges,
  onNextStep,
  onFinish,
}: {
  cook: Cook;
  workflow: GlanceWorkflow | null;
  glanceStepIndex: number;
  run?: CookRun;
  notes: string;
  changes: string;
  onNotes: (value: string) => void;
  onChanges: (value: string) => void;
  onNextStep: () => void;
  onFinish: () => void;
}) {
  const steps = workflow?.steps ?? [];
  const safeIndex = steps.length > 0 ? Math.min(steps.length - 1, Math.max(0, glanceStepIndex)) : 0;
  const current = steps[safeIndex];
  const startedAt = run?.started_at ? new Date(run.started_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';

  return (
    <div className="cook-session">
      <div className="cook-session-head">
        <div>
          <div className="cook-session-kicker">cooking now {startedAt && `· ${startedAt}`}</div>
          <div className="cook-session-title">{cook.name.toLowerCase()}</div>
        </div>
        <button type="button" className="cook-session-finish" onClick={onFinish}>finish</button>
      </div>

      {cook.prep && cook.prep.length > 0 && (
        <div className="cook-prep-list">
          <span className="cook-prep-label">prep</span>
          {cook.prep.slice(0, 4).map((task) => (
            <div key={`${task.label}-${task.when ?? ''}`} className="cook-prep-item">
              <span>{task.label}</span>
              {task.when && <em>{task.when}</em>}
            </div>
          ))}
        </div>
      )}

      {current && (
        <div className="cook-step-now">
          <div className="cook-step-count">step {safeIndex + 1} of {steps.length}</div>
          <div className="cook-step-word">{current.word}</div>
          <div className="cook-step-line">{current.line}</div>
          <button type="button" className="cook-step-next" onClick={onNextStep}>
            {safeIndex >= steps.length - 1 ? 'back to first step' : 'next step'}
          </button>
        </div>
      )}

      <div className="cook-session-notes">
        <input value={changes} onChange={(e) => onChanges(e.target.value)} placeholder="what changed this time?" />
        <input value={notes} onChange={(e) => onNotes(e.target.value)} placeholder="actual timing, pull temp, notes" />
      </div>
    </div>
  );
}

function RailGroup({
  title,
  items,
  timers,
  expandedId,
  onToggle,
  onExtendTimer,
  onClearTimer,
  onStartTimer,
}: {
  title: 'now' | 'next' | 'later';
  items: RailItem[];
  timers: Timer[];
  expandedId: string | null;
  onToggle: (id: string) => void;
  onExtendTimer: (id: string) => void;
  onClearTimer: (id: string) => void;
  onStartTimer: (id: string) => void;
}) {
  if (items.length === 0) return null;
  return (
    <section className="rail-group">
      <div className="rail-group-label">{title}</div>
      {items.map((item) => (
        <TicketCard
          key={item.id}
          item={item}
          timer={item.kind === 'timer' ? timers.find((t) => t.id === item.id) : undefined}
          expanded={expandedId === item.id}
          onToggle={onToggle}
          onExtendTimer={onExtendTimer}
          onClearTimer={onClearTimer}
          onStartTimer={onStartTimer}
        />
      ))}
    </section>
  );
}

function TicketCard({
  item,
  timer,
  expanded,
  onToggle,
  onExtendTimer,
  onClearTimer,
  onStartTimer,
}: {
  item: RailItem;
  timer?: Timer;
  expanded: boolean;
  onToggle: (id: string) => void;
  onExtendTimer: (id: string) => void;
  onClearTimer: (id: string) => void;
  onStartTimer: (id: string) => void;
}) {
  return (
    <div
      className={`ticket${item.isHeat ? ' ticket-heat' : ''}${item.isLong ? ' ticket-long' : ''}`}
      onClick={() => onToggle(item.id)}
    >
      <div className="ticket-row">
        <div className="ticket-left">
          <div className="ticket-title">{item.title}</div>
          {item.sub && <div className="ticket-sub">{item.sub}</div>}
        </div>
        <div className={`ticket-time${item.isHeat ? ' ticket-time-heat' : item.isLong ? ' ticket-time-long' : ''}`}>
          {fmtSeconds(item.remaining_s)}
        </div>
      </div>
      {expanded && (
        <div className="ticket-actions">
          <button
            className="ticket-btn ticket-btn-extend"
            onClick={(e) => { e.stopPropagation(); onExtendTimer(item.id); }}
          >
            +1:00
          </button>
          <button
            className="ticket-btn ticket-btn-done"
            onClick={(e) => { e.stopPropagation(); onClearTimer(item.id); }}
          >
            done
          </button>
        </div>
      )}
      {expanded && timer?.status === 'idle' && (
        <button
          className="ticket-btn ticket-btn-start"
          onClick={(e) => { e.stopPropagation(); onStartTimer(item.id); }}
        >
          start
        </button>
      )}
    </div>
  );
}

// ─── Rail sort helpers (exported for tests) ───────────────────

export function sortRailItems(items: RailItem[]): RailItem[] {
  return [...items].sort((a, b) => {
    if (a.isLong && !b.isLong) return 1;
    if (!a.isLong && b.isLong) return -1;
    return a.remaining_s - b.remaining_s;
  });
}

export function heroFromItems(items: RailItem[]): RailItem | null {
  const sorted = sortRailItems(items);
  return sorted.find((i) => !i.isLong) ?? null;
}

export function groupRailItems(items: RailItem[]): RailGroups {
  const sorted = sortRailItems(items);
  return {
    now: sorted.filter((item) => item.remaining_s <= 0),
    next: sorted.filter((item) => item.remaining_s > 0 && !item.isLong && item.remaining_s <= 3600),
    later: sorted.filter((item) => item.isLong || item.remaining_s > 3600),
  };
}

export { newId };
