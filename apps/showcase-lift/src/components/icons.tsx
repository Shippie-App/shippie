/**
 * Lift icon set — SVG paths lifted verbatim from lift-design.dc.html.
 * All icons accept optional `size` (default 20) and `color` (default currentColor).
 */

interface IconProps {
  size?: number;
  color?: string;
  className?: string;
  'aria-hidden'?: boolean | 'true' | 'false';
}

/* ─── Sport glyphs ─────────────────────────────────────────────────────── */

/** Dumbbell / Lift (used as the Lift sport glyph and NavToday). */
export function LiftIcon({ size = 20, color = 'currentColor', className, ...rest }: IconProps) {
  return (
    <svg
      width={size}
      height={Math.round(size * 11 / 20)}
      viewBox="0 0 20 11"
      fill={color}
      className={className}
      aria-hidden={rest['aria-hidden'] ?? true}
    >
      {/* From screen 01 nav bar — exact dc SVG */}
      <rect x="5.5" y="4.75" width="9" height="1.5" rx=".75"/>
      <rect x="2" y="2.5" width="3.5" height="6" rx="1.75"/>
      <rect x="14.5" y="2.5" width="3.5" height="6" rx="1.75"/>
      <rect x="0" y="3.75" width="2" height="3.5" rx="1"/>
      <rect x="18" y="3.75" width="2" height="3.5" rx="1"/>
    </svg>
  );
}

/** Runner / squiggle — used for Run sport. */
export function RunIcon({ size = 16, color = 'currentColor', className, ...rest }: IconProps) {
  return (
    <svg
      width={size}
      height={Math.round(size * 10 / 16)}
      viewBox="0 0 16 10"
      fill="none"
      stroke={color}
      strokeWidth="1.5"
      strokeLinecap="round"
      className={className}
      aria-hidden={rest['aria-hidden'] ?? true}
    >
      {/* Squiggle pace line from screen 01 week strip */}
      <path d="M1 7c1.2-2.5 2.2-4 3-4s2 4 3 4 2-4 3-4 1.8 2 2.5 3"/>
    </svg>
  );
}

/** Wave — Swim sport glyph. */
export function SwimIcon({ size = 16, color = 'currentColor', className, ...rest }: IconProps) {
  return (
    <svg
      width={size}
      height={Math.round(size * 10 / 16)}
      viewBox="0 0 16 10"
      fill="none"
      stroke={color}
      strokeWidth="1.5"
      strokeLinecap="round"
      className={className}
      aria-hidden={rest['aria-hidden'] ?? true}
    >
      {/* Swim wave (same squiggle as run but in swim color context) */}
      <path d="M1 7c1.2-2.5 2.2-4 3-4s2 4 3 4 2-4 3-4 1.8 2 2.5 3"/>
    </svg>
  );
}

/** Leaf — Mobility sport glyph. */
export function MobilityIcon({ size = 13, color = 'currentColor', className, ...rest }: IconProps) {
  return (
    <svg
      width={size}
      height={Math.round(size * 14 / 13)}
      viewBox="0 0 13 14"
      fill={color}
      className={className}
      aria-hidden={rest['aria-hidden'] ?? true}
    >
      {/* Leaf from screen 01 week strip Saturday */}
      <path d="M6.5 1C4 1 2 3 2 5.5c0 2.5 2 4.5 4.5 7C9 10 11 8 11 5.5 11 3 9 1 6.5 1z"/>
    </svg>
  );
}

/** Bike — Ride sport glyph (simplified circle wheels). */
export function RideIcon({ size = 20, color = 'currentColor', className, ...rest }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      stroke={color}
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden={rest['aria-hidden'] ?? true}
    >
      <circle cx="5" cy="14" r="3.5"/>
      <circle cx="15" cy="14" r="3.5"/>
      <path d="M5 14l4-7h4l2 7"/>
      <path d="M9 7l2 7"/>
      <circle cx="12" cy="5" r="1.5"/>
    </svg>
  );
}

/* ─── Bottom nav icons (exact dc paths) ───────────────────────────────── */

