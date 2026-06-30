// DeepenBody — "notice your body"
//
// Collapsed by default. Contains energy-in-words selector and neutral
// symptom notes. No numbers — observations only, never diagnostic.

import { useState } from 'react';
import type { ChiwitState, EnergyWord } from '../../lib/store';
import { addSymptom, removeSymptom, setEnergy } from '../../lib/store';

const ENERGY_WORDS: EnergyWord[] = ['drained', 'low', 'steady', 'good', 'wired'];

interface DeepenBodyProps {
  state: ChiwitState;
  today: string;
  setState: React.Dispatch<React.SetStateAction<ChiwitState>>;
  onBroadcastEnergy: (word: string) => void;
  onBroadcastSymptom: (label: string) => void;
  /** Controlled accordion: open state + toggle, lifted to Today. */
  open: boolean;
  onToggle: () => void;
}

export function DeepenBody({
  state,
  today,
  setState,
  onBroadcastEnergy,
  onBroadcastSymptom,
  open,
  onToggle,
}: DeepenBodyProps) {
  const [symptomText, setSymptomText] = useState('');

  const day = state.days[today];
  const energy = day?.energy;
  const symptoms = day?.symptoms ?? [];

  // Collapsed summary: energy word and/or a count of notes.
  const summary = [
    energy ? String(energy) : '',
    symptoms.length > 0 ? `${symptoms.length} noted` : '',
  ].filter(Boolean).join(' · ');

  function handleChooseEnergy(word: EnergyWord) {
    const wasSet = energy === word;
    setState((prev) => setEnergy(prev, today, word));
    if (!wasSet) onBroadcastEnergy(word);
  }

  function handleSubmitSymptom(e: React.FormEvent) {
    e.preventDefault();
    const label = symptomText.trim();
    if (!label) return;
    setState((prev) => addSymptom(prev, today, label));
    onBroadcastSymptom(label);
    setSymptomText('');
  }

  return (
    <div className="chiwit-deepen">
      <button
        type="button"
        className={`chiwit-deepen__toggle ${open ? 'is-open' : ''}`}
        onClick={onToggle}
        aria-expanded={open}
      >
        <span className="chiwit-deepen__label">notice your body</span>
        {!open && summary && <span className="chiwit-deepen__summary">{summary}</span>}
        <span className="chiwit-deepen__caret" aria-hidden="true">{open ? '−' : '+'}</span>
      </button>

      {open && (
        <div className="chiwit-deepen__panel">
          <p className="chiwit-deepen__persona-note">just a note — no alarm, nothing more.</p>

          {/* Energy in words */}
          <div className="chiwit-today__lane chiwit-today__lane--body">
            <span className="chiwit-today__lane-label">body</span>
            <p className="chiwit-today__prose-line chiwit-today__energy-line">
              {ENERGY_WORDS.map((word, i) => (
                <span key={word}>
                  {i > 0 && <span className="chiwit-today__dot"> · </span>}
                  <button
                    type="button"
                    className={`chiwit-today__energy-word ${energy === word ? 'is-selected' : ''}`}
                    onClick={() => handleChooseEnergy(word)}
                    aria-pressed={energy === word}
                  >
                    {word}
                  </button>
                </span>
              ))}
            </p>

            {/* Symptom chips */}
            {symptoms.length > 0 && (
              <div className="chiwit-today__symptoms">
                {symptoms.map((s) => (
                  <span key={s.id} className="chiwit-today__symptom-chip">
                    {s.label}
                    <button
                      type="button"
                      className="chiwit-today__symptom-remove"
                      onClick={() => setState((prev) => removeSymptom(prev, today, s.id))}
                      aria-label={`Remove ${s.label}`}
                    >
                      x
                    </button>
                  </span>
                ))}
              </div>
            )}

            <form className="chiwit-today__symptom-add" onSubmit={handleSubmitSymptom}>
              <input
                value={symptomText}
                onChange={(e) => setSymptomText(e.target.value)}
                placeholder="note a symptom — no alarm, just a note"
                aria-label="note a symptom"
              />
              <button type="submit" aria-label="add symptom">+</button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
