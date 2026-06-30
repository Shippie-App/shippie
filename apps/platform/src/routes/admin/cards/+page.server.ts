import { fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { requireAdmin } from '$server/admin/auth';
import {
  createTemplate,
  deleteTemplate,
  listTemplates,
  retireTemplate,
  updateTemplate,
  type TemplateRecord,
} from '$server/cards/templates-service';
import { createArtefact } from '$server/cards/create-artefact';
import { parseFieldsForm } from './fields';

export type AdminCardsData = {
  templates: TemplateRecord[];
  byCategory: Array<{ category: string; templates: TemplateRecord[] }>;
  byState: Record<string, number>;
  unavailable?: string;
};

export const load: PageServerLoad = async (event): Promise<AdminCardsData> => {
  await requireAdmin(event);
  const db = event.platform?.env.DB;
  if (!db) return { templates: [], byCategory: [], byState: {}, unavailable: 'database unavailable' };

  try {
    const templates = await listTemplates({ db });
    return {
      templates,
      byCategory: groupByCategory(templates),
      byState: countByState(templates),
    };
  } catch (err) {
    console.error('[admin.cards] load failed', err);
    return { templates: [], byCategory: [], byState: {}, unavailable: 'artefact_templates table unavailable' };
  }
};

export const actions: Actions = {
  create: async (event) => {
    await requireAdmin(event);
    const db = event.platform?.env.DB;
    if (!db) return fail(503, { error: 'database unavailable' });

    const form = await event.request.formData();
    const result = await createTemplate({
      db,
      slug: String(form.get('slug') ?? ''),
      name: String(form.get('name') ?? ''),
      category: String(form.get('category') ?? '').trim() || null,
      kind: String(form.get('kind') ?? '').trim() || null,
      html: String(form.get('html') ?? ''),
      fields: parseFieldsForm(String(form.get('fields') ?? '')),
    });
    if (!result.ok) return fail(result.status, { error: result.reason ?? result.error });
    return { ok: true };
  },

  update: async (event) => {
    await requireAdmin(event);
    const db = event.platform?.env.DB;
    if (!db) return fail(503, { error: 'database unavailable' });

    const form = await event.request.formData();
    const slug = String(form.get('slug') ?? '');
    if (!slug) return fail(400, { error: 'missing slug' });
    const stateRaw = String(form.get('state') ?? '').trim();
    const result = await updateTemplate({
      db,
      slug,
      name: form.has('name') ? String(form.get('name') ?? '') : null,
      category: form.has('category') ? String(form.get('category') ?? '').trim() || null : undefined,
      kind: form.has('kind') ? String(form.get('kind') ?? '') : null,
      html: form.has('html') ? String(form.get('html') ?? '') : null,
      fields: form.has('fields') ? parseFieldsForm(String(form.get('fields') ?? '')) : null,
      state: stateRaw === 'draft' || stateRaw === 'published' || stateRaw === 'retired' ? stateRaw : null,
    });
    if (!result.ok) return fail(result.status, { error: result.reason ?? result.error });
    return { ok: true };
  },

  retire: async (event) => {
    await requireAdmin(event);
    const db = event.platform?.env.DB;
    if (!db) return fail(503, { error: 'database unavailable' });

    const form = await event.request.formData();
    const slug = String(form.get('slug') ?? '');
    if (!slug) return fail(400, { error: 'missing slug' });
    const result = await retireTemplate({ db, slug });
    if (!result.ok) return fail(result.status, { error: result.error });
    return { ok: true };
  },

  delete: async (event) => {
    await requireAdmin(event);
    const db = event.platform?.env.DB;
    if (!db) return fail(503, { error: 'database unavailable' });

    const form = await event.request.formData();
    const slug = String(form.get('slug') ?? '');
    if (!slug) return fail(400, { error: 'missing slug' });
    const result = await deleteTemplate({ db, slug });
    if (!result.ok) return fail(result.status, { error: result.error });
    return { ok: true };
  },

  // Create a live card INSTANCE from a template + filled-in fields. Mints the
  // sealed collection (if the template collects), deploys the drop under the
  // admin's account, and returns the shareable invite + host dashboard links.
  'create-card': async (event) => {
    const admin = await requireAdmin(event);
    const env = event.platform?.env;
    if (!env?.DB || !env?.APPS) return fail(503, { error: 'platform unavailable' });

    const form = await event.request.formData();
    const templateSlug = String(form.get('slug') ?? '');
    if (!templateSlug) return fail(400, { error: 'missing template' });
    const fields: Record<string, string> = {};
    for (const [key, value] of form.entries()) {
      if (key.startsWith('field-')) fields[key.slice('field-'.length)] = String(value);
    }

    const result = await createArtefact({
      db: env.DB,
      r2: env.APPS,
      kv: env.CACHE,
      ownerUserId: admin.id,
      templateSlug,
      fields,
      publicOrigin: env.PUBLIC_ORIGIN ?? event.url.origin,
    });
    if (!result.ok) return fail(result.status, { error: result.reason ?? result.error });
    return {
      ok: true,
      card: {
        slug: templateSlug,
        inviteUrl: result.inviteUrl,
        hostDashboardUrl: result.hostDashboardUrl,
        dropId: result.dropId,
        collectionId: result.collectionId,
        keyFingerprint: result.keyFingerprint,
      },
    };
  },
};

function groupByCategory(templates: TemplateRecord[]): Array<{ category: string; templates: TemplateRecord[] }> {
  const groups = new Map<string, TemplateRecord[]>();
  for (const t of templates) {
    const key = t.category ?? 'Uncategorised';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(t);
  }
  return [...groups.entries()]
    .sort((a, b) => (a[0] < b[0] ? -1 : 1))
    .map(([category, list]) => ({ category, templates: list }));
}

function countByState(templates: TemplateRecord[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const t of templates) out[t.state] = (out[t.state] ?? 0) + 1;
  return out;
}
