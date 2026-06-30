import { useState } from 'react';
import type { MomentKind } from '../lib/store';
import { BreathRing } from '../components/BreathRing';

export type MomentMode = MomentKind;

interface MomentSheetProps {
  mode: MomentMode;
  onClose: () => void;
  onDone: (mode: MomentMode) => void;
}

const FIVE_PROMPTS = [
  'name five things you can see.',
  'name four things you can feel.',
  'name three things you can hear.',
  'name two things you can smell.',
  'name one thing you can taste.',
];

const WIND_DOWN_PROMPTS = [
  'let your jaw loosen.',
  'drop your shoulders one inch.',
  'put tomorrow down for a minute.',
];

const TITLES: Record<MomentMode, string> = {
  breathe: 'breathe',
  five: 'name five',
  winddown: 'wind down',
};

export function MomentSheet({ mode, onClose, onDone }: MomentSheetProps) {
  const [step, setStep] = useState(0);
  const prompts = mode === 'five' ? FIVE_PROMPTS : mode === 'winddown' ? WIND_DOWN_PROMPTS : [];
  const prompt = prompts[step];
  const lastPrompt = prompts.length === 0 || step >= prompts.length - 1;

  function advance() {
    if (!lastPrompt) {
      setStep((s) => s + 1);
      return;
    }
    onDone(mode);
  }

  return (
    <div className="chiwit-moment" role="dialog" aria-modal="true" aria-label={TITLES[mode]}>
      <button type="button" className="chiwit-moment__close" onClick={onClose} aria-label="Close">x</button>
      <div className="chiwit-moment__body">
        <p className="chiwit-moment__eyebrow">a moment</p>
        <h2 className="chiwit-moment__title">{TITLES[mode]}.</h2>

        {mode === 'breathe' ? (
          <>
            <BreathRing running />
            <p className="chiwit-moment__prompt">follow the ring for one easy breath.</p>
          </>
        ) : (
          <p className="chiwit-moment__prompt">{prompt}</p>
        )}

        <button type="button" className="chiwit-moment__primary" onClick={advance}>
          {mode === 'breathe' || lastPrompt ? 'done' : 'next'}
        </button>
      </div>
    </div>
  );
}
