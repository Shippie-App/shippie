// Growth-coach layer — Chiwit as a gentle guide along a personal-growth path.
//
// The user declares where they want to grow (an "intention"), choosing one of
// three guides — life, craft, spirit. Each day the guide offers one small,
// concrete step. Steps and guidance are fully DETERMINISTIC and on-device by
// default; Shippie AI is only ever an opt-in enhancement (see dailyGuidance),
// and even then only abstract, user-authored aspirations + counts leave the
// device — never journal, gratitude, or symptom text.

import type { ChiwitState, DayLog } from './store';
import { localDate } from './store';

export type GuideId = 'life' | 'craft' | 'spirit';

export interface Guide {
  id: GuideId;
  /** Lowercase display name, in Chiwit's quiet voice. */
  name: string;
  tagline: string;
  /** CSS custom-property reference used for this guide's accent. */
  accentVar: string;
  /** Starter aspirations offered as chips during onboarding. */
  aspirations: string[];
  /** Deterministic bank of small daily steps. */
  steps: string[];
}

export interface GrowthIntent {
  id: string;
  guide: GuideId;
  aspiration: string;
  createdAt: number;
}

export type StepStatus = 'open' | 'done' | 'skipped';

export interface CoachStep {
  id: string;
  intentId: string;
  guide: GuideId;
  text: string;
  /** YYYY-MM-DD (local) this step belongs to. */
  date: string;
  status: StepStatus;
  createdAt: number;
  resolvedAt?: number;
  source: 'local' | 'ai';
}

export interface IntentProgress {
  intentId: string;
  done: number;
  daysWalked: number;
  streak: number;
  lastDoneDate: string | null;
}

// ── Guides ────────────────────────────────────────────────────────────
// Three companions: life, craft, spirit. Accents reuse existing tokens so
// the warm palette is preserved.

export const GUIDES: Guide[] = [
  {
    id: 'life',
    name: 'life',
    tagline: 'everyday wellbeing, people, rest',
    accentVar: 'var(--coral)',
    aspirations: [
      'be more present with people i love',
      'build a steadier daily rhythm',
      'rest without guilt',
      'move my body kindly',
    ],
    steps: [
      'reach out to one person today',
      'take ten quiet minutes that are just yours',
      'go to bed a little earlier tonight',
      'do one small thing for your home',
      'say no to one thing that drains you',
      'eat one meal slowly, without a screen',
    ],
  },
  {
    id: 'craft',
    name: 'craft',
    tagline: "work, focus & what you're building",
    accentVar: 'var(--amber)',
    aspirations: [
      'do focused work that matters',
      'finish what i start',
      'grow a skill, slowly',
      'find purpose in my days',
    ],
    steps: [
      'name the one task that actually counts today',
      'spend twenty focused minutes on the thing that matters',
      'tidy one corner of your work',
      'finish one small piece you started',
      'write down what "done" looks like before you begin',
      'learn one small thing about your craft',
    ],
  },
  {
    id: 'spirit',
    name: 'spirit',
    tagline: 'meaning, calm, connection',
    accentVar: 'var(--plum)',
    aspirations: [
      'feel more grounded',
      'make space for stillness',
      'notice small good things',
      'reconnect with what matters',
    ],
    steps: [
      'breathe slowly for one minute',
      'write one line of what you are grateful for',
      'step outside and notice three things',
      'sit with a feeling instead of fixing it',
      'do one thing with full attention',
      'let one worry go for tonight',
    ],
  },
];

export function guideById(id: GuideId): Guide {
  return GUIDES.find((g) => g.id === id) ?? GUIDES[0]!;
}

// ── Coach personality ───────────────────────────────────────────────────
// Chosen up front; shapes the voice of every guidance line (deterministic
// and AI). The guide (life/craft/spirit) is *what* you're growing; the
// persona is *who* is walking with you.

export type CoachPersona = 'gentle' | 'direct' | 'reflective';

