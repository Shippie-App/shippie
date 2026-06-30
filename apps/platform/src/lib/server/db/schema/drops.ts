import { index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import { sql } from 'drizzle-orm';
import { users } from './users';

export const drops = sqliteTable(
  'drops',
  {
    id: text('id').primaryKey(),
    artifactKind: text('artifact_kind').default('drop').notNull(),
    privacy: text('privacy').default('shareable').notNull(),
    ownerUserId: text('owner_user_id').references(() => users.id, { onDelete: 'set null' }),
    source: text('source').default('api').notNull(),
    state: text('state').default('live').notNull(),
    title: text('title'),
    entryPath: text('entry_path').default('index.html').notNull(),
    dropMode: text('drop_mode').default('preview').notNull(),
    entryKind: text('entry_kind').default('file').notNull(),
    activeVersionId: text('active_version_id'),
    totalBytes: integer('total_bytes').default(0).notNull(),
    fileCount: integer('file_count').default(0).notNull(),
    mimeSummary: text('mime_summary', { mode: 'json' })
      .$type<Record<string, number>>()
      .default(sql`('{}')`)
      .notNull(),
    scanStatus: text('scan_status').default('pending').notNull(),
    scanSummary: text('scan_summary', { mode: 'json' })
      .$type<Record<string, unknown>>()
      .default(sql`('{}')`)
      .notNull(),
    deleteTokenHash: text('delete_token_hash'),
    ipHash: text('ip_hash'),
    expiresAt: text('expires_at').notNull(),
    deletedAt: text('deleted_at'),
    suspendedAt: text('suspended_at'),
    suspensionReason: text('suspension_reason'),
    collectionId: text('collection_id'),
    collectorPublicKeyB64: text('collector_public_key_b64'),
    sealVersion: integer('seal_version').default(1).notNull(),
    formatGroup: text('format_group'),
    mime: text('mime'),
    createdAt: text('created_at').default(sql`(datetime('now'))`).notNull(),
    updatedAt: text('updated_at').default(sql`(datetime('now'))`).notNull(),
  },
  (t) => [
    index('drops_owner_created_idx').on(t.ownerUserId, t.createdAt),
    index('drops_ip_created_idx').on(t.ipHash, t.createdAt),
    index('drops_state_expires_idx').on(t.state, t.expiresAt),
    index('drops_collection_idx').on(t.collectionId),
  ],
);

export type Drop = typeof drops.$inferSelect;
export type NewDrop = typeof drops.$inferInsert;

export const dropVersions = sqliteTable(
  'drop_versions',
  {
    id: text('id').primaryKey(),
    dropId: text('drop_id')
      .notNull()
      .references(() => drops.id, { onDelete: 'cascade' }),
    versionNumber: integer('version_number').notNull(),
    contentHash: text('content_hash').notNull(),
    storagePrefix: text('storage_prefix').notNull(),
    entryPath: text('entry_path').default('index.html').notNull(),
    dropMode: text('drop_mode').default('preview').notNull(),
    entryKind: text('entry_kind').default('file').notNull(),
    totalBytes: integer('total_bytes').default(0).notNull(),
    fileCount: integer('file_count').default(0).notNull(),
    createdAt: text('created_at').default(sql`(datetime('now'))`).notNull(),
  },
  (t) => [
    uniqueIndex('drop_versions_drop_version_idx').on(t.dropId, t.versionNumber),
    index('drop_versions_drop_idx').on(t.dropId, t.versionNumber),
  ],
);

export type DropVersion = typeof dropVersions.$inferSelect;
export type NewDropVersion = typeof dropVersions.$inferInsert;

export const dropReports = sqliteTable(
  'drop_reports',
  {
    id: text('id').primaryKey(),
    dropId: text('drop_id').notNull(),
    reason: text('reason').notNull(),
    detail: text('detail'),
    reporterIpHash: text('reporter_ip_hash'),
    status: text('status').default('open').notNull(),
    createdAt: text('created_at').default(sql`(datetime('now'))`).notNull(),
  },
  (t) => [
    index('drop_reports_status_idx').on(t.status, t.createdAt),
    index('drop_reports_drop_idx').on(t.dropId),
  ],
);

export type DropReport = typeof dropReports.$inferSelect;
export type NewDropReport = typeof dropReports.$inferInsert;
