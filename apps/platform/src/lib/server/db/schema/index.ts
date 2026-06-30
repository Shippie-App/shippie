/**
 * Schema barrel.
 *
 * Re-export order is dependency-ordered (parents before children) so that
 * table references resolve cleanly when the schema is walked.
 */
export * from './users';
export * from './auth';
export * from './organizations';
export * from './audit-log';
export * from './apps';
export * from './app-slug-aliases';
export * from './deploys';
export * from './app-packages';
export * from './deploy-scan-outcomes';
export * from './agent-audit';
export * from './venues';
export * from './reserved-slugs';
export * from './oauth';
export * from './app-sessions';
export * from './app-data';
export * from './store-credentials';
export * from './ios-verification';
export * from './compliance';
export * from './native-bundles';
export * from './push-subscriptions';
export * from './app-external-domains';
export * from './functions';
export * from './feedback';
export * from './analytics';
export * from './custom-domains';
export * from './cli-auth';
export * from './github-installations';
export * from './app-events';
export * from './app-visits';
export * from './cron-runs';
export * from './wrapper-push-subscriptions';
export * from './app-ratings';
export * from './user-touch-graph';
export * from './app-access';
export * from './app-invites';
export * from './spaces';
export * from './proof-events';
export * from './app-feeds';
export * from './app-reports';
export * from './app-slug-redirects';
export * from './user-dock';
export * from './csp-reports';
// Drops / Collections / Artefact templates. These reference `users` (FK
// owner_user_id) so they sit after it. Exporting them makes their Drizzle
// table metadata visible to the relational client + drizzle-kit; the applied
// DDL lives in drizzle/0070, 0087, 0088, 0092 and 0094_drops_canonical.sql.
export * from './drops';
export * from './collections';
export * from './artefact-templates';

// Vault: anonymous zero-knowledge backup. DDL in drizzle/0106_vault.sql.
export * from './vault';
