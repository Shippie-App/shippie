import { describe, expect, it } from 'vitest';
import {
  assertsFact,
  autoVerifyContributions,
  autoVerifyOne,
  type PendingContribution,
} from './auto-verify';
import type { NewsGateway } from '$lib/server/cannon/news/types';

/** A gateway whose verify verdict is driven by a predicate over the body. */
function gatewayThatTrusts(pred: (body: string) => boolean): NewsGateway {
  return {
    summarise: async (c) => ({ title: c.title, body: c.text }),
    verify: async (summary) => ({
      confidence: pred(summary.body) ? 0.95 : 0.2,
      corroboratingSources: ['contribution'],
      faithful: pred(summary.body),
    }),
  };
}

const TRUST_ALL = gatewayThatTrusts(() => true);
const TRUST_NONE = gatewayThatTrusts(() => false);

function pending(over: Partial<PendingContribution> = {}): PendingContribution {
  return {
    id: 'c1',
    kind: 'glossary',
    subject_id: 'tifo',
    body: 'A tifo is a large coordinated display by supporters.',
    created_at: '2026-06-10T09:00:00Z',
    ...over,
  };
}

describe('assertsFact', () => {
  it('flags numbers and transfer verbs', () => {
    expect(assertsFact('signed for £60m on a 5-year deal')).toBe(true);
    expect(assertsFact('Arsenal confirm the signing')).toBe(true);
  });
  it('passes purely subjective colour', () => {
    expect(assertsFact('Brilliant atmosphere, the team was unplayable today')).toBe(false);
  });
});

describe('autoVerifyOne', () => {
  it('promotes a clean glossary item that passes the gateway', async () => {
    expect(await autoVerifyOne(pending(), TRUST_ALL)).toBe('verified');
  });

  it('leaves a dubious glossary item pending (never rejected)', async () => {
    expect(await autoVerifyOne(pending(), TRUST_NONE)).toBe('pending');
  });

  it('leaves an abusive contribution pending (human-only)', async () => {
    expect(await autoVerifyOne(pending({ body: 'kill yourself you clown' }), TRUST_ALL)).toBe('pending');
  });

  it('publishes a subjective match-report on structure alone (no gateway claim)', async () => {
    const out = await autoVerifyOne(
      pending({ kind: 'match-report', body: 'Electric atmosphere, the away end was bouncing.' }),
      TRUST_NONE, // gateway would reject, but no claim-of-fact → published on structure
    );
    expect(out).toBe('verified');
  });

  it('routes a claim-of-fact match-report through the gateway (held when not faithful)', async () => {
    const out = await autoVerifyOne(
      pending({ kind: 'match-report', body: 'Saka scored a hat-trick in 11 minutes for the record.' }),
      TRUST_NONE,
    );
    expect(out).toBe('pending');
  });

  it('leaves a too-short match-report pending', async () => {
    expect(await autoVerifyOne(pending({ kind: 'match-report', body: 'ok' }), TRUST_ALL)).toBe('pending');
  });

  it('fails closed when the gateway throws', async () => {
    const throwing: NewsGateway = {
      summarise: async (c) => ({ title: c.title, body: c.text }),
      verify: async () => { throw new Error('AI down'); },
    };
    expect(await autoVerifyOne(pending(), throwing)).toBe('pending');
  });
});

// ── The cron step: read pending, promote the clean ones ──────────────────────

/** A minimal D1 fake for the two statements autoVerifyContributions issues. */
function fakeDb(rows: PendingContribution[]) {
  const store = rows.map((r) => ({ ...r, status: 'pending' as string }));
  return {
    store,
    prepare(sql: string) {
      let args: unknown[] = [];
      const stmt = {
        bind(...a: unknown[]) { args = a; return stmt; },
        async all() {
          if (sql.includes("status = 'pending'") && sql.includes('SELECT')) {
            const limit = Number(args[0] ?? 50);
            return { results: store.filter((r) => r.status === 'pending').slice(0, limit) };
          }
          return { results: [] };
        },
        async first() { return null; },
        async run() {
          if (sql.includes("SET status = 'verified'")) {
            const row = store.find((r) => r.id === args[0] && r.status === 'pending');
            if (row) row.status = 'verified';
            return { meta: { changes: row ? 1 : 0 } };
          }
          return { meta: { changes: 0 } };
        },
      };
      return stmt;
    },
  };
}

describe('autoVerifyContributions', () => {
  it('promotes a clean glossary item and leaves a dubious one pending', async () => {
    const db = fakeDb([
      pending({ id: 'clean', kind: 'glossary', body: 'A derby is a match between local rivals.' }),
      pending({ id: 'dubious', kind: 'glossary', body: 'Arsenal definitely paid 999 million for him, trust me.' }),
    ]);
    // Trust only the body that does NOT contain the fabricated figure.
    const gw = gatewayThatTrusts((b) => !/999/.test(b));
    const res = await autoVerifyContributions(db as never, gw, { log: () => {} });
    expect(res.scanned).toBe(2);
    expect(res.promoted).toBe(1);
    expect(db.store.find((r) => r.id === 'clean')?.status).toBe('verified');
    expect(db.store.find((r) => r.id === 'dubious')?.status).toBe('pending'); // never rejected
  });

  it('no-ops in manual mode (no gateway)', async () => {
    const db = fakeDb([pending()]);
    const res = await autoVerifyContributions(db as never, null);
    expect(res).toEqual({ scanned: 0, promoted: 0 });
    expect(db.store[0].status).toBe('pending');
  });
});
