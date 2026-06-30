// Builds the request shape for deleting a Drop. The delete endpoint
// (`DELETE /api/drops/[id]`) authorizes EITHER the owner's session cookie OR an
// anon delete-token header (`x-shippie-drop-delete-token`). A signed-in owner
// rides the cookie; an anon drop carries the token it stored at create time.
// Kept out of the route module so it's unit-testable.

export const DELETE_TOKEN_HEADER = 'x-shippie-drop-delete-token';

export interface DeleteRequest {
  path: string;
  method: 'DELETE';
  headers: Record<string, string>;
}

/**
 * @param id the drop id to delete
 * @param deleteToken the anon delete-token stored locally at create time, if any.
 *   When present it's sent as the delete-token header (anon path); otherwise the
 *   request relies on the owner session cookie.
 */
export function buildDeleteRequest(id: string, deleteToken?: string | null): DeleteRequest {
  const headers: Record<string, string> = {};
  if (deleteToken) headers[DELETE_TOKEN_HEADER] = deleteToken;
  return {
    path: `/api/drops/${encodeURIComponent(id)}`,
    method: 'DELETE',
    headers,
  };
}
