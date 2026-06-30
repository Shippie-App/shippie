import type { ShippieIframeSdk } from '@shippie/iframe-sdk';
import type { ChiwitState } from './store';
import { composeLetter } from './letter';
import { weekRhythms } from './observations';

// A PII-light summary of the week — counts and shapes only, no raw journal
// or gratitude text. This is the ONLY thing that may leave the device, and
// only when the user has opted in.
export interface ReflectionInput {
  weekEnding: string;
  daysLogged: number;
  moodShape: Record<string, number>; // word -> count
  restedNights: number;
  movedDays: number;
  glasses: number;
  practiceDays: number;
}

export function buildReflectionInput(state: ChiwitState, weekEnding: string): ReflectionInput {
  const letter = composeLetter(state.days, weekEnding, state.moments ?? []);
  const moodShape: Record<string, number> = {};
  for (const m of letter.arc) {
    if (m) moodShape[m] = (moodShape[m] ?? 0) + 1;
  }
  const r = weekRhythms(state.days);
  const daysLogged = letter.arc.filter(Boolean).length;
  return {
    weekEnding,
    daysLogged,
    moodShape,
    restedNights: r.restedNights,
    movedDays: r.movedDays,
    glasses: r.glasses,
    practiceDays: r.practiceDays,
  };
}

const REFLECTION_PROMPT =
  'You are a calm companion. In two or three short, warm, lowercase sentences, '
  + 'gently reflect this person\'s week back to them. No advice, no diagnosis, '
  + 'no medical claims, no praise inflation, no streak talk. Notice, don\'t judge. '
  + 'Here is the week (counts only): ';

export async function weeklyReflection(
  shippie: Pick<ShippieIframeSdk, 'ai'>,
  state: ChiwitState,
  weekEnding: string,
): Promise<{ text: string; source: 'ai' | 'local' }> {
  const fallback = composeLetter(state.days, weekEnding, state.moments ?? []).body;
  if (!state.aiConsent) return { text: fallback, source: 'local' };
  try {
    const input = buildReflectionInput(state, weekEnding);
    const result = await shippie.ai.run({
      task: 'summarise',
      input: REFLECTION_PROMPT + JSON.stringify(input),
      options: { maxWords: 60 },
      timeoutMs: 12_000,
    });
    if (result && result.source !== 'unavailable' && typeof result.output === 'string' && result.output.trim()) {
      return { text: result.output.trim(), source: 'ai' };
    }
  } catch {
    /* fall through to deterministic */
  }
  return { text: fallback, source: 'local' };
}

// A small, kind, fully-local question bank. No AI needed; rotates by day so
// it's stable within a day and gentle across days.
export const KIND_QUESTIONS: string[] = [
  'what felt a little lighter today?',
  'who would you tell about today?',
  'what did your body ask for today?',
  'what is one thing you can let go of tonight?',
  'where did you find a quiet minute?',
  'what would you say to a friend who had your day?',
  'what is worth keeping from today?',
];

export function pickKindQuestion(_state: ChiwitState, today: Date = new Date()): string {
  const dayIndex = Math.floor(
    Date.UTC(today.getFullYear(), today.getMonth(), today.getDate()) / 86_400_000,
  );
  return KIND_QUESTIONS[dayIndex % KIND_QUESTIONS.length]!;
}
