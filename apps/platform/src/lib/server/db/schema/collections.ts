import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { sql } from 'drizzle-orm';
import { users } from './users';

/**
 * collections — a write-only inbox (the sealed-collection backbone, Phase A).
 *
 * Many submitters write one OPAQUE `blob` each; only the collector (read token
 * or owner) can read them back. The blob is agnostic to plaintext-JSON
 * (pragmatic) vs ciphertext (sealed). Mirrors the Drops lifecycle: a hashed
 * access token, ip-hash rate-limit inputs, `state`-driven moderation kill
 * switch, and TTL via `expires_at`.
 */
export const collections = sqliteTable(
  'collections',
  {
    id: text('id').primaryKey(),
    ownerUserId: text('owner_user_id').references(() => users.id, { onDelete: 'set null' }),
    kind: text('kind').notNull(),
    readTokenHash: text('read_token_hash').notNull(),
    opensAt: text('opens_at'),
    closesAt: text('closes_at'),
    expiresAt: text('expires_at').notNull(),
    maxPerSubmitter: integer('max_per_submitter').default(1),
    maxTotal: integer('max_total'),
    state: text('state').default('open'),
    prompt: text('prompt'),
    fields: text('fields'),
    replyCta: text('reply_cta'),
    createdAt: text('created_at').default(sql`(datetime('now'))`),
  },
  (t) => [
    index('collections_owner_created_idx').on(t.ownerUserId, t.createdAt),
    index('collections_state_expires_idx').on(t.state, t.expiresAt),
  ],
);

export type Collection = typeof collections.$inferSelect;
export type NewCollection = typeof collections.$inferInsert;

export const collectionSubmissions = sqliteTable(
  'collection_submissions',
  {
    id: text('id').primaryKey(),
    collectionId: text('collection_id').notNull(),
    blob: text('blob').notNull(),
    submitterHash: text('submitter_hash'),
    createdAt: text('created_at').default(sql`(datetime('now'))`),
  },
  (t) => [
    index('collection_submissions_collection_idx').on(t.collectionId),
    index('collection_submissions_created_idx').on(t.createdAt),
  ],
);

export type CollectionSubmission = typeof collectionSubmissions.$inferSelect;
export type NewCollectionSubmission = typeof collectionSubmissions.$inferInsert;
