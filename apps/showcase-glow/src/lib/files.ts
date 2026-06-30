/**
 * Glow — progress-photo storage.
 *
 * Photos are the most sensitive thing in this app. They are stored as local
 * files via `window.shippie.local.files` inside the container, and NEVER sent
 * to AI or any server. In standalone dev (no container) we keep a small,
 * downscaled JPEG data-URL in localStorage so the app stays usable offline.
 *
 * The DB only ever stores a file_key string — the bytes live in files/
 * localStorage, keyed by that string.
 */
import type { ShippieLocalFiles } from '@shippie/local-runtime-contract';

const DEV_PREFIX = 'glow.photo.';
const FILE_DIR = 'progress';

interface ShippieGlobal {
  local?: { files?: ShippieLocalFiles };
}

function resolveFiles(): ShippieLocalFiles | null {
  if (typeof window === 'undefined') return null;
  const shippie = (window as unknown as { shippie?: ShippieGlobal }).shippie;
  return shippie?.local?.files ?? null;
}

function randomKey(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  return `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

/** Downscale an image File to a compact JPEG data-URL (max edge ~640px). */
async function downscaleToDataUrl(file: File | Blob, maxEdge = 640): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
  const w = Math.round(bitmap.width * scale);
  const h = Math.round(bitmap.height * scale);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('no canvas context');
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close?.();
  return canvas.toDataURL('image/jpeg', 0.72);
}

/**
 * Persist a captured photo. Returns the file_key to store on the row.
 * Container path uses local files; dev fallback uses a downscaled data-URL.
 */
export async function savePhoto(file: File | Blob): Promise<string> {
  const files = resolveFiles();
  const id = randomKey();
  if (files) {
    const path = `${FILE_DIR}/${id}.jpg`;
    await files.write(path, file);
    return `file:${path}`;
  }
  // Dev fallback — downscale so we never blow localStorage quota with a face photo.
  try {
    const dataUrl = await downscaleToDataUrl(file);
    localStorage.setItem(DEV_PREFIX + id, dataUrl);
    return `dev:${id}`;
  } catch {
    return `dev:${id}`; // best-effort: key exists even if storage failed
  }
}

/** Resolve a displayable URL for a stored photo. Returns null if missing. */
export async function getPhotoUrl(fileKey: string | null | undefined): Promise<string | null> {
  if (!fileKey) return null;
  if (fileKey.startsWith('dev:')) {
    return localStorage.getItem(DEV_PREFIX + fileKey.slice(4));
  }
  if (fileKey.startsWith('file:')) {
    const files = resolveFiles();
    if (!files) return null;
    try {
      const blob = await files.read(fileKey.slice(5));
      return URL.createObjectURL(blob);
    } catch {
      return null;
    }
  }
  return null;
}

export async function deletePhotoFile(fileKey: string | null | undefined): Promise<void> {
  if (!fileKey) return;
  if (fileKey.startsWith('dev:')) {
    localStorage.removeItem(DEV_PREFIX + fileKey.slice(4));
    return;
  }
  if (fileKey.startsWith('file:')) {
    const files = resolveFiles();
    if (files) {
      try {
        await files.delete(fileKey.slice(5));
      } catch {
        /* already gone */
      }
    }
  }
}
