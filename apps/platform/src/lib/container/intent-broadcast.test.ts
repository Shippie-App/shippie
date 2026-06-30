/**
 * Phase C2 — verify the `intent.provide` and `intent.consume` handlers
 * respect the CROSS_APP_ENABLED gate and, when enabled, still work
 * correctly (reversibility). Pure unit test on the handler factory —
 * no iframes required.
 */
import { afterEach, describe, expect, test, vi } from 'vitest';
import { createAppHandlers, type AppHandlerContext } from './bridge-handlers';
import { localPermissions, type ContainerApp } from './state';
import { __setCrossAppEnabled } from './cross-app-config';

// Restore the flag to the shipped default after every test so tests are
// isolated from one another — matching the requirement in the plan.
afterEach(() => __setCrossAppEnabled(false));

function makeApp(slug: string, intents: { provides?: string[]; consumes?: string[] }): ContainerApp {
  return {
    id: `app_${slug}`,
    slug,
    name: slug,
    shortName: slug,
    description: '',
    appKind: 'local',
    entry: 'app/index.html',
    labelKind: 'Local',
    icon: 'X',
    accent: '#000',
    version: '1',
    packageHash: `sha256:${'0'.repeat(64)}`,
    standaloneUrl: `/apps/${slug}`,
    permissions: localPermissions(slug, intents),
  };
}

function buildHandler(broadcastIntent: AppHandlerContext['broadcastIntent']) {
  const provider = makeApp('recipe-saver', { provides: ['cooked-meal'] });
  const ctx: AppHandlerContext = {
    appId: provider.id,
    app: provider,
    insertRow: () => ({ id: 'x', table: 't', payload: null, createdAt: '' }),
    queryRows: () => ({ rows: [] }),
    storageUsage: () => ({ rows: 0, bytes: 0 }),
    consumeIntent: async () => ({ provider: null, rows: [] }),
    consumersFor: () => [],
    dataOpenPanel: () => ({ opened: true as const }),
    fireTexture: () => ({ fired: true, name: 'confirm' }),
    runAi: async () => ({ task: 'classify', output: null, source: 'unavailable' }),
    broadcastIntent,
    listOverlappingApps: () => [],
    insightsForApp: () => [],
    startTransferDrop: () => ({ kind: '', acceptors: [] }),
    commitTransferDrop: () => ({ delivered: false, target: null, reason: 'no_target' as const }),
  };
  return createAppHandlers(ctx);
}

const dummyContext = {
  capability: 'intent.provide' as const,
  method: 'broadcast',
  request: {
    protocol: 'shippie.bridge.v1' as const,
    id: '1',
    appId: 'app_recipe-saver',
    capability: 'intent.provide' as const,
    method: 'broadcast',
    payload: {},
  },
};

const consumeContext = {
  capability: 'intent.consume' as const,
  method: 'consume',
  request: {
    protocol: 'shippie.bridge.v1' as const,
    id: '2',
    appId: 'app_recipe-saver',
    capability: 'intent.consume' as const,
    method: 'consume',
    payload: { intent: 'cooked-meal' },
  },
};

// ─── Gated default (CROSS_APP_ENABLED = false) ────────────────────────────────

describe('intent.provide — gated default (cross-app off)', () => {
  test('does not call broadcastIntent even when rows + intent are present', async () => {
    const broadcast = vi.fn(() => ({ delivered: 2 }));
    const handlers = buildHandler(broadcast);
    const result = await handlers['intent.provide']!({
      payload: { intent: 'cooked-meal', rows: [{ dish: 'a' }, { dish: 'b' }] },
      ...dummyContext,
    });
    expect(broadcast).not.toHaveBeenCalled();
    expect(result).toMatchObject({ delivered: 0, rowsBroadcast: 0 });
  });
});

describe('intent.consume — gated default (cross-app off)', () => {
  test('returns disabled shape without calling consumeIntent', async () => {
    const consumeIntent = vi.fn(async () => ({ provider: null, rows: [] }));
    const provider = makeApp('recipe-saver', { provides: ['cooked-meal'] });
    const ctx: AppHandlerContext = {
      appId: provider.id,
      app: provider,
      insertRow: () => ({ id: 'x', table: 't', payload: null, createdAt: '' }),
      queryRows: () => ({ rows: [] }),
      storageUsage: () => ({ rows: 0, bytes: 0 }),
      consumeIntent,
      consumersFor: () => [],
      dataOpenPanel: () => ({ opened: true as const }),
      fireTexture: () => ({ fired: true, name: 'confirm' }),
      runAi: async () => ({ task: 'classify', output: null, source: 'unavailable' }),
      broadcastIntent: () => ({ delivered: 0 }),
      listOverlappingApps: () => [],
      insightsForApp: () => [],
      startTransferDrop: () => ({ kind: '', acceptors: [] }),
      commitTransferDrop: () => ({ delivered: false, target: null, reason: 'no_target' as const }),
    };
    const handlers = createAppHandlers(ctx);
    const result = await handlers['intent.consume']!({
      payload: { intent: 'cooked-meal' },
      ...consumeContext,
    });
    expect(consumeIntent).not.toHaveBeenCalled();
    expect(result).toMatchObject({
      provider: null,
      rows: [],
      reason: 'cross-app-disabled',
    });
  });
});

// ─── Reversibility (CROSS_APP_ENABLED = true → original behavior) ────────────

describe('intent.provide — reversibility (cross-app on)', () => {
  test('forwards rows to broadcastIntent when payload includes rows', async () => {
    __setCrossAppEnabled(true);
    const broadcast = vi.fn(() => ({ delivered: 2 }));
    const handlers = buildHandler(broadcast);
    const result = await handlers['intent.provide']!({
      payload: { intent: 'cooked-meal', rows: [{ dish: 'a' }, { dish: 'b' }] },
      ...dummyContext,
    });
    expect(broadcast).toHaveBeenCalledWith('app_recipe-saver', 'cooked-meal', [
      { dish: 'a' },
      { dish: 'b' },
    ]);
    expect(result).toMatchObject({ rowsBroadcast: 2, delivered: 2 });
  });

  test('does not call broadcastIntent when no rows are provided', async () => {
    __setCrossAppEnabled(true);
    const broadcast = vi.fn();
    const handlers = buildHandler(broadcast);
    await handlers['intent.provide']!({ payload: { intent: 'cooked-meal' }, ...dummyContext });
    expect(broadcast).not.toHaveBeenCalled();
  });

  test('does not call broadcastIntent when intent is missing', async () => {
    __setCrossAppEnabled(true);
    const broadcast = vi.fn();
    const handlers = buildHandler(broadcast);
    await handlers['intent.provide']!({ payload: { rows: [{}] }, ...dummyContext });
    expect(broadcast).not.toHaveBeenCalled();
  });

  test('drops rows when payload.rows is not an array', async () => {
    __setCrossAppEnabled(true);
    const broadcast = vi.fn();
    const handlers = buildHandler(broadcast);
    const result = await handlers['intent.provide']!({
      payload: { intent: 'cooked-meal', rows: 'not-an-array' },
      ...dummyContext,
    });
    expect(broadcast).not.toHaveBeenCalled();
    expect(result).toMatchObject({ rowsBroadcast: 0 });
  });
});
