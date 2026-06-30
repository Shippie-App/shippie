/**
 * ExerciseDemo — offline line-art of how to perform a movement, keyed by
 * movement pattern. Pure inline SVG (no image files, no network), drawn with
 * `currentColor` so it inherits the dark-theme accent wherever it is placed.
 *
 * Each pattern renders a simple stick-figure pose plus a faint motion arrow
 * implying the working direction of the rep. Used in the session move card and
 * the exercise library; callers prefer a real `media_src` when one exists and
 * fall back to this otherwise.
 */
import type { CSSProperties, ReactElement } from 'react';
import type { MovementPattern } from '../lib/training-profile.ts';

interface ExerciseDemoProps {
  pattern: MovementPattern | null;
  size?: number;
  className?: string;
  style?: CSSProperties;
}

const STROKE = {
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2.4,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
};

const HEAD = { fill: 'currentColor', stroke: 'none' };
const GHOST = { ...STROKE, opacity: 0.32 };
const ARROW = { ...STROKE, opacity: 0.5, strokeWidth: 1.8 };

/** The figure + motion cue for each movement pattern, in a 0 0 64 64 viewBox. */
function patternArt(pattern: MovementPattern | null): ReactElement {
  switch (pattern) {
    case 'squat':
      return (
        <>
          {/* bar across shoulders */}
          <line x1="16" y1="18" x2="48" y2="18" {...STROKE} />
          <circle cx="32" cy="11" r="4.5" {...HEAD} />
          <line x1="32" y1="18" x2="32" y2="34" {...STROKE} />
          {/* squatting legs, knees out */}
          <path d="M32 34 L24 44 L26 54" {...STROKE} />
          <path d="M32 34 L40 44 L38 54" {...STROKE} />
          {/* depth arrow */}
          <path d="M54 24 L54 40 M50 35 L54 40 L58 35" {...ARROW} />
        </>
      );
    case 'hinge':
      return (
        <>
          {/* hinged-over torso, bar hanging from hands */}
          <circle cx="18" cy="16" r="4.5" {...HEAD} />
          <path d="M21 18 L44 30" {...STROKE} />
          {/* legs (slight knee bend) */}
          <path d="M44 30 L46 44 L44 54" {...STROKE} />
          {/* arms hanging to bar */}
          <line x1="40" y1="27" x2="40" y2="42" {...STROKE} />
          <line x1="32" y1="42" x2="48" y2="42" {...STROKE} />
          {/* hip-hinge arc */}
          <path d="M30 14 A16 16 0 0 1 44 22" {...ARROW} />
        </>
      );
    case 'horizontal-push':
      return (
        <>
          {/* bench: lying torso pressing bar up */}
          <line x1="10" y1="46" x2="40" y2="46" {...STROKE} />
          <circle cx="14" cy="40" r="4.5" {...HEAD} />
          {/* arms pressing up to bar */}
          <path d="M30 46 L40 30" {...STROKE} />
          <line x1="32" y1="30" x2="48" y2="30" {...STROKE} />
          {/* legs */}
          <path d="M40 46 L50 50" {...STROKE} />
          {/* press-up arrow */}
          <path d="M54 44 L54 28 M50 33 L54 28 L58 33" {...ARROW} />
        </>
      );
    case 'vertical-push':
      return (
        <>
          {/* standing overhead press */}
          <circle cx="32" cy="22" r="4.5" {...HEAD} />
          <line x1="32" y1="27" x2="32" y2="44" {...STROKE} />
          {/* arms overhead to bar */}
          <path d="M32 30 L24 18" {...STROKE} />
          <path d="M32 30 L40 18" {...STROKE} />
          <line x1="18" y1="16" x2="46" y2="16" {...STROKE} />
          {/* legs */}
          <path d="M32 44 L26 56" {...STROKE} />
          <path d="M32 44 L38 56" {...STROKE} />
          {/* overhead arrow */}
          <path d="M54 30 L54 16 M50 21 L54 16 L58 21" {...ARROW} />
        </>
      );
    case 'horizontal-pull':
      return (
        <>
          {/* bent-over row: torso angled, bar pulled to chest */}
          <circle cx="16" cy="18" r="4.5" {...HEAD} />
          <path d="M19 20 L42 30" {...STROKE} />
          <path d="M42 30 L44 44 L42 54" {...STROKE} />
          {/* arm pulling bar up to torso */}
          <path d="M34 27 L34 40" {...STROKE} />
          <line x1="26" y1="40" x2="42" y2="40" {...STROKE} />
          {/* pull arrow (up to body) */}
          <path d="M34 52 L34 40 M30 45 L34 40 L38 45" {...ARROW} />
        </>
      );
    case 'vertical-pull':
      return (
        <>
          {/* pull-up: hanging from overhead bar */}
          <line x1="14" y1="12" x2="50" y2="12" {...STROKE} />
          <path d="M26 12 L30 26" {...STROKE} />
          <path d="M38 12 L34 26" {...STROKE} />
          <circle cx="32" cy="30" r="4.5" {...HEAD} />
          <line x1="32" y1="34" x2="32" y2="48" {...STROKE} />
          <path d="M32 48 L28 58" {...STROKE} />
          <path d="M32 48 L36 58" {...STROKE} />
          {/* pull-up arrow */}
          <path d="M54 40 L54 26 M50 31 L54 26 L58 31" {...ARROW} />
        </>
      );
    case 'single-leg':
      return (
        <>
          {/* lunge / split stance */}
          <circle cx="30" cy="12" r="4.5" {...HEAD} />
          <line x1="30" y1="17" x2="30" y2="34" {...STROKE} />
          {/* front leg bent */}
          <path d="M30 34 L22 44 L22 54" {...STROKE} />
          {/* rear leg trailing */}
          <path d="M30 34 L44 46 L50 54" {...STROKE} />
          {/* down arrow */}
          <path d="M56 26 L56 42 M52 37 L56 42 L60 37" {...ARROW} />
        </>
      );
    case 'core':
      return (
        <>
          {/* plank: body straight on forearms */}
          <circle cx="14" cy="26" r="4.5" {...HEAD} />
          <line x1="18" y1="28" x2="50" y2="40" {...STROKE} />
          {/* forearm down */}
          <path d="M20 29 L18 44 L30 44" {...STROKE} />
          {/* feet */}
          <path d="M50 40 L52 50" {...STROKE} />
          {/* ground line */}
          <line x1="12" y1="52" x2="56" y2="52" {...GHOST} />
        </>
      );
    case 'conditioning':
      return (
        <>
          {/* running figure */}
          <circle cx="34" cy="12" r="4.5" {...HEAD} />
          <line x1="33" y1="17" x2="30" y2="34" {...STROKE} />
          {/* arms driving */}
          <path d="M32 22 L42 18" {...STROKE} />
          <path d="M32 24 L22 30" {...STROKE} />
          {/* legs mid-stride */}
          <path d="M30 34 L40 42 L42 52" {...STROKE} />
          <path d="M30 34 L20 42 L18 50" {...STROKE} />
          {/* motion lines */}
          <line x1="8" y1="20" x2="16" y2="20" {...ARROW} />
          <line x1="8" y1="28" x2="14" y2="28" {...ARROW} />
        </>
      );
    default:
      return (
        <>
          {/* generic standing figure */}
          <circle cx="32" cy="14" r="4.5" {...HEAD} />
          <line x1="32" y1="19" x2="32" y2="38" {...STROKE} />
          <path d="M32 24 L22 30" {...STROKE} />
          <path d="M32 24 L42 30" {...STROKE} />
          <path d="M32 38 L26 54" {...STROKE} />
          <path d="M32 38 L38 54" {...STROKE} />
        </>
      );
  }
}

export function ExerciseDemo({ pattern, size = 48, className, style }: ExerciseDemoProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      className={className}
      style={{ color: 'var(--lift-accent)', display: 'block', ...style }}
      role="img"
      aria-label={pattern ? `${pattern.replace(/-/g, ' ')} movement demo` : 'movement demo'}
    >
      {patternArt(pattern)}
    </svg>
  );
}
