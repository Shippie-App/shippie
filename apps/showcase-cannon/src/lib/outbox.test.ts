import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushOutbox, pendingWrites, queueWrite } from './outbox';

afterEach(() => {
  localStorage.clear();
  vi.unstubAllGlobals();
});

describe('outbox', () => {
  it('queues failed writes and collapses gauge/prediction to latest per match', () => {
    queueWrite({ kind: 'gauge', matchId: 'm1', body: { rating: 5 }, ts: 1 });
    queueWrite({ kind: 'gauge', matchId: 'm1', body: { rating: 9 }, ts: 2 });
    queueWrite({ kind: 'prediction', matchId: 'm1', body: { pick: 'W' }, ts: 3 });
    queueWrite({ kind: 'take', body: { text: 'a' }, ts: 4 });
    expect(pendingWrites()).toBe(3); // gauge collapsed
  });

  it('flush sends everything when online and empties the queue', async () => {
    queueWrite({ kind: 'take', body: { text: 'a' }, ts: 1 });
    queueWrite({ kind: 'report', body: { takeId: 't1' }, ts: 2 });
    const calls: string[] = [];
    vi.stubGlobal('fetch', (url: string) => {
      calls.push(String(url));
      return Promise.resolve(new Response('{}', { status: 200 }));
    });
    const res = await flushOutbox('');
    expect(res.sent).toBe(2);
    expect(pendingWrites()).toBe(0);
    expect(calls.some((u) => u.includes('/api/cannon/takes'))).toBe(true);
    expect(calls.some((u) => u.includes('/api/cannon/reports'))).toBe(true);
  });

  it('keeps items on network failure and cooldown, drops on permanent 400', async () => {
    queueWrite({ kind: 'take', body: { text: 'keeps-offline' }, ts: 1 });
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('offline')));
    await flushOutbox('');
    expect(pendingWrites()).toBe(1);

    vi.stubGlobal('fetch', () => Promise.resolve(new Response('{}', { status: 429 })));
    await flushOutbox('');
    expect(pendingWrites()).toBe(1); // cooldown retained

    vi.stubGlobal('fetch', () => Promise.resolve(new Response('{}', { status: 400 })));
    await flushOutbox('');
    expect(pendingWrites()).toBe(0); // permanently invalid dropped
  });

  it('keeps a take queued on a transient 5xx (deploy blip), then sends on recovery', async () => {
    queueWrite({ kind: 'take', body: { text: 'survives a deploy' }, ts: 1 });

    // A 502/503 during a rolling deploy must not lose the take.
    vi.stubGlobal('fetch', () => Promise.resolve(new Response('bad gateway', { status: 502 })));
    let res = await flushOutbox('');
    expect(res.sent).toBe(0);
    expect(pendingWrites()).toBe(1); // 5xx retained for retry

    vi.stubGlobal('fetch', () => Promise.resolve(new Response('upstream gone', { status: 503 })));
    await flushOutbox('');
    expect(pendingWrites()).toBe(1); // still retained

    // Server recovers — the queued take finally lands.
    vi.stubGlobal('fetch', () => Promise.resolve(new Response('{}', { status: 200 })));
    res = await flushOutbox('');
    expect(res.sent).toBe(1);
    expect(pendingWrites()).toBe(0);
  });
});
