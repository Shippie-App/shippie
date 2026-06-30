/**
 * GET /__shippie/app-share-images/:appId/:file
 *
 * Serves maker share-card images ingested into R2 from the same origin.
 * Stored under APPS at `app-share-images/{appId}/{file}`.
 */
import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { appShareImageKey } from '$server/presentation/assets';

const ALLOWED_FILE = /^share\.(png|webp|jpg)$/;

export const GET: RequestHandler = async ({ params, platform }) => {
  if (!platform?.env.APPS) throw error(503, 'storage unavailable');
  const { appId, file } = params;
  if (!appId || !ALLOWED_FILE.test(file ?? '')) throw error(404, 'Not found');

  const ext = (file as string).split('.').pop() as string;
  const object = await platform.env.APPS.get(appShareImageKey(appId, ext));
  if (!object) throw error(404, 'Not found');

  const bytes = new Uint8Array(await object.arrayBuffer());
  return new Response(bytes, {
    headers: {
      'content-type': object.httpMetadata?.contentType ?? 'application/octet-stream',
      'cache-control': 'public, max-age=31536000, immutable',
    },
  });
};
