import type { CupAxis } from '../types.ts';

export interface DialInAdvice {
  title: string;
  detail: string;
}

export function dialInAdvice(axes: Record<CupAxis, number>): DialInAdvice {
  if (axes.clean <= 4) {
    return { title: 'clean it up', detail: 'grind a touch coarser or shorten the contact time next brew.' };
  }
  if (axes.brightness >= 8 && axes.sweetness <= 5) {
    return { title: 'round the acidity', detail: 'grind slightly finer or add 2-3g yield before changing dose.' };
  }
  if (axes.sweetness <= 4) {
    return { title: 'find more sweetness', detail: 'raise temp 1C or grind a touch finer next brew.' };
  }
  if (axes.body <= 4) {
    return { title: 'build body', detail: 'try a little less yield or a slightly higher dose.' };
  }
  if (axes.complexity <= 4 && axes.clean >= 7) {
    return { title: 'open it up', detail: 'keep the recipe and try this bag again tomorrow.' };
  }
  return { title: 'hold this recipe', detail: 'nothing is shouting. repeat it once before changing the dial.' };
}
