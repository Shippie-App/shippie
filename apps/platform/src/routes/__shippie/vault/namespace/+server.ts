import type { RequestHandler } from './$types';
import { handleNamespacePost } from './handle';

/** Mint or return the caller's primary namespace. Idempotent. */
export const POST: RequestHandler = (event) => handleNamespacePost(event);
