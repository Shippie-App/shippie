import type { RequestHandler } from './$types';
import { handleNsObjectGet, handleNsObjectPut } from '../../handle';

/** Fetch a namespace-keyed object (404 if absent or caller not a member). */
export const GET: RequestHandler = (event) => handleNsObjectGet(event);

/** Store a namespace-keyed object. If-Match guards against stale writes. */
export const PUT: RequestHandler = (event) => handleNsObjectPut(event);
