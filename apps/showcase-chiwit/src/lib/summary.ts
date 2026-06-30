// Clinician weekly summary — structured plain-text, composed from local data only.
// Distinct from the raw therapy export: this is a single-week, aggregated view.
import type { ChiwitState, DayLog, MoodWord } from './store';
import { localDate } from './store';
import { getWeekBounds } from './letter';
import { computeObservations, medAdherence } from './observations';

const MOOD_ORDER: MoodWord[] = ['heavy', 'low', 'okay', 'light', 'bright'];

function dateRange(start: Date, end: Date): string[] {
  const dates: string[] = [];
  const cur = new Date(start);
  while (cur <= end) {
    dates.push(localDate(cur));
    cur.setDate(cur.getDate() + 1);
  }
  return dates;
}

function sleepHours(day: DayLog): number | null {
  const entry = day.things['sleep'];
  if (!entry || entry.action !== 'done') return null;
  const m = (entry.detail ?? '').match(/^([\d.]+)h/);
  if (m && m[1]) return parseFloat(m[1]);
  return null;
}

export function clinicianSummaryText(
  state: ChiwitState,
  today: Date = new Date(),
): string {
  // Use the most recent completed Sun–Sat week, matching the letter logic.
  const { start, end } = getWeekBounds(today);
  const dates = dateRange(start, end);
  const days = dates
    .map((d) => state.days[d])
    .filter((d): d is DayLog => d !== undefined);

  const lines: string[] = [];
  lines.push('CHIWIT WEEKLY SUMMARY');
  lines.push(`Week: ${localDate(start)} to ${localDate(end)}`);
  lines.push(`Days logged: ${days.length} of 7`);
  lines.push('');

  // Mood distribution (counts per word)
  lines.push('MOOD');
  const moodCounts: Record<MoodWord, number> = {
    heavy: 0, low: 0, okay: 0, light: 0, bright: 0,
  };
  for (const d of days) {
    if (d.mood) moodCounts[d.mood]++;
  }
  const anyMood = MOOD_ORDER.some((w) => moodCounts[w] > 0);
  if (anyMood) {
    for (const w of MOOD_ORDER) {
      lines.push(`  ${w}: ${moodCounts[w]}`);
    }
  } else {
    lines.push('  no moods logged this week');
  }
  lines.push('');

  // Sleep
  const sleeps = days.map(sleepHours).filter((h): h is number => h !== null);
  if (sleeps.length > 0) {
    const avg = sleeps.reduce((a, b) => a + b, 0) / sleeps.length;
    lines.push(`SLEEP: avg ${avg.toFixed(1)}h across ${sleeps.length} ${sleeps.length === 1 ? 'night' : 'nights'} logged`);
  } else {
    lines.push('SLEEP: not logged this week');
  }

  // Medication adherence — over this completed week (anchored to its Saturday)
  const meds = medAdherence(state.days, 7, end);
  lines.push(`MEDICATION: taken ${meds.taken} of 7 days`);

  // Movement
  const moved = days.filter((d) =>
    Object.values(d.things).some((t) => t.kind === 'movement' && t.action === 'done'),
  ).length;
  lines.push(`MOVEMENT: ${moved} of 7 days`);

  // Hydration — average glasses across days with water logged
  const waterCounts = days
    .map((d) => {
      const w = d.things['water'];
      return w?.action === 'done' ? (w.count ?? 0) : null;
    })
    .filter((c): c is number => c !== null && c > 0);
  if (waterCounts.length > 0) {
    const avg = waterCounts.reduce((a, b) => a + b, 0) / waterCounts.length;
    lines.push(`HYDRATION: avg ${avg.toFixed(1)} glasses across ${waterCounts.length} ${waterCounts.length === 1 ? 'day' : 'days'}`);
  } else {
    lines.push('HYDRATION: not logged this week');
  }
  lines.push('');

  // Energy (words, counted — never numeric)
  const energyCounts: Record<string, number> = {};
  for (const d of days) {
    if (d.energy) energyCounts[d.energy] = (energyCounts[d.energy] ?? 0) + 1;
  }
  const energyEntries = Object.entries(energyCounts);
  if (energyEntries.length > 0) {
    lines.push(`ENERGY: ${energyEntries.map(([w, c]) => `${w} ${c}`).join(', ')}`);
  } else {
    lines.push('ENERGY: not logged this week');
  }

  // Symptoms (labels + dates, neutral — no interpretation)
  const symptomLines: string[] = [];
  for (const d of days) {
    for (const s of d.symptoms ?? []) {
      symptomLines.push(`  - ${d.date}: ${s.label}`);
    }
  }
  lines.push('SYMPTOMS');
  if (symptomLines.length > 0) {
    lines.push(...symptomLines);
  } else {
    lines.push('  none noted this week');
  }
  lines.push('');

  // Active observations (computed over all data, as on the Garden)
  const observations = computeObservations(
    state.days,
    state.ambient,
    state.dismissedObservations,
  );
  lines.push('OBSERVATIONS');
  if (observations.length > 0) {
    for (const obs of observations) {
      lines.push(`  - ${obs.text} (${obs.evidence})`);
    }
  } else {
    lines.push('  none active');
  }
  lines.push('');
  lines.push('Composed from local data only. No advice, no diagnosis.');

  return lines.join('\n');
}
