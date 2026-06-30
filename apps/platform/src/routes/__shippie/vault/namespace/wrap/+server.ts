import type { RequestHandler } from './$types';
import { handleWrapGet, handleWrapPut } from '../handle';

/** Retrieve the caller's wrapped MK for a namespace (X-Vault-Data-Id header). */
export const GET: RequestHandler = (event) => handleWrapGet(event);

/** Store the caller's wrapped MK for an owned namespace. */
export const PUT: RequestHandler = (event) => handleWrapPut(event);
