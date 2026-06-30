import { createShippieIframeSdk, type ShippieIframeSdk } from '@shippie/iframe-sdk';

let sdk: ShippieIframeSdk | null = null;

function getSdk(): ShippieIframeSdk {
  if (!sdk) sdk = createShippieIframeSdk({ appId: 'app_wayfarer' });
  return sdk;
}

export type WayfarerIntent = 'place-pinned' | 'trip-note' | 'expense-logged';

/**
 * Maps save category → registered intent.
 * place/experience/neighbourhood → 'place-pinned'
 * tip → 'trip-note'
 * food → no broadcast (food saves don't emit an intent)
 * expense → 'expense-logged' (called separately)
 */
export function emitSaveIntent(
  category: 'place' | 'food' | 'tip' | 'experience' | 'neighbourhood',
  row: Record<string, unknown>,
): void {
  let intent: WayfarerIntent | null = null;
  if (category === 'place' || category === 'experience' || category === 'neighbourhood') {
    intent = 'place-pinned';
  } else if (category === 'tip') {
    intent = 'trip-note';
  }
  // food: no broadcast
  if (!intent) return;

  try {
    getSdk().intent.broadcast(intent, [row]);
  } catch {
    /* iframe sdk no-ops outside the container */
  }
}
