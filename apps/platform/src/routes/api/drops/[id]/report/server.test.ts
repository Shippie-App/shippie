import { describe, expect, it } from 'vitest';
import { POST } from './+server';

interface ReportRow {
  id: string;
  drop_id: string;
  reason: string;
  detail: string | null;
  reporter_ip_hash: string | null;
  status: string;
  created_at: string;
}

function fakeDb(seed: { dropIds?: string[]; reports?: ReportRow[] } = {}) {
  const drops = new Set(seed.dropIds ?? []);
  const reports: ReportRow[] = seed.reports ? [...seed.reports] : [];
  // Models the durable auth_rate_limits upsert used by checkDurableRateLimit.
  const rateRows = new Map<string, { count: number; reset_at: string }>();

  const db = {
    reports,
    prepare(sql: string) {
      const statement = {
        _args: [] as unknown[],
        bind(...args: unknown[]) {
          statement._args = args;
          return statement;
        },
        async first<T>(): Promise<T | null> {
          if (sql.includes('auth_rate_limits')) {
            const [key, resetIso, nowIso] = statement._args as [string, string, string];
            const existing = rateRows.get(key);
            const next =
              !existing || existing.reset_at <= nowIso
                ? { count: 1, reset_at: resetIso }
                : { count: existing.count + 1, reset_at: existing.reset_at };
            rateRows.set(key, next);
            return next as T;
          }
          if (sql.includes('FROM drops')) {
            const id = statement._args[0] as string;
            return (drops.has(id) ? { id } : null) as T | null;
          }
          return null;
        },
        async run() {
          if (sql.includes('INSERT INTO drop_reports')) {
            const [id, drop_id, reason, detail, reporter_ip_hash] = statement._args as [
              string,
              string,
              string,
              string | null,
              string | null,
            ];
            reports.push({
              id,
              drop_id,
              reason,
              detail,
              reporter_ip_hash,
              status: 'open',
              created_at: new Date().toISOString(),
            });
          }
          return { success: true };
        },
      };
      return statement;
    },
  };
  return db;
}

function eventFor(
  id: string,
  body: unknown,
  db: ReturnType<typeof fakeDb>,
  { json: asJson = true }: { json?: boolean } = {},
) {
  const headers = new Headers();
  let payload: BodyInit | undefined;
  if (asJson) {
    headers.set('content-type', 'application/json');
    payload = JSON.stringify(body);
  } else {
    const form = new URLSearchParams();
    for (const [k, v] of Object.entries(body as Record<string, string>)) form.set(k, v);
    payload = form;
  }
  return {
    params: { id },
    request: new Request(`https://shippie.app/api/drops/${id}/report`, {
      method: 'POST',
      headers,
      body: payload,
    }),
    platform: { env: { DB: db } },
  } as unknown as Parameters<typeof POST>[0];
}

describe('POST /api/drops/[id]/report', () => {
  const validId = 'drp-abc123def456';

  it('records a valid report and returns 201', async () => {
    const db = fakeDb({ dropIds: [validId] });
    const res = await POST(eventFor(validId, { reason: 'phishing', detail: 'looks fake' }, db));
    expect(res.status).toBe(201);
    await expect(res.json()).resolves.toEqual({ success: true });
    expect(db.reports).toHaveLength(1);
    expect(db.reports[0]).toMatchObject({
      drop_id: validId,
      reason: 'phishing',
      detail: 'looks fake',
      status: 'open',
    });
    expect(db.reports[0].reporter_ip_hash).toBeTruthy();
  });

  it('rejects a missing/invalid reason with 400', async () => {
    const db = fakeDb({ dropIds: [validId] });
    expect((await POST(eventFor(validId, { detail: 'x' }, db))).status).toBe(400);
    expect((await POST(eventFor(validId, { reason: 'nonsense' }, db))).status).toBe(400);
    expect(db.reports).toHaveLength(0);
  });

  it('returns 404 for an invalid drop id', async () => {
    const db = fakeDb({ dropIds: [validId] });
    const res = await POST(eventFor('not-a-drop', { reason: 'spam' }, db));
    expect(res.status).toBe(404);
  });

  it('accepts a well-formed-but-absent id with 201 and persists nothing (no existence oracle)', async () => {
    const db = fakeDb({ dropIds: [] });
    const res = await POST(eventFor(validId, { reason: 'spam' }, db));
    // Must look identical to reporting a real drop — does not leak existence.
    expect(res.status).toBe(201);
    expect(db.reports).toHaveLength(0);
  });

  it('rate-limits beyond 5 reports per ip per hour with 429', async () => {
    const now = new Date().toISOString();
    const db = fakeDb({ dropIds: [validId] });
    // Prime 5 existing reports for the same ip hash by submitting them.
    for (let i = 0; i < 5; i += 1) {
      const res = await POST(eventFor(validId, { reason: 'spam' }, db));
      expect(res.status).toBe(201);
    }
    const sixth = await POST(eventFor(validId, { reason: 'spam' }, db));
    expect(sixth.status).toBe(429);
    expect(now).toBeTruthy();
  });

  it('accepts form-encoded bodies', async () => {
    const db = fakeDb({ dropIds: [validId] });
    const res = await POST(eventFor(validId, { reason: 'malware' }, db, { json: false }));
    expect(res.status).toBe(201);
    expect(db.reports[0].reason).toBe('malware');
  });
});
