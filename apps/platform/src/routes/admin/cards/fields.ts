import type { TemplateField } from '$server/cards/templates-service';

/**
 * Parse the admin form's `fields` textarea into TemplateField[]. One field per
 * line, pipe-delimited: `name | label | type | required`. Only `name` is
 * mandatory; label defaults to name, type to `text`, required to false unless
 * the 4th column is `required`/`true`/`yes`/`1`.
 *
 * Lives in a sibling module (not the route) so it stays unit-testable — a bare
 * export from `+page.server.ts` fails the SvelteKit build.
 */
export function parseFieldsForm(raw: string): TemplateField[] {
  if (typeof raw !== 'string' || raw.trim() === '') return [];
  const out: TemplateField[] = [];
  for (const line of raw.split('\n')) {
    const trimmed = line.trim();
    if (trimmed === '') continue;
    const parts = trimmed.split('|').map((p) => p.trim());
    const name = parts[0];
    if (!name) continue;
    const label = parts[1] || name;
    const type = parts[2] || 'text';
    const requiredToken = (parts[3] || '').toLowerCase();
    const required = requiredToken === 'required' || requiredToken === 'true' || requiredToken === 'yes' || requiredToken === '1';
    out.push({ name, label, type, required });
  }
  return out;
}

/** Render fields back into the textarea form (for the edit view). */
export function serializeFieldsForm(fields: TemplateField[]): string {
  return fields.map((f) => `${f.name} | ${f.label} | ${f.type} | ${f.required ? 'required' : ''}`).join('\n');
}
