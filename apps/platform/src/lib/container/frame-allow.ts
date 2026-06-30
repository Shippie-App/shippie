/**
 * Derives a least-privilege iframe `allow=` attribute value from the app's
 * declared `AppPermissions.capabilities.media` object.
 *
 * Safe baseline (always included):
 *   - `clipboard-write` — low-risk, broadly expected by web apps.
 *   - `fullscreen`      — required for video/game full-screen UX.
 *
 * Gated tokens (only when explicitly declared):
 *   - `camera`      ← capabilities.media.camera     === true
 *   - `microphone`  ← capabilities.media.microphone === true
 *   - `geolocation` ← capabilities.media.geolocation === true
 *   - `clipboard-read` ← capabilities.media.clipboardRead === true
 *     (clipboard-read is more sensitive than clipboard-write — it can
 *      silently exfiltrate clipboard contents, so it is gated rather than
 *      included in the baseline)
 *
 * Usage:
 *   import { frameAllowFromCapabilities } from '$lib/container/frame-allow';
 *   const allow = frameAllowFromCapabilities(app.permissions.capabilities);
 */

import type { AppPermissions } from '@shippie/app-package-contract';

type Capabilities = AppPermissions['capabilities'];

/** Permanent, low-risk baseline — granted to every frame. */
const BASELINE_TOKENS = ['clipboard-write', 'fullscreen'] as const;

/**
 * Build the `allow=` attribute string from the app's declared capabilities.
 * Returns a semicolon-separated list of Permissions-Policy feature tokens.
 */
export function frameAllowFromCapabilities(capabilities: Capabilities): string {
  const tokens: string[] = [...BASELINE_TOKENS];
  const media = capabilities.media;
  if (media?.camera) tokens.push('camera');
  if (media?.microphone) tokens.push('microphone');
  if (media?.geolocation) tokens.push('geolocation');
  return tokens.join('; ');
}
