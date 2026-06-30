import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { sql } from 'drizzle-orm';

/**
 * artefact_templates — reusable, admin-curated artefact blueprints (Drops
 * platform W1, templates-as-data).
 *
 * A template is HTML with named fillable tokens declared in `fields_json`
 * (an array of `{name, label, type, required}`). The create-artefact track
 * renders a template + field values into a Drop, so the templates service runs
 * BOTH the local-tool-policy and security scans on `html` before any
 * create/update — a malicious template must not ship a stored-XSS /
 * exfiltration / phishing page.
 *
 * Lifecycle mirrors the rest of the platform: `state` is the publish/kill
 * switch, `version` bumps on every update, and (category, state) is indexed for
 * the admin grouped list.
 */
export const artefactTemplates = sqliteTable(
  'artefact_templates',
  {
    id: text('id').primaryKey(),
    slug: text('slug').notNull().unique(),
    name: text('name').notNull(),
    category: text('category'),
    kind: text('kind').notNull().default('card'),
    html: text('html').notNull(),
    fieldsJson: text('fields_json').notNull().default('[]'),
    version: integer('version').notNull().default(1),
    state: text('state').notNull().default('draft'),
    createdAt: text('created_at').default(sql`(datetime('now'))`),
    updatedAt: text('updated_at').default(sql`(datetime('now'))`),
  },
  (t) => [index('artefact_templates_category_state_idx').on(t.category, t.state)],
);

export type ArtefactTemplate = typeof artefactTemplates.$inferSelect;
export type NewArtefactTemplate = typeof artefactTemplates.$inferInsert;
