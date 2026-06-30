/**
 * Cross-app intent broadcasts. Inside the Shippie container these reach
 * sibling apps and /today via the bridge; standalone (subdomain or local
 * preview) the SDK no-ops, so callers never need to care where they run.
 */
import { createShippieIframeSdk, type ShippieIframeSdk } from '@shippie/iframe-sdk';

let sdk: ShippieIframeSdk | null = null;

function getSdk(): ShippieIframeSdk | null {
  if (sdk) return sdk;
  try {
    sdk = createShippieIframeSdk({ appId: 'app_cannon' });
  } catch {
    sdk = null;
  }
  return sdk;
}

function broadcast(intent: string, row: Record<string, unknown>): void {
  try {
    getSdk()?.intent.broadcast(intent, [row]);
  } catch {
    /* outside the container — nothing to tell */
  }
}

export function broadcastMatchStarting(matchId: string, opponent: string, kickoffUtc: string): void {
  broadcast('match-starting', { matchId, opponent, kickoffUtc, club: 'Arsenal' });
}

export function broadcastScoreUpdated(matchId: string, home: number, away: number, minute: number | null): void {
  broadcast('score-updated', { matchId, home, away, minute, club: 'Arsenal' });
}

export function broadcastFanReaction(matchId: string | null, kind: 'take' | 'gauge' | 'prediction'): void {
  broadcast('fan-reaction', { matchId, kind, at: new Date().toISOString() });
}

/**
 * Safe-edge plumbing. Standalone/PWA gets env(safe-area-inset-*) via CSS;
 * inside the Shippie container the host posts its gesture geometry instead,
 * and we mirror it into the same CSS variables.
 */
export function armSafeEdges(): () => void {
  try {
    const sdk = getSdk();
    if (!sdk?.inContainer) return () => undefined;
    return sdk.safeEdges.onHostInsets((insets) => {
      const root = document.documentElement.style;
      root.setProperty('--safe-top', `${Math.max(0, insets.top)}px`);
      root.setProperty('--safe-bottom', `${Math.max(0, insets.bottom)}px`);
      root.setProperty('--safe-left', `${Math.max(0, insets.left)}px`);
      root.setProperty('--safe-right', `${Math.max(0, insets.right)}px`);
    });
  } catch {
    return () => undefined;
  }
}
