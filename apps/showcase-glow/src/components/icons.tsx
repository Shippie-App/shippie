/** Outline icons only (stroke, no fill) — matches the Glow design. */
import type { CSSProperties } from 'react';

interface IconProps {
  size?: number;
  stroke?: string;
  strokeWidth?: number;
  style?: CSSProperties;
}

function base(size: number) {
  return { width: size, height: size, viewBox: '0 0 24 24', fill: 'none' } as const;
}

export function HomeIcon({ size = 22, stroke = 'currentColor', strokeWidth = 1.5, style }: IconProps) {
  return (
    <svg {...base(size)} stroke={stroke} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" style={style}>
      <path d="M3 12l9-9 9 9M5 10v9a1 1 0 001 1h4v-5h4v5h4a1 1 0 001-1v-9" />
    </svg>
  );
}

export function RoutineIcon({ size = 22, stroke = 'currentColor', strokeWidth = 1.5, style }: IconProps) {
  return (
    <svg {...base(size)} stroke={stroke} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" style={style}>
      <rect x="5" y="3" width="14" height="18" rx="2" />
      <path d="M9 8h6M9 12h6M9 16h4" />
    </svg>
  );
}

export function ScanIcon({ size = 22, stroke = 'currentColor', strokeWidth = 1.5, style }: IconProps) {
  return (
    <svg {...base(size)} stroke={stroke} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" style={style}>
      <path d="M4 8V6a2 2 0 012-2h2M4 16v2a2 2 0 002 2h2M16 4h2a2 2 0 012 2v2M16 20h2a2 2 0 002-2v-2" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

export function ProgressIcon({ size = 22, stroke = 'currentColor', strokeWidth = 1.5, style }: IconProps) {
  return (
    <svg {...base(size)} stroke={stroke} strokeWidth={strokeWidth} strokeLinecap="round" style={style}>
      <path d="M5 18V12M9 18V8M13 18V14M17 18V10" />
    </svg>
  );
}

export function CheckIcon({ size = 12, stroke = '#fff', strokeWidth = 1.5, style }: IconProps) {
  return (
    <svg width={size} height={(size * 8) / 10} viewBox="0 0 10 8" fill="none" style={style}>
      <path d="M1 4L3.8 7 9 1" stroke={stroke} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function PlusIcon({ size = 20, stroke = '#fff', strokeWidth = 2, style }: IconProps) {
  return (
    <svg {...base(size)} stroke={stroke} strokeWidth={strokeWidth} strokeLinecap="round" style={style}>
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

export function ChevronRight({ size = 16, stroke = 'currentColor', strokeWidth = 1.5, style }: IconProps) {
  return (
    <svg {...base(size)} stroke={stroke} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" style={style}>
      <path d="M9 18l6-6-6-6" />
    </svg>
  );
}

export function ChevronLeft({ size = 20, stroke = 'currentColor', strokeWidth = 1.5, style }: IconProps) {
  return (
    <svg {...base(size)} stroke={stroke} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" style={style}>
      <path d="M15 18l-6-6 6-6" />
    </svg>
  );
}

export function CameraIcon({ size = 18, stroke = 'currentColor', strokeWidth = 1.5, style }: IconProps) {
  return (
    <svg {...base(size)} stroke={stroke} strokeWidth={strokeWidth} strokeLinecap="round" style={style}>
      <path d="M23 19a2 2 0 01-2 2H3a2 2 0 01-2-2V8a2 2 0 012-2h4l2-3h6l2 3h4a2 2 0 012 2z" />
      <circle cx="12" cy="13" r="4" />
    </svg>
  );
}

export function WarnIcon({ size = 15, stroke = 'currentColor', strokeWidth = 2, style }: IconProps) {
  return (
    <svg {...base(size)} stroke={stroke} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" style={style}>
      <path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0zM12 9v4M12 17h.01" />
    </svg>
  );
}

export function DownloadIcon({ size = 17, stroke = 'currentColor', strokeWidth = 1.5, style }: IconProps) {
  return (
    <svg {...base(size)} stroke={stroke} strokeWidth={strokeWidth} strokeLinecap="round" style={style}>
      <path d="M12 16V4M8 12l4 4 4-4M4 20h16" />
    </svg>
  );
}

export function DotsIcon({ size = 20, stroke = 'currentColor', strokeWidth = 1.5, style }: IconProps) {
  return (
    <svg {...base(size)} stroke={stroke} strokeWidth={strokeWidth} strokeLinecap="round" style={style}>
      <circle cx="12" cy="12" r="1.2" />
      <circle cx="19" cy="12" r="1.2" />
      <circle cx="5" cy="12" r="1.2" />
    </svg>
  );
}

export function GripIcon({ size = 14, stroke = 'currentColor', strokeWidth = 2, style }: IconProps) {
  return (
    <svg {...base(size)} stroke={stroke} strokeWidth={strokeWidth} strokeLinecap="round" style={style}>
      <path d="M9 4h6M9 8.5h6M9 13h6M9 17.5h6" />
    </svg>
  );
}

export function ChevronUp({ size = 16, stroke = 'currentColor', strokeWidth = 1.6, style }: IconProps) {
  return (
    <svg {...base(size)} stroke={stroke} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" style={style}>
      <path d="M6 15l6-6 6 6" />
    </svg>
  );
}

export function ChevronDown({ size = 16, stroke = 'currentColor', strokeWidth = 1.6, style }: IconProps) {
  return (
    <svg {...base(size)} stroke={stroke} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" style={style}>
      <path d="M6 9l6 6 6-6" />
    </svg>
  );
}

export function TrashIcon({ size = 16, stroke = 'currentColor', strokeWidth = 1.5, style }: IconProps) {
  return (
    <svg {...base(size)} stroke={stroke} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" style={style}>
      <path d="M3 6h18M8 6V4a1 1 0 011-1h6a1 1 0 011 1v2M19 6l-1 14a2 2 0 01-2 2H8a2 2 0 01-2-2L5 6M10 11v6M14 11v6" />
    </svg>
  );
}

export function StatusBar() {
  return null;
}

export function Botanical() {
  return (
    <div className="botanical" aria-hidden="true">
      <svg width="44" height="96" viewBox="0 0 52 110" fill="none" stroke="var(--accent)" strokeWidth="1.2" strokeLinecap="round">
        <path d="M26 108 Q26 75 26 50" />
        <path d="M26 80 Q14 72 8 76" />
        <path d="M26 90 Q38 82 44 86" />
        <path d="M26 65 Q16 56 10 60" />
        <path d="M26 68 Q36 60 44 63" />
        <path d="M26 52 Q20 44 16 47" />
      </svg>
    </div>
  );
}