/** Nav: Today — dumbbell (22×13 in nav, filled). */
export function NavToday({ size = 22, color = 'currentColor', className, ...rest }: IconProps) {
  return (
    <svg
      width={size}
      height={Math.round(size * 13 / 22)}
      viewBox="0 0 22 13"
      fill={color}
      className={className}
      aria-hidden={rest['aria-hidden'] ?? true}
    >
      {/* Exact from screen 01 nav — Today tab */}
      <rect x="7" y="5.75" width="8" height="1.5" rx=".75"/>
      <rect x="3" y="3.5" width="4" height="6" rx="2"/>
      <rect x="15" y="3.5" width="4" height="6" rx="2"/>
      <rect x="0" y="4.75" width="3" height="3.5" rx="1.25"/>
      <rect x="19" y="4.75" width="3" height="3.5" rx="1.25"/>
    </svg>
  );
}

/** Nav: Plan — 2×2 rounded squares. */
export function NavPlan({ size = 20, color = 'currentColor', className, ...rest }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      stroke={color}
      strokeWidth="1.5"
      className={className}
      aria-hidden={rest['aria-hidden'] ?? true}
    >
      {/* Exact from screen 01 nav — Plan tab */}
      <rect x="2" y="2" width="7" height="7" rx="1.5"/>
      <rect x="11" y="2" width="7" height="7" rx="1.5"/>
      <rect x="2" y="11" width="7" height="7" rx="1.5"/>
      <rect x="11" y="11" width="7" height="7" rx="1.5"/>
    </svg>
  );
}

/** Nav: Progress — 3 ascending bars. */
export function NavProgress({ size = 20, color = 'currentColor', className, ...rest }: IconProps) {
  return (
    <svg
      width={size}
      height={Math.round(size * 18 / 20)}
      viewBox="0 0 20 18"
      fill={color}
      className={className}
      aria-hidden={rest['aria-hidden'] ?? true}
    >
      {/* Exact from screen 01 nav — Progress tab */}
      <rect x="1" y="11" width="4" height="7" rx="1.5"/>
      <rect x="7.5" y="7" width="4" height="11" rx="1.5"/>
      <rect x="14" y="2" width="5" height="16" rx="1.5"/>
    </svg>
  );
}

/** Nav: You — person silhouette. */
export function NavYou({ size = 20, color = 'currentColor', className, ...rest }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      stroke={color}
      strokeWidth="1.5"
      strokeLinecap="round"
      className={className}
      aria-hidden={rest['aria-hidden'] ?? true}
    >
      {/* Exact from screen 01 nav — You tab */}
      <circle cx="10" cy="7" r="3.5"/>
      <path d="M3 19c0-3.866 3.134-7 7-7s7 3.134 7 7"/>
    </svg>
  );
}

/* ─── Utility icons ────────────────────────────────────────────────────── */

/** Back chevron (left-pointing). */
export function BackChevron({ size = 9, color = 'currentColor', className, ...rest }: IconProps) {
  return (
    <svg
      width={size}
      height={Math.round(size * 16 / 9)}
      viewBox="0 0 9 16"
      fill="none"
      stroke={color}
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden={rest['aria-hidden'] ?? true}
    >
      {/* Exact from screen 02 back button */}
      <path d="M7 1.5L2 8l5 6.5"/>
    </svg>
  );
}

/** Download icon. */
export function DownloadIcon({ size = 20, color = 'currentColor', className, ...rest }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      stroke={color}
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden={rest['aria-hidden'] ?? true}
    >
      <path d="M10 3v10M6 9l4 4 4-4"/>
      <path d="M3 16h14"/>
    </svg>
  );
}

/** Lock icon — on-device privacy signal. */
export function LockIcon({ size = 14, color = 'currentColor', className, ...rest }: IconProps) {
  return (
    <svg
      width={size}
      height={Math.round(size * 16 / 14)}
      viewBox="0 0 14 16"
      fill="none"
      stroke={color}
      strokeWidth="1.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden={rest['aria-hidden'] ?? true}
    >
      <rect x="2" y="7" width="10" height="8" rx="2"/>
      <path d="M4 7V5a3 3 0 016 0v2"/>
    </svg>
  );
}

/** Check dot — completion indicator. */
export function CheckDot({ size = 6, color = 'currentColor', className, ...rest }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 6 6"
      fill={color}
      className={className}
      aria-hidden={rest['aria-hidden'] ?? true}
    >
      <circle cx="3" cy="3" r="3"/>
    </svg>
  );
}
