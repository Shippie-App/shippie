import type { R2Bucket } from '@cloudflare/workers-types';

export const ALLOWED_PRESENTATION_IMAGE_TYPES: Record<string, string> = {
  'image/png': 'png',
  'image/webp': 'webp',
  'image/jpeg': 'jpg',
};

export const MAX_SHARE_IMAGE_BYTES = 2 * 1024 * 1024;

export type PresentationImageResult =
  | { ok: true; url: string; key: string; contentType: string }
  | { ok: false; reason: string };

const STORED_SHARE_IMAGE_PATH = /^\/__shippie\/app-share-images\/[^/]+\/share\.(?:png|webp|jpg)$/i;

export function appShareImagePath(appId: string, ext: string): string {
  return `/__shippie/app-share-images/${appId}/share.${ext}`;
}

export function appShareImageKey(appId: string, ext: string): string {
  return `app-share-images/${appId}/share.${ext}`;
}

export function isStoredShareImageUrl(value: string | null | undefined): value is string {
  return typeof value === 'string' && STORED_SHARE_IMAGE_PATH.test(value);
}

export function isIngestablePresentationImageUrl(value: string | null | undefined): boolean {
  if (!value || isStoredShareImageUrl(value)) return false;
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
}

export function validatePresentationImageResponse(
  contentType: string | null,
  byteLength: number,
  maxBytes = MAX_SHARE_IMAGE_BYTES,
): { ok: true; ext: string; contentType: string } | { ok: false; reason: string } {
  const type = (contentType ?? '').split(';')[0].trim().toLowerCase();
  const ext = ALLOWED_PRESENTATION_IMAGE_TYPES[type];
  if (!ext) return { ok: false, reason: type === 'image/svg+xml' ? 'svg_not_supported' : 'unsupported_type' };
  if (byteLength <= 0) return { ok: false, reason: 'empty' };
  if (byteLength > maxBytes) return { ok: false, reason: 'too_large' };
  return { ok: true, ext, contentType: type };
}

export async function ingestRemoteShareImage(input: {
  r2: R2Bucket;
  appId: string;
  url: string;
  fetchImpl?: typeof fetch;
}): Promise<PresentationImageResult> {
  if (!isIngestablePresentationImageUrl(input.url)) {
    return { ok: false, reason: 'must_be_https' };
  }
  const doFetch = input.fetchImpl ?? fetch;
  let res: Response;
  try {
    res = await doFetch(input.url, { redirect: 'follow' });
  } catch {
    return { ok: false, reason: 'fetch_failed' };
  }
  if (!res.ok) return { ok: false, reason: `fetch_status_${res.status}` };

  const bytes = new Uint8Array(await res.arrayBuffer());
  const validation = validatePresentationImageResponse(res.headers.get('content-type'), bytes.byteLength);
  if (!validation.ok) return validation;

  const key = appShareImageKey(input.appId, validation.ext);
  await input.r2.put(key, bytes, {
    httpMetadata: {
      contentType: validation.contentType,
      cacheControl: 'public, max-age=31536000, immutable',
    },
  });
  return {
    ok: true,
    url: appShareImagePath(input.appId, validation.ext),
    key,
    contentType: validation.contentType,
  };
}
