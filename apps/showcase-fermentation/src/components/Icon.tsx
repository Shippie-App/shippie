// Ferment — line-icon set, ported from the prototype IP paths.

import type { CSSProperties } from 'react';

export const ICON_PATHS: Record<string, string> = {
  fold: 'M4 9l4-4 4 4M8 5v12M20 15l-4 4-4-4M16 19V7',
  flame: 'M12 3s-3 5-3 9a3 3 0 006 0c0-4-3-9-3-9z',
  droplet: 'M12 3l5.5 7.5a5.5 5.5 0 11-11 0L12 3z',
  flask: 'M9 3h6M10 3v5.5L5.5 18h13L14 8.5V3M9 18a2 2 0 004 0',
  snowflake: 'M12 2v20M2 12h20M6.34 6.34l11.32 11.32M17.66 6.34L6.34 17.66',
  check: 'M5 13l4 4L19 7',
  thermo: 'M12 2v10.2m0 0A3 3 0 1012 22a3 3 0 000-9.8z',
  timer: 'M12 3a9 9 0 110 18A9 9 0 0112 3zm0 4v5l3 2.5',
  alert: 'M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0zM12 9v4m0 4h.01',
  plus: 'M12 5v14M5 12h14',
  close: 'M18 6L6 18M6 6l12 12',
  chevR: 'M9 18l6-6-6-6',
  chevL: 'M15 18l-6-6 6-6',
  note: 'M15.232 5.232l3.536 3.536M16.732 3.732a2.5 2.5 0 013.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z',
  timeline: 'M3 5h18M3 12h18M3 19h18',
  rules: 'M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2',
  log: 'M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z',
  grain: 'M12 2a5 5 0 015 5c0 5-5 9-5 15C12 16 7 12 7 7a5 5 0 015-5z',
  bottle: 'M10 2h4v3l2 3v12H8V8l2-3V2z',
  jar: 'M8 2h8l1.5 3.5H6.5L8 2zM6 5.5h12V19a1 1 0 01-1 1H7a1 1 0 01-1-1V5.5z',
};

export interface IconProps {
  name: string;
  size?: number;
  color?: string;
  /** Pulse animation — automatically disabled under prefers-reduced-motion. */
  pulse?: boolean;
  style?: CSSProperties;
}

export function Icon({ name, size = 16, color = 'currentColor', pulse = false, style }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={pulse ? 'ferment-pulse-icon' : undefined}
      style={{ display: 'inline-block', flexShrink: 0, ...style }}
      aria-hidden="true"
    >
      <path d={ICON_PATHS[name] ?? ''} />
    </svg>
  );
}
