/**
 * Plan — "Your block" screen (dc screen 05, exact match).
 *
 * Data flow:
 *   programs (from lift-state) → first program = active block
 *   getProgramWeeks(db, programId) → ProgramWeek[] (week cards)
 *   getProgramSessions(db, programId) → ProgramSession[] (day dots)
 *
 * Week cards: one per program_week, showing "Week N" (weekIndex+1),
 * date range, CURRENT badge (active week), DELOAD badge (is_deload),
 * and a row of 7 day-cells showing sport-colored dots per modality.
 *
 * Regenerate block: calls generatePlan → planToProgramRows → insertProgram → refresh.
 */

import { useCallback, useEffect, useState } from 'react';
import { useLift } from '../state/lift-state.tsx';
import { getProgramWeeks, getProgramSessions, insertProgram, insertTemplate } from '../db/queries.ts';
import type { ProgramWeek, ProgramSession } from '../db/schema.ts';
import type { Modality } from '../engine/types.ts';
import { getActiveWeekIndex } from '../lib/plan-view.ts';
import { buildPersonalizedPlan } from '../lib/coach-plan.ts';
import { emitTrainingPlanGenerated } from '../lib/intent-bus.ts';
import { backupController } from '../backup/controller.ts';
import { DaySplitPanel } from '../components/DaySplitPanel.tsx';

// ─── Day-cell modality dots ───────────────────────────────────────────────────

const MODALITY_COLORS: Record<Modality | 'rest', string> = {
  lift: 'var(--lift-accent)',
  run: 'var(--lift-run)',
  swim: 'var(--lift-swim)',
  mobility: 'var(--lift-mobility)',
  ride: 'var(--lift-ride)',
  walk: 'var(--lift-run)',
  rest: 'transparent',
};

/** Dot/glyph for a single day cell in the week card. */
function DayCell({
  modality,
  isToday,
  isPast,
  isSelected,
  onSelect,
}: {
  modality: Modality | 'rest';
  isToday: boolean;
  isPast: boolean;
  isSelected: boolean;
  onSelect: () => void;
}) {
  const color = MODALITY_COLORS[modality];
  const isRest = modality === 'rest';

  return (
    <button
      type="button"
      className={[
        'lift-plan__day-cell',
        isToday ? 'lift-plan__day-cell--today' : '',
        isPast ? 'lift-plan__day-cell--past' : '',
        isSelected ? 'lift-plan__day-cell--selected' : '',
      ].filter(Boolean).join(' ')}
      aria-label={isRest ? 'Rest' : modality}
      aria-pressed={isSelected}
      onClick={onSelect}
    >
      {isRest ? (
        <span className="lift-plan__day-dash">—</span>
      ) : (
        <span
          className="lift-plan__day-dot"
          style={{ background: color, opacity: isPast ? 0.45 : 1 }}
        />
      )}
    </button>
  );
}

// ─── Format date range ────────────────────────────────────────────────────────

const MONTH_ABBR = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

function formatDateRange(from: string | null, to: string | null): string {
  if (!from || !to) return '';
  const f = new Date(`${from}T12:00:00`);
  const t = new Date(`${to}T12:00:00`);
  const fMonth = MONTH_ABBR[f.getMonth()];
  const tMonth = MONTH_ABBR[t.getMonth()];
  if (f.getMonth() === t.getMonth()) {
    return `${fMonth} ${f.getDate()}–${t.getDate()}`;
  }
  return `${fMonth} ${f.getDate()}–${tMonth} ${t.getDate()}`;
}

// ─── Derive subtitle counts from sessions + weeks ─────────────────────────────

interface BlockStats {
  totalWeeks: number;
  liftDaysPerWeek: number;
  cardioDaysPerWeek: number;
  deloadWeekNumber: number | null;
}

function deriveBlockStats(
  programWeeks: number,
  sessions: ProgramSession[],
  weeks: ProgramWeek[],
): BlockStats {
  const liftDays = sessions.filter((s) => (s.modality ?? 'lift') === 'lift').length;
  const cardioDays = sessions.filter((s) => {
    const m = s.modality ?? 'lift';
    return m !== 'lift';
  }).length;

  const deloadWeek = weeks.find((w) => w.is_deload);
  const deloadWeekNumber = deloadWeek ? deloadWeek.week_index + 1 : null;

  return {
    totalWeeks: programWeeks,
    liftDaysPerWeek: liftDays,
    cardioDaysPerWeek: cardioDays,
    deloadWeekNumber,
  };
}

