// Ferment — palette + timeline geometry constants (TS mirror of CSS vars).

import type { FermentationCategory, FermentationStageType } from './types.ts';

export const C = {
  bg: '#F4EFE4',
  surface: '#FDFAF4',
  bgDark: '#EDE6D6',
  border: '#DDD5C4',
  borderL: '#EAE3D4',
  ink: '#1E1912',
  mid: '#5C5040',
  muted: '#9B8C78',
  faint: '#C5B9A8',
  amber: '#C76B2A',
  amberBg: '#FBF0E0',
  amberLt: '#E8A55C',
  sage: '#6B9B72',
  sageBg: '#EBF2EB',
  tc: '#B84830',
  tcBg: '#FAE8E3',
  cold: '#5A8FA8',
  coldBg: '#E5EEF3',
  done: '#B8AD9E',
  doneBg: '#F0EDE6',
  white: '#FDFAF4',
} as const;

export const FONT = {
  display: "'Playfair Display', serif",
  sans: "'DM Sans', system-ui, sans-serif",
  mono: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
} as const;

// Timeline geometry (px). PPH=6px/h, window -32h..+100h, "now" at x=192 in track.
export const PPH = 6;
export const LCOL = 120;
export const TL_S = -32;
export const TL_E = 100;
export const TL_W = (TL_E - TL_S) * PPH; // 792
export const NOW_X = -TL_S * PPH; // 192

export function stageColor(type: FermentationStageType, past: boolean): string {
  if (past) {
    return { active: '#C4A882', rest: '#A4B8A0', cold: '#88ACCB' }[type] ?? C.done;
  }
  return { active: C.amber, rest: C.sage, cold: C.cold }[type] ?? C.done;
}

export function categoryColor(cat: FermentationCategory): string {
  return (
    {
      bread: '#8B6F4A',
      pizza: '#A0532A',
      lacto: '#4A8C5C',
      beer: '#3A6B8C',
      kombucha: '#7A5A8C',
      yoghurt: '#9A7B3C',
      custom: '#6B6B6B',
    }[cat] ?? C.mid
  );
}