export interface Persona {
  id: CoachPersona;
  name: string;
  blurb: string;
  /** One-line sample of the voice, shown when choosing. */
  sample: string;
}

export const PERSONAS: Persona[] = [
  {
    id: 'gentle',
    name: 'gentle',
    blurb: 'soft, patient, never pushy',
    sample: 'one small step is more than enough today.',
  },
  {
    id: 'direct',
    name: 'direct',
    blurb: 'straight-talking, keeps you moving',
    sample: "you've got one step today. let's do it.",
  },
  {
    id: 'reflective',
    name: 'reflective',
    blurb: 'asks questions, helps you notice',
    sample: 'what would one small step make possible today?',
  },
];

export function personaById(id: CoachPersona): Persona {
  return PERSONAS.find((p) => p.id === id) ?? PERSONAS[0]!;
}

// ── State accessors ─────────────────────────────────────────────────────

export function intentsOf(state: ChiwitState): GrowthIntent[] {
  return state.intents ?? [];
}

export function coachStepsOf(state: ChiwitState): CoachStep[] {
  return state.coachSteps ?? [];
}

/** Guides the user is actively walking (have at least one intention). */
export function activeGuides(state: ChiwitState): GuideId[] {
  const seen = new Set<GuideId>();
  for (const intent of intentsOf(state)) seen.add(intent.guide);
  return GUIDES.map((g) => g.id).filter((id) => seen.has(id));
}

export function hasPath(state: ChiwitState): boolean {
  return intentsOf(state).length > 0;
}

// ── One next action (deterministic, pure) ───────────────────────────────────
// The coach moment offers EXACTLY ONE next action after a mood is logged.
// With a focus, that action is today's small step from the first intent.
// Without a focus, it's a gentle, useful action (note it / talk it through,
// chosen by how heavy the day feels) plus a quiet invite to set a focus —
// never two competing next steps, and never a broken step card.

export type CoachActionKind = 'one-small-step' | 'talk-it-through' | 'just-note-it';

export interface CoachAction {
  kind: CoachActionKind;
  /** Only set for 'one-small-step': the intent whose step to surface. */
  intentId?: string;
  /** Only true with no focus: show the quiet "set a focus" invite alongside. */
  inviteFocus: boolean;
}

/**
 * Pick the single next action for today's coach moment. Pure and
 * deterministic — unit-tested in coach.test.ts. Mood-only is still a complete
 * check-in; this action is an offer layered on top, never a requirement.
 */
export function selectCoachAction(state: ChiwitState, today = localDate()): CoachAction {
  if (hasPath(state)) {
    const intent = intentsOf(state)[0];
    return { kind: 'one-small-step', intentId: intent?.id, inviteFocus: false };
  }
  const mood = state.days[today]?.mood;
  const heavy = mood === 'heavy' || mood === 'low';
  return { kind: heavy ? 'talk-it-through' : 'just-note-it', inviteFocus: true };
}

// ── Mutations ───────────────────────────────────────────────────────────

export function addIntent(
  state: ChiwitState,
  guide: GuideId,
  aspiration: string,
  at = Date.now(),
): ChiwitState {
  const text = aspiration.trim();
  if (!text) return state;
  const intent: GrowthIntent = {
    id: crypto.randomUUID(),
    guide,
    aspiration: text,
    createdAt: at,
  };
  return { ...state, intents: [...intentsOf(state), intent] };
}

export function setCoachPersona(state: ChiwitState, persona: CoachPersona): ChiwitState {
  return { ...state, coachPersona: persona };
}

export function removeIntent(state: ChiwitState, intentId: string): ChiwitState {
  return {
    ...state,
    intents: intentsOf(state).filter((i) => i.id !== intentId),
    coachSteps: coachStepsOf(state).filter((s) => s.intentId !== intentId),
  };
}