function buildSubtitle(stats: BlockStats): string {
  const parts: string[] = [`${stats.totalWeeks} wk`];
  if (stats.liftDaysPerWeek > 0) parts.push(`str ${stats.liftDaysPerWeek}×`);
  if (stats.cardioDaysPerWeek > 0) parts.push(`cardio ${stats.cardioDaysPerWeek}×`);
  if (stats.deloadWeekNumber) parts.push(`deload wk ${stats.deloadWeekNumber}`);
  return parts.join(' · ');
}

// ─── Session map for a given week ─────────────────────────────────────────────

/**
 * Map sessions (canonical rotation, 7-slot index from day_index) into a
 * 7-slot array where each slot is the modality for that day of the week,
 * or 'rest' if no session.
 */
function sessionsToWeekSlots(
  sessions: ProgramSession[],
): Array<Modality | 'rest'> {
  const slots: Array<Modality | 'rest'> = Array(7).fill('rest');
  for (const s of sessions) {
    const idx = s.day_index % 7;
    slots[idx] = (s.modality ?? 'lift') as Modality;
  }
  return slots;
}

// ─── Today's index ────────────────────────────────────────────────────────────

function getTodayWeekSlotIndex(): number {
  const d = new Date();
  const js = d.getDay(); // 0=Sun
  return js === 0 ? 6 : js - 1; // Mon=0, Sun=6
}

// ─── Week card ────────────────────────────────────────────────────────────────

function WeekCard({
  week,
  sessions,
  isCurrent,
  isPast,
  todaySlot,
  programStartDate,
  selectedDay,
  onSelectDay,
}: {
  week: ProgramWeek;
  sessions: ProgramSession[];
  isCurrent: boolean;
  isPast: boolean;
  todaySlot: number;
  programStartDate: string | null;
  selectedDay: number;
  onSelectDay: (dayIndex: number) => void;
}) {
  // Compute date range from program start + week offset.
  let dateRange = '';
  if (programStartDate) {
    const start = new Date(`${programStartDate}T12:00:00`);
    const weekStart = new Date(start.getTime() + week.week_index * 7 * 86400000);
    const weekEnd = new Date(weekStart.getTime() + 6 * 86400000);
    dateRange = formatDateRange(
      weekStart.toISOString().slice(0, 10),
      weekEnd.toISOString().slice(0, 10),
    );
  }
  const slots = sessionsToWeekSlots(sessions);

  return (
    <div
      className={[
        'lift-plan__week-card',
        isCurrent ? 'lift-plan__week-card--current' : '',
        isPast ? 'lift-plan__week-card--past' : '',
      ].filter(Boolean).join(' ')}
    >
      {/* Week header row */}
      <div className="lift-plan__week-head">
        <div className="lift-plan__week-title-row">
          <span className="lift-plan__week-label">Week {week.week_index + 1}</span>
          {isCurrent && (
            <span className="lift-plan__badge lift-plan__badge--current">CURRENT</span>
          )}
          {week.is_deload === 1 && (
            <span className="lift-plan__badge lift-plan__badge--deload">DELOAD</span>
          )}
        </div>
        {dateRange && (
          <span className="lift-plan__date-range">{dateRange}</span>
        )}
      </div>

      {/* Day cells — 7 slots */}
      <div className="lift-plan__days-row">
        {slots.map((modality, i) => (
          <DayCell
            key={i}
            modality={modality}
            isToday={isCurrent && i === todaySlot}
            isPast={isPast}
            isSelected={isCurrent && i === selectedDay}
            onSelect={() => onSelectDay(i)}
          />
        ))}
      </div>
    </div>
  );
}

// ─── Legend ───────────────────────────────────────────────────────────────────

function Legend() {
  const items: Array<{ label: string; color: string }> = [
    { label: 'Lift', color: 'var(--lift-accent)' },
    { label: 'Run', color: 'var(--lift-run)' },
    { label: 'Swim', color: 'var(--lift-swim)' },
    { label: 'Mobility', color: 'var(--lift-mobility)' },
  ];
  return (
    <div className="lift-plan__legend">
      {items.map(({ label, color }) => (
        <span key={label} className="lift-plan__legend-item">
          <span className="lift-plan__legend-dot" style={{ background: color }} />
          {label}
        </span>
      ))}
    </div>
  );
}

// ─── Main Plan page ───────────────────────────────────────────────────────────

