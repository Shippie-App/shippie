import type { PageServerLoad } from './$types';

/**
 * /v/[id] — QR device-transfer redeem page.
 *
 * The recovery phrase is sealed inside a one-time envelope stored server-side.
 * The decryption key lives ONLY in the URL fragment (#k=...) and NEVER reaches
 * this server. This load function returns only the public transfer ID so the
 * client can fetch + decrypt fully in the browser.
 */
export const prerender = false;

export const load: PageServerLoad = async ({ params }) => {
  return { id: params.id };
};
