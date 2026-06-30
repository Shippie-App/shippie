import { index, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { sql } from 'drizzle-orm';

/**
 * Anonymous per-app visitor aggregate. One row per
 * (app, day, device_class, browser_class, visitor_hash). The hash is a
 * daily-salted, per-app digest of coarse request inputs that are never stored
 * raw — privacy-first by construction. See drizzle/0098_app_visits.sql.
 */
export const appVisitsDaily = sqliteTable(
  'app_visits_daily',
  {
    appId: text('app_id').notNull(),
    day: text('day').notNull(), // 'YYYY-MM-DD' UTC
    deviceClass: text('device_class').notNull(), // mobile | tablet | desktop
    browserClass: text('browser_class').notNull(), // chromium | safari | firefox | other
    visitorHash: text('visitor_hash').notNull(),
    createdAt: text('created_at').default(sql`(datetime('now'))`).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.appId, t.day, t.deviceClass, t.browserClass, t.visitorHash] }),
    index('app_visits_daily_app_day_idx').on(t.appId, t.day),
    index('app_visits_daily_created_idx').on(t.createdAt),
  ],
);

export type AppVisitDaily = typeof appVisitsDaily.$inferSelect;
