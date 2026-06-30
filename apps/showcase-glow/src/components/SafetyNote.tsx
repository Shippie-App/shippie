import type { ReactNode } from 'react';

type SafetyTone = 'medical' | 'caution' | 'hard';

interface SafetyNoteProps {
  tone?: SafetyTone;
  label?: string;
  children: ReactNode;
}

export function SafetyNote({ tone = 'caution', label = 'Safety note', children }: SafetyNoteProps) {
  return (
    <div className={`safety-note safety-note--${tone}`} role="note">
      <div className="safety-note__label">{label}</div>
      <div className="safety-note__body">{children}</div>
    </div>
  );
}
