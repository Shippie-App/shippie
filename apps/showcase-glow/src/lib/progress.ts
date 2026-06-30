/**
 * Glow — deterministic progress + weekly-letter engine.
 *
 * Check-in metrics are gentle 1–5 reads where 5 is best (calm, smooth,
 * hydrated, clear, comfortable). We scale them to a 0–100 "comfort" composite
 * for the trend chart, and write a plain, non-medical weekly letter with no AI
 * required. The AI polish (ai.ts) is strictly optional and only ever sees
 * these aggregate numbers + observations — never raw notes or photos.
 */
import {
  CHECKIN_METRICS,
  CHECKIN_METRIC_LABELS,
  type Checkin,
  type CheckinMetric,
} from '../db/schema.ts';

export interface WeekPoint {
  week: number;
  /** 0–100 composite comfort score. */
  composite: number;
  perMetric: Record<CheckinMetric, number>;
}

export interface MetricDelta {
  metric: CheckinMetric;
  label: string;
  /** Latest 0–100 value. */
  value: number;
  /** Change vs previous week in 0–100 points (rounded). */
  delta: number;
}

/** Map a 1–5 read to a 0–100 score (1→20 … 5→100). Clamps + handles nulls. */
export function metricScore(value: number | null | undefined): number {
  if (value == null || Number.isNaN(value)) return 0;
  const clamped = Math.max(1, Math.min(5, value));
  return Math.round((clamped / 5) * 100);
}

/** Composite 0–100 for one check-in = mean of its metric scores. */
export function weekComposite(c: Checkin): number {
  const scores = CHECKIN_METRICS.map((m) => metricScore(c[m]));
  const sum = scores.reduce((a, b) => a + b, 0);
  return Math.round(sum / CHECKIN_METRICS.length);
}

/** Build the ordered weekly trend series from check-ins (ascending by date). */
export function trendSeries(checkins: Checkin[]): WeekPoint[] {
  return checkins.map((c, i) => {
    const perMetric = {} as Record<CheckinMetric, number>;
    for (const m of CHECKIN_METRICS) perMetric[m] = metricScore(c[m]);
    return { week: c.week ?? i + 1, composite: weekComposite(c), perMetric };
  });
}

/** Per-metric latest value + delta vs the previous check-in. */
export function metricDeltas(checkins: Checkin[]): MetricDelta[] {
  if (checkins.length === 0) return [];
  const latest = checkins[checkins.length - 1]!;
  const prev = checkins.length >= 2 ? checkins[checkins.length - 2]! : null;
  return CHECKIN_METRICS.map((metric) => {
    const value = metricScore(latest[metric]);
    const delta = prev ? value - metricScore(prev[metric]) : 0;
    return { metric, label: CHECKIN_METRIC_LABELS[metric], value, delta };
  });
}

export interface TrendSummary {
  /** Number of check-ins logged. */
  weeks: number;
  latestComposite: number;
  /** Composite change vs previous week (0 if <2 weeks). */
  compositeDelta: number;
  biggestGain: MetricDelta | null;
  biggestDrop: MetricDelta | null;
}

export function summariseTrend(checkins: Checkin[]): TrendSummary {
  const series = trendSeries(checkins);
  const deltas = metricDeltas(checkins);
  const latest = series[series.length - 1];
  const prev = series.length >= 2 ? series[series.length - 2] : null;
  const moved = deltas.filter((d) => d.delta !== 0);
  const biggestGain = moved.length
    ? moved.reduce((best, d) => (d.delta > best.delta ? d : best))
    : null;
  const biggestDrop = moved.length
    ? moved.reduce((worst, d) => (d.delta < worst.delta ? d : worst))
    : null;
  return {
    weeks: checkins.length,
    latestComposite: latest?.composite ?? 0,
    compositeDelta: latest && prev ? latest.composite - prev.composite : 0,
    biggestGain: biggestGain && biggestGain.delta > 0 ? biggestGain : null,
    biggestDrop: biggestDrop && biggestDrop.delta < 0 ? biggestDrop : null,
  };
}

/** Bullet observations used both in-app and as AI prompt input (aggregate only). */
export function observations(checkins: Checkin[]): string[] {
  const s = summariseTrend(checkins);
  const out: string[] = [];
  if (s.weeks === 0) return ['No check-ins logged yet — log your first to start the trend.'];
  if (s.biggestGain) {
    out.push(`${s.biggestGain.label} improved +${s.biggestGain.delta} pts — your strongest gain this week.`);
  }
  if (s.biggestDrop) {
    out.push(`${s.biggestDrop.label} slipped ${s.biggestDrop.delta} pts — worth watching.`);
  }
  if (!s.biggestGain && !s.biggestDrop && s.weeks >= 2) {
    out.push('Scores held steady this week — consistency is doing its job.');
  }
  if (s.weeks >= 2) {
    const dir = s.compositeDelta > 0 ? 'up' : s.compositeDelta < 0 ? 'down' : 'level';
    out.push(`Overall comfort is ${dir} (${s.latestComposite}/100 this week).`);
  } else {
    out.push(`Baseline comfort logged at ${s.latestComposite}/100.`);
  }
  return out;
}

/**
 * Deterministic weekly "skin letter" — the default, offline summary. Calm,
 * specific, non-medical. The AI version (ai.ts) only ever polishes this same
 * aggregate content.
 */
export function weeklyLetter(checkins: Checkin[]): string {
  if (checkins.length === 0) {
    return 'No check-ins yet. Log your first weekly check-in and your skin letter will appear here — a plain, honest read on how things are trending.';
  }
  const s = summariseTrend(checkins);
  const parts: string[] = [];

  if (s.biggestGain) {
    parts.push(
      `Your ${s.biggestGain.label.toLowerCase()} showed the clearest improvement this week, up ${s.biggestGain.delta} points.`,
    );
  } else if (s.weeks >= 2 && s.compositeDelta >= 0) {
    parts.push('Your skin held steady this week, which is a good sign that your routine is settling in.');
  } else {
    parts.push('This was a quieter week for your skin.');
  }

  if (s.biggestDrop) {
    parts.push(
      `${s.biggestDrop.label} slipped a little — keep an eye on it, and consider whether a recent change or the weather may be playing a part.`,
    );
  }

  if (s.weeks >= 4) {
    parts.push(
      `Across ${s.weeks} weeks your overall comfort sits at ${s.latestComposite}/100. Consistency tends to matter more than adding products — consider holding your current routine before changing anything.`,
    );
  } else {
    parts.push(
      `You're ${s.weeks} week${s.weeks === 1 ? '' : 's'} in. Give your routine a few more weeks of consistency before judging results.`,
    );
  }

  parts.push('None of this is medical advice — if something feels off, it’s always worth asking a dermatologist.');
  return parts.join(' ');
}