// FNV-1a-ish string hash → stable small integer. Keeps step selection
// deterministic per (intent, date) with no Math.random.
function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Deterministically pick a step for an intention on a given date. */
export function pickStepText(guide: GuideId, intentId: string, date: string): string {
  const bank = guideById(guide).steps;
  const idx = hashString(`${intentId}:${date}`) % bank.length;
  return bank[idx]!;
}

export function todaysStep(
  state: ChiwitState,
  intentId: string,
  date: string,
): CoachStep | undefined {
  return coachStepsOf(state).find((s) => s.intentId === intentId && s.date === date);
}

/**
 * Ensure each active intention has a step for `today`. Idempotent: never
 * overwrites an existing step (so a resolved step stays resolved for the day).
 */
export function ensureDailySteps(state: ChiwitState, today = localDate()): ChiwitState {
  const existing = coachStepsOf(state);
  const additions: CoachStep[] = [];
  for (const intent of intentsOf(state)) {
    const has = existing.some((s) => s.intentId === intent.id && s.date === today);
    if (has) continue;
    additions.push({
      id: crypto.randomUUID(),
      intentId: intent.id,
      guide: intent.guide,
      text: pickStepText(intent.guide, intent.id, today),
      date: today,
      status: 'open',
      createdAt: Date.now(),
      source: 'local',
    });
  }
  if (additions.length === 0) return state;
  return { ...state, coachSteps: [...existing, ...additions] };
}

export function resolveStep(
  state: ChiwitState,
  stepId: string,
  status: Exclude<StepStatus, 'open'>,
  at = Date.now(),
): ChiwitState {
  return {
    ...state,
    coachSteps: coachStepsOf(state).map((s) =>
      s.id === stepId
        ? {
            ...s,
            // tapping a resolved step toggles it back to open
            status: s.status === status ? 'open' : status,
            resolvedAt: s.status === status ? undefined : at,
          }
        : s,
    ),
  };
}

/** Replace today's step text with a fresh deterministic pick (a different one). */
export function rerollStep(state: ChiwitState, stepId: string, today = localDate()): ChiwitState {
  const step = coachStepsOf(state).find((s) => s.id === stepId);
  if (!step) return state;
  const bank = guideById(step.guide).steps;
  const others = bank.filter((t) => t !== step.text);
  if (others.length === 0) return state;
  const idx = hashString(`${stepId}:${today}:reroll:${step.text}`) % others.length;
  const next = others[idx]!;
  return {
    ...state,
    coachSteps: coachStepsOf(state).map((s) =>
      s.id === stepId ? { ...s, text: next, status: 'open', resolvedAt: undefined } : s,
    ),
  };
}

// ── Progress ────────────────────────────────────────────────────────────

function dayBefore(date: string): string {
  const d = new Date(date + 'T00:00:00');
  d.setDate(d.getDate() - 1);
  return localDate(d);
}

export function intentProgress(
  state: ChiwitState,
  intentId: string,
  today = localDate(),
): IntentProgress {
  const done = coachStepsOf(state).filter((s) => s.intentId === intentId && s.status === 'done');
  const doneDates = new Set(done.map((s) => s.date));
  const daysWalked = doneDates.size;
  const lastDoneDate = done
    .map((s) => s.date)
    .sort((a, b) => b.localeCompare(a))[0] ?? null;

  // Streak: consecutive days ending today (or yesterday, if today not yet done)
  let streak = 0;
  let cursor = doneDates.has(today) ? today : dayBefore(today);
  while (doneDates.has(cursor)) {
    streak++;
    cursor = dayBefore(cursor);
  }

  return { intentId, done: done.length, daysWalked, streak, lastDoneDate };
}

export interface PathSummary {
  intents: number;
  guides: number;
  stepsDone: number;
  stepsDoneToday: number;
  openToday: number;
}

