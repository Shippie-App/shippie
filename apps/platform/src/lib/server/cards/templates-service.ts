import type { D1Database } from '@cloudflare/workers-types';
import { runLocalToolPolicyScan, runSecurityScan } from '@shippie/analyse';

/**
 * Artefact templates service (Drops platform W1 — templates-as-data).
 *
 * Raw D1, mirroring `drops/service.ts` + `collections/service.ts`: prepared
 * statements, ISO timestamps, no ORM. A template is reusable artefact HTML with
 * named fillable tokens declared in `fields` (`{name, label, type, required}`).
 *
 * SECURITY: a template ends up rendered into a shipped Drop, so before any
 * create/update we run BOTH the local-tool-policy scan and the security scan on
 * the template `html` (a malicious template must not ship a stored-XSS /
 * credential-exfiltration / phishing page). We reject if the policy fails OR the
 * security scan reports any `block`-severity finding.
 */

const textEncoder = new TextEncoder();

export type TemplateState = 'draft' | 'published' | 'retired';

export interface TemplateField {
  name: string;
  label: string;
  type: string;
  required: boolean;
}

export interface TemplateRecord {
  id: string;
  slug: string;
  name: string;
  category: string | null;
  kind: string;
  html: string;
  fields: TemplateField[];
  version: number;
  state: string;
  createdAt: string | null;
  updatedAt: string | null;
}

interface TemplateRow {
  id: string;
  slug: string;
  name: string;
  category: string | null;
  kind: string;
  html: string;
  fields_json: string;
  version: number;
  state: string;
  created_at: string | null;
  updated_at: string | null;
}

export type TemplateResult<T> =
  | { ok: true; template: T }
  | { ok: false; status: number; error: string; reason?: string };

// ---------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------

export interface ListTemplatesInput {
  db: D1Database;
  category?: string | null;
  state?: string | null;
}

/** List templates, optionally filtered by category and/or state. */
export async function listTemplates(input: ListTemplatesInput): Promise<TemplateRecord[]> {
  const where: string[] = [];
  const binds: unknown[] = [];
  if (input.category != null && input.category !== '') {
    where.push('category = ?');
    binds.push(input.category);
  }
  if (input.state != null && input.state !== '') {
    where.push('state = ?');
    binds.push(input.state);
  }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';

  const result = await input.db
    .prepare(
      `SELECT id, slug, name, category, kind, html, fields_json, version, state, created_at, updated_at
       FROM artefact_templates
       ${clause}
       ORDER BY category ASC, name ASC`,
    )
    .bind(...binds)
    .all<TemplateRow>();

  return (result.results ?? []).map(rowToRecord);
}

export interface GetTemplateInput {
  db: D1Database;
  slug: string;
}

/** Fetch a single template by slug, or null if it does not exist. */
export async function getTemplate(input: GetTemplateInput): Promise<TemplateRecord | null> {
  const slug = normalizeSlug(input.slug);
  if (!slug) return null;
  const row = await input.db
    .prepare(
      `SELECT id, slug, name, category, kind, html, fields_json, version, state, created_at, updated_at
       FROM artefact_templates WHERE slug = ? LIMIT 1`,
    )
    .bind(slug)
    .first<TemplateRow>();
  return row ? rowToRecord(row) : null;
}

// ---------------------------------------------------------------------------
// Writes (security-scanned)
// ---------------------------------------------------------------------------

export interface CreateTemplateInput {
  db: D1Database;
  slug: string;
  name: string;
  category?: string | null;
  kind?: string | null;
  html: string;
  fields?: TemplateField[] | null;
}

/**
 * Create a draft template. Rejects 409 on a duplicate slug, 422 if the HTML
 * fails a safety scan. New templates start in `draft` at version 1.
 */
