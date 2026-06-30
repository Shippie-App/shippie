/**
 * Glow — derm prep report (local, user-initiated export).
 *
 * Builds a self-contained, printable HTML document from on-device data and
 * triggers a download. No network, no upload — the bytes are generated in the
 * browser and saved by the user. This is the only path (besides AI opt-in)
 * where skin data leaves the app, and it's always a deliberate user action.
 */
import {
  CHECKIN_METRIC_LABELS,
  GOAL_LABELS,
  CONCERN_LABELS,
  SKIN_TYPE_LABELS,
  PRODUCT_CATEGORY_LABELS,
  TIME_OF_DAY_LABELS,
  type Checkin,
  type Concern,
  type GoalKey,
  type Product,
  type ProgressPhoto,
  type RoutineStep,
  type SkinProfileView,
  type TimeOfDay,
} from '../db/schema.ts';
import { metricDeltas, summariseTrend, weeklyLetter } from './progress.ts';

export interface DermReportData {
  profile: SkinProfileView;
  goals: GoalKey[];
  products: Product[];
  routine: RoutineStep[];
  checkins: Checkin[];
  photos: ProgressPhoto[];
  generatedAt: string;
}

function esc(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Build the full derm-prep report as a standalone HTML string. */
export function buildDermReportHtml(data: DermReportData): string {
  const { profile, goals, products, routine, checkins, photos, generatedAt } = data;
  const trend = summariseTrend(checkins);
  const deltas = metricDeltas(checkins);
  const letter = weeklyLetter(checkins);

  const concernList = profile.concerns.map((c) => CONCERN_LABELS[c as Concern] ?? c).join(', ') || '—';
  const goalList = goals.map((g) => GOAL_LABELS[g] ?? g).join(', ') || '—';

  const routineRows = (tod: TimeOfDay) =>
    routine
      .filter((s) => s.time_of_day === tod || s.time_of_day === 'both')
      .map(
        (s, i) =>
          `<tr><td>${i + 1}</td><td>${esc(s.name)}</td><td>${
            s.category ? PRODUCT_CATEGORY_LABELS[s.category] : '—'
          }</td></tr>`,
      )
      .join('') || '<tr><td colspan="3" class="muted">No steps</td></tr>';

  const productRows =
    products
      .map(
        (p) =>
          `<tr><td>${esc(p.name)}</td><td>${esc(p.brand ?? '—')}</td><td>${
            p.category ? PRODUCT_CATEGORY_LABELS[p.category] : '—'
          }</td><td>${esc(p.status ?? 'active')}</td><td>${esc(p.retired_reason ?? '')}</td></tr>`,
      )
      .join('') || '<tr><td colspan="5" class="muted">No products on shelf</td></tr>';

  const checkinRows =
    checkins
      .map(
        (c) =>
          `<tr><td>W${c.week ?? ''}</td><td>${esc(c.date)}</td>` +
          `<td>${c.redness ?? '—'}</td><td>${c.texture ?? '—'}</td><td>${c.hydration ?? '—'}</td>` +
          `<td>${c.breakouts ?? '—'}</td><td>${c.sensitivity ?? '—'}</td>` +
          `<td>${esc(c.note ?? '')}</td></tr>`,
      )
      .join('') || '<tr><td colspan="8" class="muted">No check-ins logged</td></tr>';

  const deltaList =
    deltas
      .map(
        (d) =>
          `<li>${d.label}: ${d.value}/100 (${d.delta > 0 ? '+' : ''}${d.delta} vs last week)</li>`,
      )
      .join('') || '<li class="muted">No check-in data</li>';

  const photoList =
    photos.length > 0
      ? `<ul>${photos.map((p) => `<li>Week ${p.week ?? '—'} · ${esc(p.date)}</li>`).join('')}</ul>`
      : '<p class="muted">No progress photos recorded. (Photos stay on the device and are never included in this report — only their count and dates.)</p>';

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<title>Glow — Skin Prep Report</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
  :root { color-scheme: light; }
  * { box-sizing: border-box; }
  body { font-family: Georgia, 'Times New Roman', serif; color: #2C2A27; background: #FAF8F4; margin: 0; padding: 32px; line-height: 1.5; }
  .wrap { max-width: 760px; margin: 0 auto; }
  h1 { font-size: 28px; font-style: italic; color: #A95F79; margin: 0 0 2px; }
  h2 { font-size: 15px; text-transform: uppercase; letter-spacing: .1em; color: #7A7570; border-bottom: 1px solid #E6E1D8; padding-bottom: 6px; margin: 28px 0 12px; font-family: Arial, sans-serif; }
  .sub { color: #7A7570; font-size: 13px; font-family: Arial, sans-serif; margin: 0 0 8px; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; font-family: Arial, sans-serif; }
  th, td { text-align: left; padding: 7px 8px; border-bottom: 1px solid #ECE7DE; vertical-align: top; }
  th { color: #7A7570; font-weight: 600; }
  .kv { font-family: Arial, sans-serif; font-size: 14px; }
  .kv b { display: inline-block; min-width: 130px; color: #7A7570; font-weight: 600; }
  .letter { background: #FFF8F9; border: 1px solid #EFE2E6; border-radius: 10px; padding: 16px 18px; font-style: italic; }
  .muted { color: #BCBAB5; }
  .foot { margin-top: 32px; font-size: 12px; color: #BCBAB5; font-family: Arial, sans-serif; }
  @media print { body { background: #fff; padding: 0; } }
</style></head>
<body><div class="wrap">
  <h1>Glow</h1>
  <p class="sub">Skin prep report · generated ${esc(generatedAt)} · for your dermatologist visit</p>

  <h2>Skin profile</h2>
  <div class="kv">
    <p><b>Skin type</b> ${profile.skinType ? SKIN_TYPE_LABELS[profile.skinType] : '—'}</p>
    <p><b>Concerns</b> ${esc(concernList)}</p>
    <p><b>Goals</b> ${esc(goalList)}</p>
    <p><b>Sensitivities</b> ${esc(profile.sensitivityNotes || '—')}</p>
  </div>

  <h2>AM routine</h2>
  <table><thead><tr><th>#</th><th>Product</th><th>Category</th></tr></thead><tbody>${routineRows('am')}</tbody></table>
  <h2>PM routine</h2>
  <table><thead><tr><th>#</th><th>Product</th><th>Category</th></tr></thead><tbody>${routineRows('pm')}</tbody></table>

  <h2>Product shelf</h2>
  <table><thead><tr><th>Product</th><th>Brand</th><th>Category</th><th>Status</th><th>Retired because</th></tr></thead><tbody>${productRows}</tbody></table>

  <h2>Check-in trend (${trend.weeks} weeks)</h2>
  <p class="sub">1–5 self-reported reads, where 5 is best. Latest comfort composite: ${trend.latestComposite}/100${
    trend.weeks >= 2 ? ` (${trend.compositeDelta > 0 ? '+' : ''}${trend.compositeDelta} vs last week)` : ''
  }.</p>
  <ul class="kv">${deltaList}</ul>
  <table><thead><tr><th>Week</th><th>Date</th><th>Red.</th><th>Text.</th><th>Hydr.</th><th>Break.</th><th>Sens.</th><th>Note</th></tr></thead><tbody>${checkinRows}</tbody></table>

  <h2>Weekly letter</h2>
  <div class="letter">${esc(letter)}</div>

  <h2>Progress photos</h2>
  ${photoList}

  <p class="foot">Generated locally by Glow. This is a personal prep summary, not a medical document or diagnosis. All data stays on your device unless you choose to share this file.</p>
</div></body></html>`;
}

/** Trigger a browser download of the report. Returns the filename used. */
export function downloadDermReport(html: string): string {
  const filename = `glow-skin-report-${new Date().toISOString().slice(0, 10)}.html`;
  const blob = new Blob([html], { type: 'text/html' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return filename;
}

export { CHECKIN_METRIC_LABELS, TIME_OF_DAY_LABELS };
