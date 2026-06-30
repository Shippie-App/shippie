import { useMemo, useState } from 'react';
import { StatusBar, DotsIcon, PlusIcon, WarnIcon, ChevronUp, ChevronDown } from './icons.tsx';
import { StepSheet } from './StepSheet.tsx';
import type { Store } from '../store.ts';
import { TIME_OF_DAY_LABELS, PRODUCT_CATEGORY_LABELS, type RoutineStep, type TimeOfDay } from '../db/schema.ts';
import { checkConflicts } from '../lib/conflicts.ts';
import { routineItem, stepsForTime } from '../lib/routine.ts';
import { isSensitiveProfile } from '../lib/recommendations.ts';
import { matchAvoid, targetFromKeys } from '../lib/avoid.ts';
import type { RoutineStepInput } from '../db/queries.ts';

export function RoutineScreen({ store, onOpenIngredient }: { store: Store; onOpenIngredient(key: string): void }) {
  const [tod, setTod] = useState<TimeOfDay>('am');
  const [editing, setEditing] = useState<RoutineStep | null>(null);
  const [adding, setAdding] = useState(false);

  const steps = useMemo(() => stepsForTime(store.routine, tod), [store.routine, tod]);
  const sensitive = isSensitiveProfile([...store.profile.concerns, ...store.goals]);
  const conflicts = useMemo(
    () => checkConflicts(steps.map(routineItem), { sensitive }),
    [steps, sensitive],
  );
  const conflictedIds = new Set(conflicts.flatMap((c) => c.itemIds));

  const onSave = (input: RoutineStepInput, id?: string) => {
    if (id) void store.updateRoutineStep(id, input);
    else void store.addRoutineStep(input);
    setAdding(false);
    setEditing(null);
  };

  return (
    <div className="screen">
      <StatusBar />
      <div className="screen__scroll">
        <div className="screen-head">
          <h1>My Routine</h1>
          <span className="iconbtn" aria-hidden="true">
            <DotsIcon />
          </span>
        </div>

        <div className="seg">
          {(['am', 'pm'] as TimeOfDay[]).map((t) => (
            <button key={t} type="button" className={`seg__btn${tod === t ? ' seg__btn--on' : ''}`} onClick={() => setTod(t)}>
              {t.toUpperCase()}
            </button>
          ))}
        </div>

        {steps.length === 0 ? (
          <div className="empty">
            <div className="empty__icon">
              <PlusIcon size={28} stroke="var(--accent)" strokeWidth={1.4} />
            </div>
            <h3>No {TIME_OF_DAY_LABELS[tod]} steps yet</h3>
            <p>Add your first step to build a {tod === 'am' ? 'morning' : 'evening'} routine. Glow checks it for conflicts automatically.</p>
            <button className="btn-primary" type="button" onClick={() => setAdding(true)}>
              Add a step
            </button>
          </div>
        ) : (
          <div className="routine-list">
            {steps.map((s, i) => {
              const conflict = conflictedIds.has(s.id);
              const item = routineItem(s);
              const avoided = matchAvoid(targetFromKeys(item.actives, [s.name]), store.avoid).length > 0;
              return (
                <div key={s.id} className={`step${conflict ? ' step--conflict' : ''}`}>
                  <div className={`step__num${conflict ? ' step__num--conflict' : ''}`}>{i + 1}</div>
                  <button
                    type="button"
                    className="step__main"
                    style={{ background: 'none', border: 'none', padding: 0, textAlign: 'left', cursor: 'pointer' }}
                    onClick={() => setEditing(s)}
                  >
                    <div className="step__name">{s.name}</div>
                    <div className="step__cat">
                      {avoided && <span className="avoid-tag" style={{ marginRight: 6 }}>avoid-list</span>}
                      {s.category ? PRODUCT_CATEGORY_LABELS[s.category] : 'Step'}
                    </div>
                  </button>
                  <span className={`pill${s.time_of_day === 'both' ? '' : ' pill--am'}`}>
                    {TIME_OF_DAY_LABELS[s.time_of_day ?? 'both']}
                  </span>
                  <div className="step__actions">
                    <button type="button" className="step__act" disabled={i === 0} onClick={() => store.reorderStep(s.id, 'up')} aria-label="Move up">
                      <ChevronUp />
                    </button>
                    <button type="button" className="step__act" disabled={i === steps.length - 1} onClick={() => store.reorderStep(s.id, 'down')} aria-label="Move down">
                      <ChevronDown />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {conflicts.map((c, i) => (
          <div key={i} className={`conflict conflict--${c.severity}`}>
            <span className="conflict__icon">
              <WarnIcon stroke={c.severity === 'hard' ? '#C44A3A' : '#C4872A'} />
            </span>
            <div>
              <div className="conflict__sev">
                <span className="conflict__dot" />
                {c.severity === 'hard' ? 'Hard conflict' : 'Caution'}
              </div>
              <div className="conflict__text">
                {c.detail} {c.suggestion}
              </div>
            </div>
          </div>
        ))}

        <div style={{ height: 120 }} />
      </div>

      {steps.length > 0 && (
        <button type="button" className="fab" aria-label="Add step" onClick={() => setAdding(true)}>
          <PlusIcon />
        </button>
      )}

      {(adding || editing) && (
        <StepSheet
          initial={editing}
          products={store.products.filter((p) => p.status !== 'archived')}
          avoid={store.avoid}
          defaultTime={tod}
          onClose={() => {
            setAdding(false);
            setEditing(null);
          }}
          onSave={onSave}
          onOpenIngredient={onOpenIngredient}
          onDelete={(id) => {
            void store.deleteRoutineStep(id);
            setEditing(null);
          }}
        />
      )}
    </div>
  );
}