export function pathSummary(state: ChiwitState, today = localDate()): PathSummary {
  const steps = coachStepsOf(state);
  return {
    intents: intentsOf(state).length,
    guides: activeGuides(state).length,
    stepsDone: steps.filter((s) => s.status === 'done').length,
    stepsDoneToday: steps.filter((s) => s.date === today && s.status === 'done').length,
    openToday: steps.filter((s) => s.date === today && s.status === 'open').length,
  };
}

// ── Guidance (deterministic, with optional opt-in AI voice) ─────────────

function moodOfDay(day: DayLog | undefined): string | undefined {
  return day?.mood;
}

function basicsDone(day: DayLog | undefined): boolean {
  if (!day) return false;
  const water = day.things['water'];
  return Boolean(
    day.things['medication'] &&
    water?.action === 'done' &&
    (water.count ?? 0) >= 1 &&
    day.things['movement']?.action === 'done' &&
    day.things['sleep']?.action === 'done',
  );
}

// The semantic situation of the path today — phrasing is layered on top per
// persona, so all three voices stay consistent about the facts.
type GuidanceSituation =
  | { key: 'onboard' }
  | { key: 'allDoneHeavy' }
  | { key: 'allDone' }
  | { key: 'heavy' }
  | { key: 'streak'; days: number }
  | { key: 'firstStep' }
  | { key: 'default' };

function guidanceSituation(state: ChiwitState, today: string): GuidanceSituation {
  const summary = pathSummary(state, today);
  if (summary.intents === 0) return { key: 'onboard' };

  const mood = moodOfDay(state.days[today]);
  const heavy = mood === 'heavy' || mood === 'low';

  if (summary.stepsDoneToday > 0 && summary.openToday === 0) {
    return heavy ? { key: 'allDoneHeavy' } : { key: 'allDone' };
  }
  if (heavy) return { key: 'heavy' };

  const streaks = intentsOf(state).map((i) => intentProgress(state, i.id, today).streak);
  const best = streaks.length > 0 ? Math.max(...streaks) : 0;
  if (best >= 3) return { key: 'streak', days: best };
  if (summary.stepsDone === 0) return { key: 'firstStep' };
  return { key: 'default' };
}

const PERSONA_VOICE: Record<CoachPersona, (s: GuidanceSituation) => string> = {
  gentle: (s) => {
    switch (s.key) {
      case 'onboard': return 'choose where you want to grow. your guide will walk with you, one small step at a time.';
      case 'allDoneHeavy': return "you showed up today, even on a heavy day. that's the whole practice.";
      case 'allDone': return "today's steps are done. the path is yours — rest is part of it.";
      case 'heavy': return 'a heavy day. one small step is more than enough — pick the lightest one.';
      case 'streak': return `${s.days} days walking your path. small and steady is how growth happens. today's step is waiting.`;
      case 'firstStep': return 'your path is set. start with one small step today — the smallest one counts.';
      default: return 'one small step today keeps the path under your feet. choose the one that feels closest.';
    }
  },
  direct: (s) => {
    switch (s.key) {
      case 'onboard': return 'pick where you want to grow. one guide, one small step a day. that\'s the deal.';
      case 'allDoneHeavy': return 'done — on a hard day, too. that\'s the work. rest now.';
      case 'allDone': return "today's steps are done. good. nothing else to prove today.";
      case 'heavy': return 'rough day. still — one small step. just the lightest one. go.';
      case 'streak': return `${s.days} days straight. don't break the chain — today's step is right there.`;
      case 'firstStep': return 'path is set. take the first step today. smallest one counts. let\'s go.';
      default: return 'one step today. pick the closest and do it now.';
    }
  },
  reflective: (s) => {
    switch (s.key) {
      case 'onboard': return 'where do you most want to grow right now? name it, and we\'ll take it one small step at a time.';
      case 'allDoneHeavy': return 'you moved, even on a heavy day. what made that possible?';
      case 'allDone': return "today's steps are done. what did showing up give you?";
      case 'heavy': return 'a heavier day. what is the smallest, kindest step you could take?';
      case 'streak': return `${s.days} days walking. what is this practice teaching you so far?`;
      case 'firstStep': return 'your path is set. what would one small step today make possible?';
      default: return 'which step feels closest right now — and what is it for?';
    }
  },
};