export function PlanPage() {
  const lift = useLift();
  const { db, programs, refresh } = lift;

  const [programWeeks, setProgramWeeks] = useState<ProgramWeek[]>([]);
  const [sessions, setSessions] = useState<ProgramSession[]>([]);
  const [isRegenerating, setIsRegenerating] = useState(false);
  const [selectedDay, setSelectedDay] = useState(getTodayWeekSlotIndex);

  // The active program is always the most recently created one.
  const activeProgram = programs[0] ?? null;

  // Load weeks + sessions whenever active program changes.
  useEffect(() => {
    if (!activeProgram) {
      setProgramWeeks([]);
      setSessions([]);
      return;
    }
    let cancelled = false;
    (async () => {
      const [weeks, sess] = await Promise.all([
        getProgramWeeks(db, activeProgram.id),
        getProgramSessions(db, activeProgram.id),
      ]);
      if (!cancelled) {
        setProgramWeeks(weeks);
        setSessions(sess);
      }
    })();
    return () => { cancelled = true; };
  }, [db, activeProgram]);

  // Regenerate: use the saved coach profile and write a concrete program.
  const handleRegenerate = useCallback(async () => {
    setIsRegenerating(true);
    try {
      const now = new Date();
      const profile = lift.profile ?? {
        name: 'Athlete',
        goal: 'muscle',
        daysPerWeek: 3,
        sports: ['lift'],
      };
      const built = buildPersonalizedPlan({
        profile,
        exercises: lift.exercises,
        now,
      });
      for (const bundle of built.templates) {
        await insertTemplate(db, bundle.template, bundle.steps);
      }
      await insertProgram(db, built.rows.program, built.rows.weeks, built.rows.sessions);
      emitTrainingPlanGenerated({
        planId: built.plan.id,
        goal: built.plan.goal,
        daysPerWeek: built.plan.daysPerWeek,
        blockLengthWeeks: built.plan.blockLengthWeeks,
        constraintCount: profile.constraints?.length ?? 0,
        preferenceCount: profile.exercisePreferences?.length ?? 0,
        generatedAt: now.toISOString(),
      });
      backupController.notifyChange();
      await refresh();
    } finally {
      setIsRegenerating(false);
    }
  }, [db, lift.exercises, lift.profile, refresh]);

  const activeWeekIndex = getActiveWeekIndex(programWeeks);
  const todaySlot = getTodayWeekSlotIndex();

  // Derive subtitle stats from the canonical sessions list + weeks.
  const stats = deriveBlockStats(
    activeProgram?.weeks ?? 0,
    sessions,
    programWeeks,
  );
  const subtitle = buildSubtitle(stats);

  // Empty state.
  if (!activeProgram) {
    return (
      <div className="lift-page">
        <header className="lift-plan__head">
          <p className="lift-section-label">YOUR BLOCK</p>
          <h1 className="lift-h1">No block yet</h1>
        </header>
        <p className="lift-empty">Generate a personalised training block to see your plan here.</p>
        <button
          type="button"
          className="lift-plan__regen-btn"
          onClick={handleRegenerate}
          disabled={isRegenerating}
        >
          {isRegenerating ? 'Building…' : 'Generate block'}
        </button>
      </div>
    );
  }

  return (
    <div className="lift-page">
      {/* Header */}
      <header className="lift-plan__head">
        <p className="lift-section-label">YOUR BLOCK</p>
        <h1 className="lift-plan__title">{activeProgram.name}</h1>
        {subtitle && (
          <p className="lift-plan__subtitle">{subtitle}</p>
        )}
      </header>

      {/* Week cards */}
      <div className="lift-plan__weeks">
        {programWeeks.map((week) => {
          const isCurrent = week.week_index === activeWeekIndex;
          const isPast = week.week_index < activeWeekIndex;
          // Use program created_at as the block start anchor (Mon of that week).
          const programCreatedAt = activeProgram?.created_at ?? null;
          // Find Monday of the week the program was created.
          let programStartDate: string | null = null;
          if (programCreatedAt) {
            const d = new Date(programCreatedAt);
            const jsDay = d.getDay();
            const daysFromMon = jsDay === 0 ? 6 : jsDay - 1;
            const mon = new Date(d.getTime() - daysFromMon * 86400000);
            programStartDate = mon.toISOString().slice(0, 10);
          }
          return (
            <WeekCard
              key={week.id}
              week={week}
              sessions={sessions}
              isCurrent={isCurrent}
              isPast={isPast}
              todaySlot={todaySlot}
              programStartDate={programStartDate}
              selectedDay={selectedDay}
              onSelectDay={setSelectedDay}
            />
          );
        })}
      </div>

      {/* Selected-day split: what it trains + why it's placed here */}
      <DaySplitPanel dayIndex={selectedDay} />

      {/* Legend */}
      <Legend />

      {/* Coach note */}
      <p className="lift-plan__coach-note">
        <em>I build the block around your constraints, weak spots, and what you actually complete.</em>
      </p>

      {/* Regenerate button */}
      <button
        type="button"
        className="lift-plan__regen-btn"
        onClick={handleRegenerate}
        disabled={isRegenerating}
      >
        {isRegenerating ? 'Building block…' : 'Regenerate block'}
      </button>
    </div>
  );
}
