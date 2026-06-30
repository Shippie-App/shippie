import { CheckIcon } from './icons.tsx';
import type { GoalFit } from '../lib/goal-fit.ts';

/** Per-goal ✓ / – / ⚠ strip, used on scan results and product cards. */
export function GoalFitStrip({ fits }: { fits: GoalFit[] }) {
  if (fits.length === 0) return null;
  return (
    <div className="goalfit">
      {fits.map((f) => (
        <div className={`goalfit__row goalfit__row--${f.status}`} key={f.goal}>
          <span className="goalfit__icon" aria-hidden="true">
            {f.status === 'helps' && <CheckIcon size={10} stroke="#fff" />}
            {f.status === 'mixed' && '~'}
            {f.status === 'against' && '!'}
            {f.status === 'neutral' && '–'}
          </span>
          <div className="goalfit__body">
            <span className="goalfit__goal">{f.label}</span>
            <span className="goalfit__detail">
              {f.status === 'helps' && f.helpers.join(', ')}
              {f.status === 'mixed' && `${f.helpers.join(', ')} · watch ${f.against.join(', ')}`}
              {f.status === 'against' && `watch ${f.against.join(', ')}`}
              {f.status === 'neutral' && 'nothing targeted'}
            </span>
          </div>
        </div>
      ))}
    </div>
  );
}