export async function createTemplate(input: CreateTemplateInput): Promise<TemplateResult<TemplateRecord>> {
  const slug = normalizeSlug(input.slug);
  if (!slug) return { ok: false, status: 400, error: 'invalid_slug', reason: 'A url-safe slug is required.' };
  const name = input.name?.trim();
  if (!name) return { ok: false, status: 400, error: 'invalid_name', reason: 'A template name is required.' };
  if (typeof input.html !== 'string' || input.html.trim() === '') {
    return { ok: false, status: 400, error: 'invalid_html', reason: 'Template HTML is required.' };
  }

  const scan = scanTemplateHtml(input.html);
  if (!scan.ok) return scan;

  const existing = await input.db
    .prepare(`SELECT id FROM artefact_templates WHERE slug = ? LIMIT 1`)
    .bind(slug)
    .first<{ id: string }>();
  if (existing) return { ok: false, status: 409, error: 'slug_taken', reason: 'A template with that slug exists.' };

  const id = mintTemplateId();
  const kind = (input.kind?.trim() || 'card');
  const category = input.category?.trim() || null;
  const fieldsJson = serializeFields(input.fields);
  const now = new Date().toISOString();

  await input.db
    .prepare(
      `INSERT INTO artefact_templates
        (id, slug, name, category, kind, html, fields_json, version, state, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1, 'draft', ?, ?)`,
    )
    .bind(id, slug, name, category, kind, input.html, fieldsJson, now, now)
    .run();

  const created = await getTemplate({ db: input.db, slug });
  if (!created) return { ok: false, status: 500, error: 'create_failed' };
  return { ok: true, template: created };
}

export interface UpdateTemplateInput {
  db: D1Database;
  slug: string;
  name?: string | null;
  category?: string | null;
  kind?: string | null;
  html?: string | null;
  fields?: TemplateField[] | null;
  state?: TemplateState | null;
}

/**
 * Update a template's editable fields. Bumps `version` and `updated_at`. If the
 * HTML changes it is re-scanned (a published template can't be edited into a
 * malicious page). Returns 404 if the slug does not exist.
 */
export async function updateTemplate(input: UpdateTemplateInput): Promise<TemplateResult<TemplateRecord>> {
  const slug = normalizeSlug(input.slug);
  if (!slug) return { ok: false, status: 400, error: 'invalid_slug' };

  const current = await getTemplate({ db: input.db, slug });
  if (!current) return { ok: false, status: 404, error: 'template_not_found' };

  const nextHtml = input.html != null ? input.html : current.html;
  if (typeof nextHtml !== 'string' || nextHtml.trim() === '') {
    return { ok: false, status: 400, error: 'invalid_html', reason: 'Template HTML is required.' };
  }
  // Re-scan whenever HTML is supplied (even if unchanged, it's cheap insurance).
  if (input.html != null) {
    const scan = scanTemplateHtml(nextHtml);
    if (!scan.ok) return scan;
  }

  const nextName = input.name != null ? input.name.trim() : current.name;
  if (!nextName) return { ok: false, status: 400, error: 'invalid_name' };
  const nextCategory = input.category !== undefined ? (input.category?.trim() || null) : current.category;
  const nextKind = input.kind != null ? (input.kind.trim() || current.kind) : current.kind;
  const nextFields = input.fields != null ? serializeFields(input.fields) : serializeFields(current.fields);
  const nextState = input.state != null ? input.state : current.state;
  const now = new Date().toISOString();

  await input.db
    .prepare(
      `UPDATE artefact_templates
       SET name = ?, category = ?, kind = ?, html = ?, fields_json = ?, state = ?,
           version = version + 1, updated_at = ?
       WHERE slug = ?`,
    )
    .bind(nextName, nextCategory, nextKind, nextHtml, nextFields, nextState, now, slug)
    .run();

  const updated = await getTemplate({ db: input.db, slug });
  if (!updated) return { ok: false, status: 500, error: 'update_failed' };
  return { ok: true, template: updated };
}

export interface RetireTemplateInput {
  db: D1Database;
  slug: string;
}

/** Retire a template (state='retired'). Soft kill switch; the row is kept. */
export async function retireTemplate(input: RetireTemplateInput): Promise<TemplateResult<TemplateRecord>> {
  const slug = normalizeSlug(input.slug);
  if (!slug) return { ok: false, status: 400, error: 'invalid_slug' };
  const current = await getTemplate({ db: input.db, slug });
  if (!current) return { ok: false, status: 404, error: 'template_not_found' };

  const now = new Date().toISOString();
  await input.db
    .prepare(
      `UPDATE artefact_templates SET state = 'retired', version = version + 1, updated_at = ? WHERE slug = ?`,
    )
    .bind(now, slug)
    .run();

  const retired = await getTemplate({ db: input.db, slug });
  if (!retired) return { ok: false, status: 500, error: 'retire_failed' };
  return { ok: true, template: retired };
}

