import { describe, expect, it } from 'bun:test';
import { createAutoBackup } from './scheduler';
import type { Vault } from './vault';
import type { SnapshotStore } from '@shippie/local-runtime-contract';

function fakeTimer() {
  let captured: (() => unknown) | null = null;
  return {
    setTimeoutImpl: (fn: () => unknown) => {
      captured = fn;
      return 1;
    },
    clearTimeoutImpl: () => {
      captured = null;
    },
    hasPending: () => captured !== null,
    fire: async () => {
      const f = captured;
      captured = null;
      await f?.();
    },
  };
}

function fakeVault() {
  let count = 0;
  let fail = false;
  const vault = {
    backup: async () => {
      count++;
      if (fail) throw new Error('boom');
    },
  } as unknown as Vault;
  return { vault, get count() { return count; }, setFail: (f: boolean) => { fail = f; } };
}

const store = { snapshot: async () => new Uint8Array(), restore: async () => {} } satisfies SnapshotStore;

describe('auto-backup scheduler', () => {
  it('coalesces a burst into one backup', async () => {
    const timer = fakeTimer();
    const fv = fakeVault();
    const auto = createAutoBackup(fv.vault, 'wayfarer', store, { ...timer });
    auto.notifyChange();
    auto.notifyChange();
    auto.notifyChange();
    expect(fv.count).toBe(0); // nothing yet — debounced
    expect(timer.hasPending()).toBe(true);
    await timer.fire();
    expect(fv.count).toBe(1); // exactly one
  });

  it('flush backs up immediately', async () => {
    const timer = fakeTimer();
    const fv = fakeVault();
    const auto = createAutoBackup(fv.vault, 'w', store, { ...timer });
    await auto.flush();
    expect(fv.count).toBe(1);
  });

  it('surfaces errors via onError', async () => {
    const timer = fakeTimer();
    const fv = fakeVault();
    fv.setFail(true);
    const errors: unknown[] = [];
    const auto = createAutoBackup(fv.vault, 'w', store, { ...timer, onError: (e) => errors.push(e) });
    await auto.flush();
    expect(errors).toHaveLength(1);
  });

  it('fires onBackupStart + onBackupSettled(true) on success', async () => {
    const timer = fakeTimer();
    const fv = fakeVault();
    const events: string[] = [];
    const auto = createAutoBackup(fv.vault, 'w', store, {
      ...timer,
      onBackupStart: () => events.push('start'),
      onBackupSettled: (ok) => events.push(ok ? 'ok' : 'fail'),
    });
    await auto.flush();
    expect(events).toEqual(['start', 'ok']);
  });

  it('onBackupSettled(false) on failure', async () => {
    const timer = fakeTimer();
    const fv = fakeVault();
    fv.setFail(true);
    const events: string[] = [];
    const auto = createAutoBackup(fv.vault, 'w', store, {
      ...timer,
      onBackupSettled: (ok) => events.push(ok ? 'ok' : 'fail'),
    });
    await auto.flush();
    expect(events).toEqual(['fail']);
  });

  it('stop cancels a pending backup', async () => {
    const timer = fakeTimer();
    const fv = fakeVault();
    const auto = createAutoBackup(fv.vault, 'w', store, { ...timer });
    auto.notifyChange();
    auto.stop();
    expect(timer.hasPending()).toBe(false);
    await timer.fire();
    expect(fv.count).toBe(0);
  });
});
