import type { RequestHandler } from './$types';
import { handleNsWrapDelete } from '../handle';

/**
 * Revoke the caller's factor access to this namespace.
 * Removes only the caller's vault_key_wraps + vault_data_owners rows.
 * Namespace objects and other factors are NOT affected.
 */
export const DELETE: RequestHandler = (event) => handleNsWrapDelete(event);
