// src/lib/drops/respond-payload.ts
//
// Builds the plaintext that gets SEALED for a /f reply, before it ever touches
// crypto. Two shapes:
//   - free-text (no creator fields): the raw string, sealed as-is (legacy path).
//   - structured (creator defined fields): versioned JSON
//       { v: 1, values: { [fieldId]: value } }
//     so the /you reader can re-pair each value with its field label. The `v:1`
//     sentinel lets the read side tell a structured reply from a JSON-shaped
//     free-text reply (see parse-response.ts).
//
// Pure (no DOM, no crypto) so it unit-tests cleanly and the /f route can import
// it without a route-export violation.

import type { CollectField } from './collect-fields';

/** The structured-reply envelope version. Mirrored by parse-response.ts. */
export const RESPONSE_PAYLOAD_VERSION = 1;

/**
 * Build the plaintext to seal.
 *  - `fields` null/empty + a string `input` → return the raw string (free-text).
 *  - `fields` present + a values map → `{v:1,values}` JSON keyed by field id.
 *    Values are trimmed; empty optional fields are omitted; an empty REQUIRED
 *    field throws (the form should block first — this is the last guard).
 */
export function buildResponsePlaintext(
  fields: CollectField[] | null | undefined,
  input: string | Record<string, string>,
): string {
  if (!fields || fields.length === 0) {
    return typeof input === 'string' ? input : '';
  }

  const raw = (typeof input === 'string' ? {} : input) as Record<string, string>;
  const values: Record<string, string> = {};

  for (const field of fields) {
    const value = typeof raw[field.id] === 'string' ? raw[field.id]!.trim() : '';
    if (!value) {
      if (field.required) throw new Error(`Please fill in "${field.label}".`);
      continue;
    }
    values[field.id] = value;
  }

  return JSON.stringify({ v: RESPONSE_PAYLOAD_VERSION, values });
}