export interface DeleteTemplateInput {
  db: D1Database;
  slug: string;
}

/** Hard-delete a template. Returns 404 if the slug does not exist. */
export async function deleteTemplate(
  input: DeleteTemplateInput,
): Promise<{ ok: true; status: 200 } | { ok: false; status: number; error: string }> {
  const slug = normalizeSlug(input.slug);
  if (!slug) return { ok: false, status: 400, error: 'invalid_slug' };
  const current = await getTemplate({ db: input.db, slug });
  if (!current) return { ok: false, status: 404, error: 'template_not_found' };

  await input.db.prepare(`DELETE FROM artefact_templates WHERE slug = ?`).bind(slug).run();
  return { ok: true, status: 200 };
}

// ---------------------------------------------------------------------------
// Security scan
// ---------------------------------------------------------------------------

/**
 * Run the template HTML through BOTH analyse scanners. The scanners take a
 * file map; we present the template as a single `index.html` (the path the
 * create-artefact track ships it under). Reject if the local app policy fails
 * OR the security scan reports any block-severity finding (hardcoded secrets,
 * credential-harvest forms, scripted exfiltration, etc.).
 */
function scanTemplateHtml(html: string): TemplateResult<TemplateRecord> | { ok: true } {
  const fileMap = new Map<string, Uint8Array>([['index.html', textEncoder.encode(html)]]);
  const policy = runLocalToolPolicyScan(fileMap);
  const security = runSecurityScan(fileMap, null);
  if (!policy.passed || security.blocks > 0) {
    const blocking = security.findings.find((f) => f.severity === 'block');
    const reason =
      blocking?.reason ??
      blocking?.title ??
      (policy.passed
        ? 'Template HTML was blocked by Shippie safety checks.'
        : 'Template HTML failed the local app policy check.');
    return { ok: false, status: 422, error: 'template_unsafe', reason };
  }
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function rowToRecord(row: TemplateRow): TemplateRecord {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    category: row.category,
    kind: row.kind,
    html: row.html,
    fields: parseFields(row.fields_json),
    version: Number(row.version ?? 1),
    state: row.state,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function parseFields(json: string | null | undefined): TemplateField[] {
  if (!json) return [];
  try {
    const parsed = JSON.parse(json);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((f): f is Record<string, unknown> => !!f && typeof f === 'object')
      .map((f) => ({
        name: String(f.name ?? ''),
        label: String(f.label ?? f.name ?? ''),
        type: String(f.type ?? 'text'),
        required: Boolean(f.required),
      }))
      .filter((f) => f.name !== '');
  } catch {
    return [];
  }
}

function serializeFields(fields: TemplateField[] | null | undefined): string {
  if (!Array.isArray(fields)) return '[]';
  const clean = fields
    .filter((f) => f && typeof f.name === 'string' && f.name.trim() !== '')
    .map((f) => ({
      name: f.name.trim(),
      label: typeof f.label === 'string' && f.label.trim() ? f.label.trim() : f.name.trim(),
      type: typeof f.type === 'string' && f.type.trim() ? f.type.trim() : 'text',
      required: Boolean(f.required),
    }));
  return JSON.stringify(clean);
}

export function normalizeSlug(input: string | null | undefined): string | null {
  if (typeof input !== 'string') return null;
  const slug = input.trim().toLowerCase();
  return /^[a-z0-9][a-z0-9-]{0,63}$/.test(slug) ? slug : null;
}

function mintTemplateId(): string {
  return `tpl-${randomHex(8)}`;
}

function randomHex(bytes: number): string {
  const buf = new Uint8Array(bytes);
  crypto.getRandomValues(buf);
  return Array.from(buf, (b) => b.toString(16).padStart(2, '0')).join('');
}
