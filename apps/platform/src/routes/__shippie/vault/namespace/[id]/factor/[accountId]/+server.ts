import type { RequestHandler } from './$types';
import { handleNsFactorPut } from '../../handle';

/**
 * Add a factor to a namespace.
 * Caller must already own the namespace; registers the target accountId
 * as an owner and stores the wrapped MK for them.
 * Body: { wrappedMk, alg, role? }
 */
export const PUT: RequestHandler = (event) => handleNsFactorPut(event);
