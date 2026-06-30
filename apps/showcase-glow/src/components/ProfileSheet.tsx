import { useState } from 'react';
import { Sheet } from './Sheet.tsx';
import { CheckIcon, TrashIcon } from './icons.tsx';
import type { Store } from '../store.ts';
import {
  CONCERNS,
  CONCERN_LABELS,
  GOALS,
  GOAL_LABELS,
  MAX_GOALS,
  SKIN_TYPES,
  SKIN_TYPE_LABELS,
  type AvoidItem,
  type Concern,
  type GoalKey,
  type SkinType,
} from '../db/schema.ts';

export function ProfileSheet({ store, onClose }: { store: Store; onClose(): void }) {
  const [skinType, setSkinType] = useState<SkinType | null>(store.profile.skinType);
  const [concerns, setConcerns] = useState<Concern[]>(store.profile.concerns);
  const [goals, setGoals] = useState<GoalKey[]>(store.goals);
  const [notes, setNotes] = useState(store.profile.sensitivityNotes);
  const [avoid, setAvoid] = useState<AvoidItem[]>(store.avoid);
  const [customAvoid, setCustomAvoid] = useState('');
  const [saving, setSaving] = useState(false);

  const toggleConcern = (c: Concern) =>
    setConcerns((p) => (p.includes(c) ? p.filter((x) => x !== c) : [...p, c]));
  const toggleGoal = (g: GoalKey) =>
    setGoals((p) => {
      if (p.includes(g)) return p.filter((x) => x !== g);
      if (p.length >= MAX_GOALS) return p;
      return [...p, g];
    });
  const removeAvoid = (item: AvoidItem) =>
    setAvoid((p) => p.filter((a) => !(a.kind === item.kind && a.value === item.value)));
  const addCustom = () => {
    const v = customAvoid.trim();
    if (!v) return;
    if (!avoid.some((a) => a.kind === 'custom' && a.value.toLowerCase() === v.toLowerCase())) {
      setAvoid((p) => [...p, { kind: 'custom', value: v, label: v }]);
    }
    setCustomAvoid('');
  };

  const save = async () => {
    setSaving(true);
    await store.updateProfile({ skinType, concerns, sensitivityNotes: notes.trim() }, goals);
    await store.setAvoid(avoid);
    setSaving(false);
    onClose();
  };

  return (
    <Sheet title="Your skin profile" onClose={onClose}>
      <div className="field">
        <label className="field__label">Skin type</label>
        <div className="type-grid" style={{ padding: 0 }}>
          {SKIN_TYPES.map((t) => (
            <button key={t} type="button" className={`type-card${skinType === t ? ' type-card--on' : ''}`} onClick={() => setSkinType(t)}>
              {skinType === t && (
                <span className="type-card__tick"><CheckIcon size={9} /></span>
              )}
              <div className="type-card__name">{SKIN_TYPE_LABELS[t]}</div>
            </button>
          ))}
        </div>
      </div>

      <div className="field">
        <label className="field__label">Concerns</label>
        <div className="chips">
          {CONCERNS.map((c) => (
            <button key={c} type="button" className={`chip${concerns.includes(c) ? ' chip--on' : ''}`} onClick={() => toggleConcern(c)}>
              {CONCERN_LABELS[c]}
            </button>
          ))}
        </div>
      </div>

      <div className="field">
        <label className="field__label">Goals <span className="field__hint">up to {MAX_GOALS}</span></label>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {GOALS.map((g) => {
            const rank = goals.indexOf(g);
            const on = rank >= 0;
            return (
              <button key={g} type="button" className={`goal-card${on ? ' goal-card--on' : ''}`} onClick={() => toggleGoal(g)} disabled={!on && goals.length >= MAX_GOALS} style={!on && goals.length >= MAX_GOALS ? { opacity: 0.45 } : undefined}>
                <div className="goal-card__rank">{on ? rank + 1 : ''}</div>
                <div style={{ flex: 1 }}>
                  <div className="goal-card__name">{GOAL_LABELS[g]}</div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      <div className="field">
        <label className="field__label">Ingredients to avoid</label>
        {avoid.length > 0 ? (
          <div className="chips" style={{ marginBottom: 10 }}>
            {avoid.map((a) => (
              <span key={`${a.kind}:${a.value}`} className="avoid-tag" style={{ paddingRight: 4 }}>
                {a.label}
                <button type="button" aria-label={`Remove ${a.label}`} onClick={() => removeAvoid(a)} style={{ background: 'none', border: 'none', cursor: 'pointer', display: 'inline-flex', color: 'var(--hard-text)', padding: 2 }}>
                  <TrashIcon size={12} />
                </button>
              </span>
            ))}
          </div>
        ) : (
          <p style={{ fontSize: 12, color: 'var(--faint)', margin: '0 0 10px', lineHeight: 1.5 }}>
            Nothing yet. Add a name below, or tap any ingredient in <b>Learn</b> and choose “add to my avoid-list”.
          </p>
        )}
        <div className="btn-row">
          <input className="input" style={{ flex: 1 }} placeholder="e.g. SLS, lanolin…" value={customAvoid} onChange={(e) => setCustomAvoid(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') addCustom(); }} />
          <button type="button" className="btn-ghost" style={{ width: 'auto', flex: '0 0 auto', padding: '0 16px' }} onClick={addCustom}>Add</button>
        </div>
      </div>

      <div className="field">
        <label className="field__label">Sensitivity notes <span className="field__hint">private</span></label>
        <textarea className="textarea" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Anything your skin reacts to…" />
      </div>

      <div className="sheet-actions">
        <button className="btn-primary" type="button" onClick={save} disabled={saving}>
          {saving ? 'Saving…' : 'Save profile'}
        </button>
      </div>
    </Sheet>
  );
}
