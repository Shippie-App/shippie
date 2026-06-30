/**
 * humanizeTtl — turn a Drop's ISO `expiresAt` into the plain-words duration used
 * in the DropResult proof line "⏱ gone in {duration}. Nothing left behind."
 *
 * Measured from now (the moment the link goes live). Rounds to whole hours under
 * a day, whole days at a day or more. Returns "soon" for a missing/past expiry.
 */
export function humanizeTtl(expiresAt: string | null | undefined, now: number = Date.now()): string {
  if (!expiresAt) return 'soon';
  const ms = Date.parse(expiresAt) - now;
  if (!Number.isFinite(ms) || ms <= 0) return 'soon';

  const hours = ms / 3_600_000;
  // ≤ 24h renders in hours so the 24h default reads "24 hours" (the mockup
  // copy), not "1 day". Past a day it rounds to whole days.
  if (Math.round(hours) <= 24) {
    const h = Math.max(1, Math.round(hours));
    return `${h} ${h === 1 ? 'hour' : 'hours'}`;
  }
  const days = Math.round(hours / 24);
  return `${days} ${days === 1 ? 'day' : 'days'}`;
}

/**
 * splitDropKey — split a Drop share URL into the part before the `#key=`
 * fragment and the fragment itself (key included, e.g. "#key=k7q…"), so the key
 * can be rendered in the accent colour. When there is no fragment, `key` is ''.
 */
export function splitDropKey(url: string): { prefix: string; key: string } {
  const i = url.indexOf('#key=');
  if (i === -1) return { prefix: url, key: '' };
  return { prefix: url.slice(0, i), key: url.slice(i) };
}
