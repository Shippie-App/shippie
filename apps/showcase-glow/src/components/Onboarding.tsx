import { useState } from 'react';
import { StatusBar, Botanical, CheckIcon, CameraIcon } from './icons.tsx';
import { SafetyNote } from './SafetyNote.tsx';
import {
  CONCERNS,
  CONCERN_LABELS,
  GOALS,
  GOAL_BLURBS,
  GOAL_LABELS,
  MAX_GOALS,
  SKIN_TYPES,
  SKIN_TYPE_BLURBS,
  SKIN_TYPE_LABELS,
  type Concern,
  type GoalKey,
  type SkinType,
  type SkinProfileView,
} from '../db/schema.ts';

interface OnboardingProps {
  onComplete(profile: SkinProfileView, goals: GoalKey[], aiConsent: boolean): void;
}

export function Onboarding({ onComplete }: OnboardingProps) {
  const [step, setStep] = useState(0);
  const [skinType, setSkinType] = useState<SkinType | null>(null);
  const [concerns, setConcerns] = useState<Concern[]>([]);
  const [goals, setGoals] = useState<GoalKey[]>([]);
  const [aiConsent, setAiConsent] = useState(false);
  const [notes, setNotes] = useState('');

  const toggleConcern = (c: Concern) =>
    setConcerns((prev) => (prev.includes(c) ? prev.filter((x) => x !== c) : [...prev, c]));

  const toggleGoal = (g: GoalKey) =>
    setGoals((prev) => {
      if (prev.includes(g)) return prev.filter((x) => x !== g);
      if (prev.length >= MAX_GOALS) return prev;
      return [...prev, g];
    });

  const canContinue = step === 0 ? skinType !== null : step === 1 ? goals.length > 0 : true;

  const next = () => {
    if (step < 2) setStep(step + 1);
    else onComplete({ skinType, concerns, sensitivityNotes: notes.trim() }, goals, aiConsent);
  };

  return (
    <div className="screen">
      <StatusBar />
      <div className="ob">
        <div className="ob__brand">
          <span>glow</span>
        </div>
        <div className="ob__progress">
          <div className="ob__bars">
            {[0, 1, 2].map((i) => (
              <div key={i} className={`ob__bar${i <= step ? ' ob__bar--on' : ''}`} />
            ))}
          </div>
          <div className="eyebrow" style={{ margin: 0 }}>
            Step {step + 1} of 3
          </div>
        </div>

        {step === 0 && (
          <>
            <div className="ob__head">
              <h2>
                What's your
                <br />
                skin type?
              </h2>
              <p>This shapes your ingredient profile and routine structure.</p>
            </div>
            <div className="type-grid">
              {SKIN_TYPES.map((t) => (
                <button
                  key={t}
                  className={`type-card${skinType === t ? ' type-card--on' : ''}`}
                  onClick={() => setSkinType(t)}
                  type="button"
                >
                  {skinType === t && (
                    <span className="type-card__tick">
                      <CheckIcon size={9} />
                    </span>
                  )}
                  <div className="type-card__name">{SKIN_TYPE_LABELS[t]}</div>
                  <div className="type-card__blurb">{SKIN_TYPE_BLURBS[t]}</div>
                </button>
              ))}
            </div>
            <div className="section" style={{ paddingTop: 24 }}>
              <div className="field-label">Secondary concerns</div>
              <div className="chips">
                {CONCERNS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    className={`chip${concerns.includes(c) ? ' chip--on' : ''}`}
                    onClick={() => toggleConcern(c)}
                  >
                    {CONCERN_LABELS[c]}
                  </button>
                ))}
              </div>
            </div>
            <Botanical />
          </>
        )}

        {step === 1 && (
          <>
            <div className="ob__head">
              <h2>
                What are your
                <br />
                skin goals?
              </h2>
              <p>Select up to three. These shape your ingredient priorities.</p>
            </div>
            <div className="goal-list">
              {GOALS.map((g) => {
                const rank = goals.indexOf(g);
                const on = rank >= 0;
                return (
                  <button
                    key={g}
                    type="button"
                    className={`goal-card${on ? ' goal-card--on' : ''}`}
                    onClick={() => toggleGoal(g)}
                    disabled={!on && goals.length >= MAX_GOALS}
                    style={!on && goals.length >= MAX_GOALS ? { opacity: 0.45 } : undefined}
                  >
                    <div className="goal-card__rank">{on ? rank + 1 : ''}</div>
                    <div style={{ flex: 1 }}>
                      <div className="goal-card__name">{GOAL_LABELS[g]}</div>
                      <div className="goal-card__blurb">{GOAL_BLURBS[g]}</div>
                    </div>
                  </button>
                );
              })}
            </div>
          </>
        )}

        {step === 2 && (
          <>
            <div className="ob__head">
              <h2>
                A note on
                <br />
                privacy & AI
              </h2>
              <p>Everything you log stays on your device. AI is entirely optional.</p>
            </div>
            <div className="consent">
              <div className="card" style={{ background: 'var(--surface)', padding: '16px 18px' }}>
                <div className="consent__row">
                  <div className="consent__icon">
                    <CameraIcon size={18} stroke="var(--accent)" />
                  </div>
                  <div style={{ flex: 1 }}>
                    <h3>Use AI when I choose to</h3>
                    <p>
                      Your routines, conflict checks and progress all work locally without AI. When this is on, you
                      can ask AI to read a label photo you scan, or polish your weekly letter from aggregate scores.
                      Progress photos and private notes are never sent. Label photos are only sent when you tap Scan.
                    </p>
                  </div>
                  <button
                    type="button"
                    className={`toggle${aiConsent ? ' toggle--on' : ''}`}
                    aria-pressed={aiConsent}
                    aria-label="Toggle AI consent"
                    onClick={() => setAiConsent(!aiConsent)}
                  />
                </div>
              </div>
              <div>
                <span className="field-label">Sensitivities / allergies (optional)</span>
                <textarea
                  className="textarea"
                  placeholder="e.g. reacts to fragrance, allergic to lanolin…"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                />
                <p style={{ fontSize: 11, color: 'var(--faint)', margin: '8px 2px 0', lineHeight: 1.5 }}>
                  Stored locally only.
                </p>
              </div>
              <SafetyNote tone="medical" label="Medical disclaimer">
                Glow organises patterns and ingredient watch-outs. It does not diagnose, treat, or replace a dermatologist.
              </SafetyNote>
            </div>
          </>
        )}

        <div className="ob__footer">
          <button className="btn-primary" onClick={next} disabled={!canContinue} type="button">
            {step < 2 ? 'Continue' : 'Begin'}
          </button>
        </div>
      </div>
    </div>
  );
}
