/**
 * Validates that a candidate iconUrl is a platform-hosted icon URL. New
 * uploads use same-origin /__shippie/app-icons/... paths; legacy R2-hosted
 * URLs remain accepted so old saved identities can still be patched.
 *
 * Placed in a colocated non-route module so it can be imported by both the
 * route handler and tests (SvelteKit route files may not export bare helpers).
 */
import { isStoredIconUrl } from '$server/icons/ingest';

export const ICON_URL_HOST = ['r2', 'shippie', 'app'].join('.');

/**
 * Returns `true` when `candidate` is a valid, platform-hosted icon URL.
 * A valid URL must:
 *   - be a same-origin ingested icon path, or
 *   - be an absolute legacy `https:` URL on the platform icon bucket host
 */
export function isValidIconUrl(candidate: string): boolean {
  if (isStoredIconUrl(candidate)) return true;
  let url: URL;
  try {
    url = new URL(candidate);
  } catch {
    return false;
  }
  return url.protocol === 'https:' && url.hostname === ICON_URL_HOST;
}