/**
 * A deterministic line of guidance in the chosen coach's voice, composed from
 * local progress and today's check-in. Always available, never leaves the device.
 */
export function composeGuidance(
  state: ChiwitState,
  today = localDate(),
  persona: CoachPersona = state.coachPersona ?? 'gentle',
): string {
  return PERSONA_VOICE[persona](guidanceSituation(state, today));
}

// PII-light context for the optional AI voice: the user's own aspirations
// (which they wrote to be coached on) plus counts. Never journal/gratitude/
// symptom text.
export interface CoachContext {
  guides: { guide: GuideId; aspiration: string; streak: number; daysWalked: number }[];
  mood?: string;
  stepsDoneToday: number;
  openToday: number;
  basicsDone: boolean;
}

export function buildCoachContext(state: ChiwitState, today = localDate()): CoachContext {
  const summary = pathSummary(state, today);
  return {
    guides: intentsOf(state).map((i) => {
      const p = intentProgress(state, i.id, today);
      return { guide: i.guide, aspiration: i.aspiration, streak: p.streak, daysWalked: p.daysWalked };
    }),
    mood: moodOfDay(state.days[today]),
    stepsDoneToday: summary.stepsDoneToday,
    openToday: summary.openToday,
    basicsDone: basicsDone(state.days[today]),
  };
}

const PERSONA_PROMPT: Record<CoachPersona, string> = {
  gentle: 'a warm, patient growth coach. Be soft, reassuring, never pushy.',
  direct: 'a direct, motivating growth coach. Be straight-talking and concise, keep them moving — but never harsh.',
  reflective: 'a reflective growth coach. Help them notice; it is fine to end with one gentle question.',
};

function guidancePrompt(persona: CoachPersona): string {
  return (
    `You are ${PERSONA_PROMPT[persona]} In one or two short, lowercase sentences, `
    + 'encourage this person along their growth path today. Speak to their stated '
    + 'aspiration. No advice lists, no diagnosis, no hype, no streak pressure, no '
    + 'emojis. Be specific and kind. Context: '
  );
}

type AiRunner = {
  ai: {
    // method shorthand → bivariant params, so both the real SDK (task: AiTask)
    // and a loose test mock satisfy this shim
    run(req: {
      task: string;
      input: unknown;
      options?: Record<string, unknown>;
      timeoutMs?: number;
    }): Promise<{ output: unknown; source: 'local' | 'edge' | 'unavailable' }>;
  };
};

/**
 * Daily guidance line. Deterministic by default; when the user has opted in to
 * AI, asks Shippie AI for a warmer, aspiration-aware line and falls back to the
 * deterministic line on any failure or unavailability.
 */
export async function dailyGuidance(
  shippie: AiRunner | undefined,
  state: ChiwitState,
  today = localDate(),
): Promise<{ text: string; source: 'ai' | 'local' }> {
  const persona: CoachPersona = state.coachPersona ?? 'gentle';
  const fallback = composeGuidance(state, today, persona);
  if (!state.aiConsent || !shippie || !hasPath(state)) {
    return { text: fallback, source: 'local' };
  }
  try {
    const ctx = buildCoachContext(state, today);
    const result = await shippie.ai.run({
      task: 'generate',
      input: guidancePrompt(persona) + JSON.stringify(ctx),
      options: { maxWords: 45 },
      timeoutMs: 12_000,
    });
    if (
      result &&
      result.source !== 'unavailable' &&
      typeof result.output === 'string' &&
      result.output.trim()
    ) {
      return { text: result.output.trim(), source: 'ai' };
    }
  } catch {
    /* fall through to deterministic */
  }
  return { text: fallback, source: 'local' };
}
