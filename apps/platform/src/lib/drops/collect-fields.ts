// src/lib/drops/collect-fields.ts
//
// The structured-reply schema for a "Let people respond" Drop. A creator can ask
// for up to a handful of named fields (Name / Coming? / Message…); each response
// is sealed as versioned JSON keyed by these field ids. This module owns the
// field shape + the create-time cleaner that turns raw builder rows into a safe,
// deduped, capped schema. Pure — no DOM, no crypto — so it unit-tests cleanly and
// can be imported by both the create UI and the (server) create path.

export type CollectFieldType = 'text' | 'longtext' | 'choice';

export interface CollectField {
  /** Stable slug derived from the label; the key responses are stored under. */
  id: string;
  label: string;
  type: CollectFieldType;
  /** For `choice` fields — the selectable options. */
  options?: string[];
  required?: boolean;
}

/** A loose builder row before cleaning — label/type may be blank or invalid. */
export interface RawCollectField {
  id?: string;
  label?: string;
  type?: string;
  options?: string[];
  required?: boolean;
}

const MAX_FIELDS = 5;
const VALID_TYPES: ReadonlySet<string> = new Set<CollectFieldType>(['text', 'longtext', 'choice']);
const DEFAULT_TYPE: CollectFieldType = 'longtext';

/** Slugify a label into an id: lowercase, alnum runs → single dashes, trimmed. */
function slugify(label: string): string {
  return label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * Clean raw builder rows into a safe schema:
 *  - non-array / empty input → `[]`
 *  - drop rows with an empty (whitespace-only) label
 *  - cap at 5 fields
 *  - derive a unique slug `id` from the label, with an indexed fallback when the
 *    label yields no slug chars or collides with an earlier id
 *  - default `type` to `longtext`; coerce unknown types to the default
 *  - preserve `options` (for choice) + `required`
 */
export function validateFields(raw: unknown): CollectField[] {
  if (!Array.isArray(raw)) return [];

  const out: CollectField[] = [];
  const seen = new Set<string>();

  for (const row of raw) {
    if (out.length >= MAX_FIELDS) break;
    if (!row || typeof row !== 'object') continue;

    const r = row as RawCollectField;
    const label = typeof r.label === 'string' ? r.label.trim() : '';
    if (!label) continue;

    const type: CollectFieldType =
      typeof r.type === 'string' && VALID_TYPES.has(r.type) ? (r.type as CollectFieldType) : DEFAULT_TYPE;

    // Unique slug id, falling back to an index when the label has no slug chars
    // or its slug collides with an earlier field.
    const base = slugify(label);
    let id = base;
    if (!id || seen.has(id)) {
      let n = out.length + 1;
      const stem = base || 'field';
      id = `${stem}-${n}`;
      while (seen.has(id)) {
        n += 1;
        id = `${stem}-${n}`;
      }
    }
    seen.add(id);

    const field: CollectField = { id, label, type };
    if (type === 'choice' && Array.isArray(r.options)) {
      const options = r.options.map((o) => String(o).trim()).filter((o) => o.length > 0);
      if (options.length > 0) field.options = options;
    }
    if (r.required) field.required = true;

    out.push(field);
  }

  return out;
}
