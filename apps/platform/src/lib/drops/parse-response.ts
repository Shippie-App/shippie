// src/lib/drops/parse-response.ts
//
// Read-side counterpart to respond-payload.ts. A decrypted /f reply is either a
// structured envelope `{v:1,values:{…}}` or a raw free-text string. This returns
// a discriminated branch so the /you read panel can render `label → value` rows
// for structured replies and plain text otherwise.
//
// SECURITY: the `v === 1` sentinel is the whole guard — a free-text reply that
// happens to be JSON-shaped (someone pasted `{"a":1}`) lacks `v:1` and falls
// through to `text`, so it's never misrendered as a structured reply.

export type ParsedResponse =
  | { kind: 'structured'; values: Record<string, string> }
  | { kind: 'text'; text: string };

export function parseResponse(text: string): ParsedResponse {
  try {
    const parsed = JSON.parse(text) as unknown;
    if (
      parsed &&
      typeof parsed === 'object' &&
      (parsed as { v?: unknown }).v === 1 &&
      (parsed as { values?: unknown }).values &&
      typeof (parsed as { values?: unknown }).values === 'object'
    ) {
      return { kind: 'structured', values: (parsed as { values: Record<string, string> }).values };
    }
  } catch {
    // Not JSON → free text.
  }
  return { kind: 'text', text };
}
