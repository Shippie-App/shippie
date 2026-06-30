export interface ShippieJsonValidation {
  ok: true;
  value: Record<string, unknown>;
}

export interface ShippieJsonRejection {
  ok: false;
  error: string;
}

/**
 * Light validation for maker shippie.json overrides. The deploy pipeline is
 * still the canonical parser; this catches obvious invalid dashboard/API
 * writes before they become "why did my next deploy fail?" moments.
 */
export function validateShippieJsonOverride(
  parsed: unknown,
): ShippieJsonValidation | ShippieJsonRejection {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, error: 'shippie.json must be a JSON object.' };
  }
  const obj = parsed as Record<string, unknown>;
  const HEX_RE = /^#[0-9a-fA-F]{6}$/;
  if (obj.themeColor !== undefined && (typeof obj.themeColor !== 'string' || !HEX_RE.test(obj.themeColor))) {
    return { ok: false, error: 'themeColor must be a 6-digit hex like #E8603C.' };
  }
  if (obj.theme_color !== undefined && (typeof obj.theme_color !== 'string' || !HEX_RE.test(obj.theme_color))) {
    return { ok: false, error: 'theme_color must be a 6-digit hex like #E8603C.' };
  }
  if (
    obj.backgroundColor !== undefined &&
    (typeof obj.backgroundColor !== 'string' || !HEX_RE.test(obj.backgroundColor))
  ) {
    return { ok: false, error: 'backgroundColor must be a 6-digit hex like #FFFFFF.' };
  }
  if (
    obj.background_color !== undefined &&
    (typeof obj.background_color !== 'string' || !HEX_RE.test(obj.background_color))
  ) {
    return { ok: false, error: 'background_color must be a 6-digit hex like #FFFFFF.' };
  }
  if (obj.presentation !== undefined) {
    const valid = validatePresentation(obj.presentation);
    if (!valid.ok) return valid;
  }
  if (obj.sound !== undefined && typeof obj.sound !== 'boolean') {
    return { ok: false, error: 'sound must be a boolean.' };
  }
  if (obj.ai !== undefined && obj.ai !== false && !Array.isArray(obj.ai)) {
    return { ok: false, error: 'ai must be an array of task names or false.' };
  }
  return { ok: true, value: obj };
}

function validatePresentation(value: unknown): ShippieJsonValidation | ShippieJsonRejection {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return { ok: false, error: 'presentation must be an object.' };
  }
  const obj = value as Record<string, unknown>;
  for (const key of ['icon', 'logo'] as const) {
    if (obj[key] !== undefined && !isBundlePath(obj[key])) {
      return { ok: false, error: `presentation.${key} must be a bundle-relative path.` };
    }
  }
  if (obj.icons !== undefined) {
    if (!obj.icons || typeof obj.icons !== 'object' || Array.isArray(obj.icons)) {
      return { ok: false, error: 'presentation.icons must be an object.' };
    }
    const icons = obj.icons as Record<string, unknown>;
    for (const key of ['32', '180', '192', '512', 'apple_touch', 'maskable']) {
      if (icons[key] !== undefined && !isBundlePath(icons[key])) {
        return { ok: false, error: `presentation.icons.${key} must be a bundle-relative path.` };
      }
    }
  }
  if (obj.share !== undefined) {
    if (!obj.share || typeof obj.share !== 'object' || Array.isArray(obj.share)) {
      return { ok: false, error: 'presentation.share must be an object.' };
    }
    const share = obj.share as Record<string, unknown>;
    if (share.title !== undefined && typeof share.title !== 'string') {
      return { ok: false, error: 'presentation.share.title must be a string.' };
    }
    if (share.description !== undefined && typeof share.description !== 'string') {
      return { ok: false, error: 'presentation.share.description must be a string.' };
    }
    if (share.image !== undefined && !isBundlePath(share.image)) {
      return { ok: false, error: 'presentation.share.image must be a bundle-relative path.' };
    }
    if (share.template !== undefined && share.template !== 'app-card' && share.template !== 'image') {
      return { ok: false, error: 'presentation.share.template must be app-card or image.' };
    }
  }
  return { ok: true, value: obj };
}

function isBundlePath(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  return Boolean(trimmed) && !/^(?:https?:|data:|javascript:|\/\/)/i.test(trimmed) && !trimmed.includes('..') && !trimmed.includes('\\');
}
