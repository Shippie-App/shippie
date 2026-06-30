<script lang="ts">
  import { onMount } from 'svelte';
  import type { PageData } from './$types';
  import RailShell from '$lib/container/RailShell.svelte';
  import { track } from '$lib/util/track';
  import { thumbKindFor } from '$lib/components/ui/thumb-kind';
  import { appendSealedDropKey } from '$lib/drops/sealed-client';
  import {
    buildDropBody,
    dropErrorMessage,
    type ArtifactMode as DropArtifactMode,
  } from '$lib/drops/drop-submit';
  import CreatePanel, { type CollectReveal } from '$lib/components/drops/CreatePanel.svelte';
  import DropResult from '$lib/components/drops/DropResult.svelte';
  import type { SubmitDropResult } from '$lib/drops/drop-submit';
  import type { AppDropResult } from '$lib/drops/app-drop-submit';
  import {
    listLocalAppDrops,
    removeLocalAppDrop,
    isAppDropExpired,
    pruneExpiredAppDrops,
    type LocalAppDrop,
  } from '$lib/drops/local-app-drops';
  import { toQrSvg } from '$lib/drops/qr';

  // ── Lumen primitives ────────────────────────────────────────────────────────
  import PageHeader  from '$lib/components/ui/PageHeader.svelte';
  import Section     from '$lib/components/ui/Section.svelte';
  import Segmented   from '$lib/components/ui/Segmented.svelte';
  import Field       from '$lib/components/ui/Field.svelte';
  import Textarea    from '$lib/components/ui/Textarea.svelte';
  import ArtifactRow from '$lib/components/ui/ArtifactRow.svelte';
  import EmptyState  from '$lib/components/ui/EmptyState.svelte';
  import Button      from '$lib/components/ui/Button.svelte';
  import IconBtn     from '$lib/components/ui/IconBtn.svelte';
  import SIcon       from '$lib/components/ui/SIcon.svelte';

  let { data }: { data: PageData } = $props();

  type AccountDrop = (typeof data.accountDrops)[number];
  type DropState = AccountDrop['state'];
  type DropPrivacy = AccountDrop['privacy'];

  type LocalDropRecord = {
    id: string;
    title: string | null;
    privacy: AccountDrop['privacy'];
    source: AccountDrop['source'];
    state: DropState;
    url: string;
    entryPath: string;
    dropMode: 'preview' | 'live';
    entryKind: string;
    totalBytes: number;
    fileCount: number;
    scanStatus: string;
    expiresAt: string;
    createdAt: string;
    updatedAt: string;
    deletedAt: string | null;
    suspendedAt: string | null;
    versionCount: number;
    latestVersion: number;
    activeVersion: number;
    deleteToken: string | null;
  };

  type DropView = LocalDropRecord & {
    origin: 'account' | 'device';
  };

  type VersionRow = {
    id: string;
    version_number: number;
    url: string;
    entry_path: string;
    total_bytes: number;
    file_count: number;
    created_at: string;
    active: boolean;
  };

  const LOCAL_DROPS_KEY = 'shippie:drops:v1';
  const number = new Intl.NumberFormat('en');

  let accountEdits = $state<Record<string, AccountDrop>>({});
  let localDrops = $state<LocalDropRecord[]>([]);
  let now = $state(Date.now());
  let errorText = $state('');
  let status = $state('');

  // The live create result (set by CreatePanel via oncreated).
  let deployMs = $state<number | null>(null);
  let liveId = $state<string | null>(null);
  let liveUrl = $state('');
  let liveTitle = $state<string | null>(null);
  let liveExpiresAt = $state<string | null>(null);
  // When the create also collects responses, the read/invite links to surface.
  let liveCollect = $state<CollectReveal | null>(null);

  // App-drop result — set by onAppDropped, cleared by resetAppDrop.
  // Typed as LocalAppDrop (superset of AppDropResult & { title }) so isAppDropExpired applies directly.
  let liveAppDrop = $state<LocalAppDrop | null>(null);
  let appDropCopyNote = $state('');
  let appDropCopyTimer: ReturnType<typeof setTimeout> | undefined;

  // Device-local app-drop listing — populated on mount (SSR-safe: localStorage not
  // accessible server-side; $derived only runs in the browser after onMount sets it).
  let appDropsRaw = $state<LocalAppDrop[]>([]);
  // $derived so it reflects removeLocalAppDrop mutations via re-assignment to appDropsRaw.
  const appDrops = $derived(appDropsRaw);

  // Inline update panel state
  let updatingId = $state<string | null>(null);
  let updateMode = $state<DropArtifactMode>('file');
  let updateText = $state('');
  let updateFile = $state<File | null>(null);
  let updateBusyId = $state<string | null>(null);
  let deletingId = $state<string | null>(null);
  let rollingBackVersionId = $state<string | null>(null);
  let expandedId = $state<string | null>(null);
  let versionRows = $state<Record<string, VersionRow[]>>({});

  const updateModeOptions = [
    { value: 'file', label: 'File' },
    { value: 'html', label: 'HTML' },
    { value: 'svg',  label: 'SVG' },
  ];

  const accountDrops = $derived.by<AccountDrop[]>(() => {
    const byId = new Map(data.accountDrops.map((drop) => [drop.id, drop]));
    for (const drop of Object.values(accountEdits)) byId.set(drop.id, drop);
    return [...byId.values()].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  });
  const localById = $derived.by(() => new Map(localDrops.map((drop) => [drop.id, drop])));
  const drops = $derived.by<DropView[]>(() => {
    const merged = new Map<string, DropView>();
    for (const drop of accountDrops) {
      const local = localById.get(drop.id);
      merged.set(drop.id, {
        ...drop,
        url: local?.url.includes('#key=') ? local.url : drop.url,
        deleteToken: local?.deleteToken ?? null,
        origin: 'account',
      });
    }
    for (const drop of localDrops) {
      if (merged.has(drop.id)) continue;
      merged.set(drop.id, { ...drop, origin: 'device' });
    }
    return [...merged.values()].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  });
  const liveCount = $derived(drops.filter((drop) => visualState(drop) === 'live').length);
  const totalBytes = $derived(drops.reduce((sum, drop) => sum + drop.totalBytes, 0));
  const localCount = $derived(drops.filter((drop) => drop.origin === 'device').length);

  onMount(() => {
    localDrops = loadLocalDrops();
    // Prune app shipments that expired more than 7 days ago so recently-expired rows
    // stay visible without growing forever.
    pruneExpiredAppDrops(undefined, Date.now() - 7 * 24 * 60 * 60 * 1000);
    appDropsRaw = listLocalAppDrops();
    const tick = window.setInterval(() => {
      now = Date.now();
    }, 30_000);
    track('ship_opened', {
      signed_in: Boolean(data.user),
      account_drops: accountDrops.length,
    });
    return () => window.clearInterval(tick);
  });

  // CreatePanel owns the submit + telemetry; the page keeps the localStorage +
  // account bookkeeping (it owns `data`) and the result reveal.
  function onDropCreated(result: SubmitDropResult, collectReveal?: CollectReveal) {
    errorText = '';
    status = '';
    deployMs = result.deployMs;
    const record = recordFromCreate(result.payload as Record<string, any>, {
      title: result.title,
      privacy: result.privacy as DropPrivacy,
      source: 'web',
      version: 1,
      url: result.url || undefined,
    });
    upsertLocal(record);
    if (data.user) upsertAccount(record);
    liveId = record.id;
    liveUrl = record.url;
    liveTitle = result.title ?? null;
    liveExpiresAt = record.expiresAt ?? null;
    liveCollect = collectReveal ?? null;
  }

  function onDropError(message: string) {
    errorText = message;
  }

  // "Ship another" — clear the result reveal so the create form returns.
  function resetCreate() {
    liveId = null;
    liveUrl = '';
    liveTitle = null;
    liveExpiresAt = null;
    liveCollect = null;
    deployMs = null;
    errorText = '';
    status = '';
  }

  // App-drop result handler — wired to CreatePanel's onAppDropped.
  // CreatePanel calls addLocalAppDrop before emitting, so the entry already exists in storage.
  function onAppDropped(result: AppDropResult & { title: string }) {
    liveAppDrop = { ...result, createdAt: new Date().toISOString() };
    // Refresh the local listing so the new entry appears immediately.
    appDropsRaw = listLocalAppDrops();
  }

  function resetAppDrop() {
    liveAppDrop = null;
    appDropCopyNote = '';
  }

  async function copyAppLink(url: string) {
    if (appDropCopyTimer) clearTimeout(appDropCopyTimer);
    try {
      await navigator.clipboard.writeText(url);
      appDropCopyNote = 'Link copied';
    } catch {
      appDropCopyNote = 'Copy failed';
    }
    appDropCopyTimer = setTimeout(() => (appDropCopyNote = ''), 2000);
  }

  function removeAppDrop(slug: string) {
    removeLocalAppDrop(slug);
    appDropsRaw = listLocalAppDrops();
    if (liveAppDrop?.slug === slug) resetAppDrop();
  }

  async function deleteDrop(drop: { id: string; deleteToken?: string | null; origin?: string; privacy?: string }) {
    if (deletingId) return;
    deletingId = drop.id;
    errorText = '';
    status = '';
    try {
      const token = drop.deleteToken ?? localById.get(drop.id)?.deleteToken ?? null;
      const headers: HeadersInit = token ? { 'x-shippie-drop-delete-token': token } : {};
      const res = await fetch(`/api/drops/${encodeURIComponent(drop.id)}`, {
        method: 'DELETE',
        headers,
      });
      const payload = await readJson(res);
      if (!res.ok) throw new Error(errorMessage(payload, res));
      const deletedAt = new Date().toISOString();
      markDeleted(drop.id, deletedAt);
      status = 'Shipped item deleted';
      track('drop_deleted', { surface: 'ship_page', signed_in: Boolean(data.user) });
      if (liveId === drop.id) resetCreate();
    } catch (err) {
      errorText = err instanceof Error ? err.message : 'Delete failed.';
    } finally {
      deletingId = null;
    }
  }

  async function updateDrop(event: SubmitEvent, drop: DropView) {
    event.preventDefault();
    if (updateBusyId) return;
    updateBusyId = drop.id;
    errorText = '';
    status = '';
    try {
      const nextTitle = drop.title ?? titleFromUrl(drop.url);
      const { body, sealedKey } = await buildDropBody({
        mode: updateMode,
        text: updateText,
        file: updateFile,
        title: nextTitle,
        ttlHours: 24,
        source: 'web',
      });
      const token = drop.deleteToken ?? null;
      const reqHeaders: Record<string, string> = { 'content-type': 'application/json' };
      if (token) reqHeaders['x-shippie-drop-delete-token'] = token;
      const res = await fetch(`/api/drops/${encodeURIComponent(drop.id)}/versions`, {
        method: 'POST',
        headers: reqHeaders,
        body,
      });
      const payload = await readJson(res);
      if (!res.ok) throw new Error(errorMessage(payload, res));
      const updated = recordFromVersion(
        payload,
        drop,
        sealedKey ? appendSealedDropKey(String(payload.url), sealedKey) : undefined,
      );
      if (drop.origin === 'account') upsertAccount(updated);
      upsertLocal({ ...updated, deleteToken: drop.deleteToken });
      status = `Version ${payload.version ?? updated.latestVersion} live`;
      updatingId = null;
      updateFile = null;
      updateText = '';
      versionRows = { ...versionRows, [drop.id]: [] };
      track('drop_versioned', {
        origin: drop.origin,
        privacy: drop.privacy,
        version: updated.latestVersion,
      });
    } catch (err) {
      errorText = err instanceof Error ? err.message : 'Update failed.';
    } finally {
      updateBusyId = null;
    }
  }

  async function toggleVersions(drop: DropView) {
    if (expandedId === drop.id) {
      expandedId = null;
      return;
    }
    expandedId = drop.id;
    if (versionRows[drop.id]?.length) return;
    try {
      const token = drop.deleteToken ?? null;
      const headers: HeadersInit = token ? { 'x-shippie-drop-delete-token': token } : {};
      const res = await fetch(`/api/drops/${encodeURIComponent(drop.id)}/versions`, { headers });
      const payload = await readJson(res);
      if (!res.ok) throw new Error(errorMessage(payload, res));
      versionRows = {
        ...versionRows,
        [drop.id]: Array.isArray(payload.versions) ? payload.versions : [],
      };
    } catch (err) {
      errorText = err instanceof Error ? err.message : 'Version history unavailable.';
    }
  }

  async function rollbackVersion(drop: DropView, version: VersionRow) {
    if (rollingBackVersionId || version.active || visualState(drop) !== 'live' || drop.privacy === 'sealed') return;
    rollingBackVersionId = version.id;
    errorText = '';
    status = '';
    try {
      const token = drop.deleteToken ?? null;
      const res = await fetch(`/api/drops/${encodeURIComponent(drop.id)}/versions`, {
        method: 'PATCH',
        headers: {
          ...(token ? { 'x-shippie-drop-delete-token': token } : {}),
          'content-type': 'application/json',
        },
        body: JSON.stringify({ version_number: version.version_number }),
      });
      const payload = await readJson(res);
      if (!res.ok) throw new Error(errorMessage(payload, res));
      const updated = recordFromRollback(payload, drop);
      if (drop.origin === 'account') upsertAccount(updated);
      upsertLocal({ ...updated, deleteToken: drop.deleteToken });
      versionRows = {
        ...versionRows,
        [drop.id]: (versionRows[drop.id] ?? []).map((row) => ({
          ...row,
          active: row.version_number === updated.activeVersion,
        })),
      };
      status = `Version ${updated.activeVersion} live`;
      track('drop_version_rollback', {
        origin: drop.origin,
        privacy: drop.privacy,
        version: updated.activeVersion,
      });
    } catch (err) {
      errorText = err instanceof Error ? err.message : 'Rollback failed.';
    } finally {
      rollingBackVersionId = null;
    }
  }

  async function shareDrop(drop: DropView) {
    try {
      if (navigator.share) {
        await navigator.share({ title: drop.title ?? 'Shippie shipment', url: drop.url });
        status = 'Share sheet opened';
      } else {
        await navigator.clipboard.writeText(drop.url);
        status = 'Link copied';
      }
      track('drop_shared', { origin: drop.origin, privacy: drop.privacy });
    } catch {
      try {
        await navigator.clipboard.writeText(drop.url);
        status = 'Link copied';
      } catch {
        errorText = 'Copy failed.';
      }
    }
  }

  async function copyDrop(drop: { url?: string }) {
    try {
      await navigator.clipboard.writeText(drop.url ?? '');
      status = 'Link copied';
    } catch {
      errorText = 'Copy failed.';
    }
  }

  function upsertLocal(record: LocalDropRecord) {
    const next = [record, ...localDrops.filter((drop) => drop.id !== record.id)].slice(0, 80);
    localDrops = next;
    saveLocalDrops(next);
  }

  function upsertAccount(record: LocalDropRecord) {
    const account: AccountDrop = {
      id: record.id,
      title: record.title,
      privacy: record.privacy,
      source: record.source,
      state: record.state,
      url: record.url,
      entryPath: record.entryPath,
      dropMode: record.dropMode,
      entryKind: record.entryKind,
      totalBytes: record.totalBytes,
      fileCount: record.fileCount,
      scanStatus: record.scanStatus,
      expiresAt: record.expiresAt,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      deletedAt: record.deletedAt,
      suspendedAt: record.suspendedAt,
      versionCount: record.versionCount,
      latestVersion: record.latestVersion,
      activeVersion: record.activeVersion,
    };
    accountEdits = { ...accountEdits, [account.id]: account };
  }

  function markDeleted(id: string, deletedAt: string) {
    const account = accountDrops.find((drop) => drop.id === id);
    if (account) {
      accountEdits = {
        ...accountEdits,
        [id]: { ...account, state: 'deleted', deletedAt, updatedAt: deletedAt },
      };
    }
    const next = localDrops.map((drop) => (
      drop.id === id ? { ...drop, state: 'deleted' as DropState, deletedAt, updatedAt: deletedAt } : drop
    ));
    localDrops = next;
    saveLocalDrops(next);
  }

  function forgetLocal(id: string) {
    const next = localDrops.filter((drop) => drop.id !== id);
    localDrops = next;
    saveLocalDrops(next);
    status = 'Removed from this device';
  }

  function recordFromCreate(payload: Record<string, any>, meta: {
    title: string;
    privacy: DropPrivacy;
    source: AccountDrop['source'];
    version: number;
    url?: string;
  }): LocalDropRecord {
    const nowIso = new Date().toISOString();
    return {
      id: String(payload.id),
      title: meta.title,
      privacy: meta.privacy,
      source: meta.source,
      state: 'live',
      url: meta.url ?? String(payload.url),
      entryPath: String(payload.entry_path ?? entryPathFromUrl(String(payload.url))),
      dropMode: payload.drop_mode === 'live' ? 'live' : 'preview',
      entryKind: typeof payload.entry_kind === 'string' ? payload.entry_kind : 'file',
      totalBytes: Number(payload.total_bytes ?? 0),
      fileCount: Number(payload.files ?? 1),
      scanStatus: 'passed',
      expiresAt: String(payload.expires_at),
      createdAt: nowIso,
      updatedAt: nowIso,
      deletedAt: null,
      suspendedAt: null,
      versionCount: meta.version,
      latestVersion: meta.version,
      activeVersion: meta.version,
      deleteToken: typeof payload.delete_token === 'string' ? payload.delete_token : null,
    };
  }

  function recordFromVersion(payload: Record<string, any>, drop: DropView, url?: string): LocalDropRecord {
    const nowIso = new Date().toISOString();
    const version = Number(payload.version ?? drop.latestVersion + 1);
    return {
      ...drop,
      state: 'live',
      url: url ?? String(payload.url),
      entryPath: String(payload.entry_path ?? entryPathFromUrl(String(payload.url))),
      dropMode: payload.drop_mode === 'live' ? 'live' : 'preview',
      entryKind: typeof payload.entry_kind === 'string' ? payload.entry_kind : drop.entryKind ?? 'file',
      totalBytes: Number(payload.total_bytes ?? drop.totalBytes),
      fileCount: Number(payload.files ?? drop.fileCount),
      expiresAt: String(payload.expires_at),
      updatedAt: nowIso,
      deletedAt: null,
      versionCount: Math.max(drop.versionCount + 1, version),
      latestVersion: version,
      activeVersion: version,
    };
  }

  function recordFromRollback(payload: Record<string, any>, drop: DropView): LocalDropRecord {
    const nowIso = new Date().toISOString();
    const version = Number(payload.version ?? drop.activeVersion ?? drop.latestVersion);
    return {
      ...drop,
      state: 'live',
      url: String(payload.url),
      entryPath: String(payload.entry_path ?? entryPathFromUrl(String(payload.url))),
      dropMode: payload.drop_mode === 'live' ? 'live' : 'preview',
      entryKind: typeof payload.entry_kind === 'string' ? payload.entry_kind : drop.entryKind ?? 'file',
      totalBytes: Number(payload.total_bytes ?? drop.totalBytes),
      fileCount: Number(payload.files ?? drop.fileCount),
      expiresAt: String(payload.expires_at ?? drop.expiresAt),
      updatedAt: nowIso,
      deletedAt: null,
      activeVersion: version,
    };
  }

  function loadLocalDrops(): LocalDropRecord[] {
    try {
      const raw = localStorage.getItem(LOCAL_DROPS_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw) as LocalDropRecord[];
      return Array.isArray(parsed)
        ? parsed
          .filter((drop) => typeof drop?.id === 'string' && typeof drop?.url === 'string')
          .map((drop) => ({
            ...drop,
            activeVersion: Number(drop.activeVersion ?? drop.latestVersion ?? drop.versionCount ?? 1),
            dropMode: drop.dropMode === 'live' ? 'live' : 'preview',
            entryKind: typeof drop.entryKind === 'string' ? drop.entryKind : 'file',
          }))
        : [];
    } catch {
      return [];
    }
  }

  function saveLocalDrops(rows: LocalDropRecord[]) {
    try {
      localStorage.setItem(LOCAL_DROPS_KEY, JSON.stringify(rows));
    } catch {
      status = 'Saved in memory for this tab';
    }
  }

  async function readJson(res: Response): Promise<Record<string, any>> {
    try {
      return await res.json();
    } catch {
      return {};
    }
  }

  function errorMessage(payload: Record<string, any>, res: Response): string {
    return dropErrorMessage(payload, res);
  }

  function visualState(drop: DropView): DropState {
    if (drop.state === 'deleted' || drop.state === 'suspended' || drop.state === 'missing') return drop.state;
    if (Date.parse(drop.expiresAt) <= now) return 'expired';
    return drop.state;
  }

  function timeLeft(expiresAt: string): string {
    const ms = Date.parse(expiresAt) - now;
    if (!Number.isFinite(ms) || ms <= 0) return 'expired';
    return formatDuration(ms);
  }

  function formatDuration(ms: number): string {
    const minutes = Math.max(1, Math.ceil(ms / 60_000));
    if (minutes < 60) return `${minutes}m`;
    const hours = Math.max(1, Math.floor(ms / 3_600_000));
    if (hours < 48) return `${hours}h`;
    return `${Math.max(1, Math.floor(hours / 24))}d`;
  }

  function formatBytes(value: number): string {
    const size = Math.max(0, Number(value) || 0);
    if (size < 1024) return `${size} B`;
    if (size < 1024 * 1024) return `${(size / 1024).toFixed(size < 10 * 1024 ? 1 : 0)} KB`;
    return `${(size / (1024 * 1024)).toFixed(size < 10 * 1024 * 1024 ? 1 : 0)} MB`;
  }

  function formatDate(value: string): string {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return value;
    return new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }).format(date);
  }

  function titleFromUrl(value: string): string {
    try {
      return new URL(value).pathname.split('/').filter(Boolean).at(-1)?.replace(/\.[^.]+$/, '') || 'Shipped item';
    } catch {
      return 'Shipped item';
    }
  }

  function entryPathFromUrl(value: string): string {
    try {
      const parts = new URL(value).pathname.split('/').filter(Boolean);
      return parts.slice(1).join('/') || parts.at(-1) || 'index.html';
    } catch {
      return 'index.html';
    }
  }

  function dropChipKind(state: DropState, privacy: DropPrivacy): 'live' | 'sealed' | 'shareable' | 'expiring' | 'expired' | 'neutral' {
    if (state === 'deleted' || state === 'suspended' || state === 'missing') return 'expired';
    if (state === 'expired') return 'expired';
    if (state !== 'live') return 'neutral';
    if (privacy === 'sealed') return 'sealed';
    if (privacy === 'shareable') return 'shareable';
    return 'live';
  }

  function dropFormatTag(drop: DropView): string {
    if (drop.dropMode === 'live') return 'live';
    if (drop.entryPath.endsWith('.svg')) return 'svg';
    if (drop.entryPath.endsWith('.pdf')) return 'pdf';
    if (drop.entryPath.endsWith('.zip')) return 'zip';
    if (drop.privacy === 'sealed') return 'sealed';
    return 'html';
  }

  function dropRowMeta(drop: DropView, state: DropState): string {
    const bytes = formatBytes(drop.totalBytes);
    if (state === 'live') return `${bytes} · ${timeLeft(drop.expiresAt)} left`;
    return bytes;
  }

  function ttlLimitLabel(hours: number): string {
    if (hours === 24) return '24h max';
    if (hours > 24 && hours % 24 === 0) return `${Math.round(hours / 24)}d max`;
    return `${hours}h max`;
  }

  function canUpdateSubmit(drop: DropView): boolean {
    if (updateBusyId === drop.id) return false;
    if (updateMode === 'file') return Boolean(updateFile);
    return updateText.trim().length > 0;
  }
</script>

<svelte:head>
  <title>Ship - Shippie</title>
  <meta name="description" content="Ship files, pages, and apps on Shippie." />
</svelte:head>

<RailShell user={data.user} current="ship" mobileDock={false}>
  <div class="drops-page wrap">

    <!-- ── Page header ─────────────────────────────────────────────────────── -->
    <PageHeader title="Ship" rule={false} />

    <!-- ── Workspace ───────────────────────────────────────────────────────── -->
    <div class="workspace">

      <!-- ── Publish lane ──────────────────────────────────────────────────── -->
      <section class="publish-lane" aria-labelledby="publish-title">
        <Section eyebrow={data.intent.appContext ?? 'Ship'}>
          {#snippet action()}
            <span class="limit-badge">{ttlLimitLabel(data.limits.maxTtlHours)}</span>
          {/snippet}
          <div class="publish-body">
            {#if data.unavailable}
              <p class="notice" role="alert">{data.unavailable}</p>
            {/if}

            <!-- CreatePanel owns the full calm-create + collect-form pipeline -->
            <CreatePanel
              maxTtlHours={data.limits.maxTtlHours}
              signedIn={Boolean(data.user)}
              hasResult={Boolean(liveUrl) || Boolean(liveAppDrop)}
              oncreated={onDropCreated}
              onerror={onDropError}
              onreset={() => { resetCreate(); resetAppDrop(); }}
              {onAppDropped}
              initialTab={data.intent.initialTab}
              appInitialSlug={data.intent.appInitialSlug}
              appRemixFrom={data.intent.appRemixFrom}
            />

            {#if errorText}
              <p class="error-msg" role="alert">{errorText}</p>
            {/if}
            {#if status && !errorText}
              <p class="status-msg" role="status">{status}</p>
            {/if}

            {#if liveUrl}
              <DropResult
                url={liveUrl}
                {deployMs}
                title={liveTitle}
                expiresAt={liveExpiresAt}
                collect={liveCollect}
                oncopy={(url) => copyDrop({ url })}
                ondelete={liveId ? () => deleteDrop({ id: liveId! }) : undefined}
              />
            {/if}

            {#if liveAppDrop}
              {@const appExpired = isAppDropExpired(liveAppDrop)}
              <div class="app-result-reveal">
                <p class="app-result-head">
                  ✓ Live &amp; unlisted{liveAppDrop.title ? ` — ${liveAppDrop.title}` : ''}
                </p>
                <p class="app-result-copy">
                  Anyone with the link can open it, and whatever it saves stays in their browser on this device.
                  Claim to keep it past 24 hours.
                </p>
                <a class="app-result-url" href={liveAppDrop.liveUrl} target="_blank" rel="noreferrer">{liveAppDrop.liveUrl}</a>
                <div class="app-result-qr" aria-label="Scan to open this app">
                  {@html toQrSvg(liveAppDrop.liveUrl, { size: 140 })}
                </div>
                <div class="app-result-actions">
                  <a class="ghost-btn" href={liveAppDrop.liveUrl} target="_blank" rel="noreferrer">Open</a>
                  <button type="button" class="ghost-btn" onclick={() => copyAppLink(liveAppDrop!.liveUrl)}>Copy link</button>
                  <a class="primary-btn" href={liveAppDrop.claimUrl} target="_blank" rel="noreferrer">Claim to keep →</a>
                </div>
                {#if appDropCopyNote}
                  <p class="app-result-note" role="status">{appDropCopyNote}</p>
                {/if}
                {#if !appExpired}
                  <p class="app-result-note">Expires in {timeLeft(liveAppDrop.expiresAt)} — claim it to keep it on your account.</p>
                {:else}
                <p class="app-result-note app-result-expired">Expired — the live link is no longer served. Ship it again to get a fresh link.</p>
              {/if}
            </div>
            {/if}
          </div>
        </Section>
      </section>

      <!-- ── Inventory ─────────────────────────────────────────────────────── -->
      <section class="inventory" aria-labelledby="shipped-title">
        <Section eyebrow="Shipped items">
          {#snippet action()}
            {#if drops.length > 0}
              <span class="limit-badge">{number.format(drops.length)} saved</span>
            {/if}
          {/snippet}
          <div class="inventory-body">

            <!-- Shipped item list -->
            <div class="drop-list" role="list">
              {#each drops as drop (drop.id)}
                {@const state = visualState(drop)}
                {@const chipKind = dropChipKind(state, drop.privacy)}
                {@const canOpen = state === 'live'}
                <div class="drop-item" class:is-muted={state !== 'live'} role="listitem">
                  <ArtifactRow
                    name={drop.title ?? titleFromUrl(drop.url)}
                    kind={chipKind}
                    meta={dropRowMeta(drop, state)}
                    thumb={thumbKindFor({ slug: drop.id, category: dropFormatTag(drop) })}
                    placard={dropFormatTag(drop)}
                    href={undefined}
                    onOpen={canOpen ? () => window.open(drop.url, '_blank', 'noreferrer') : undefined}
                  >
                    {#snippet actions()}
                      <IconBtn label="Copy link" tone="glass" onclick={() => copyDrop(drop)}>
                        <SIcon name="copy" size={16} />
                      </IconBtn>
                      <IconBtn label={expandedId === drop.id ? 'Close details' : 'Details'} tone="glass" onclick={() => toggleVersions(drop)}>
                        <SIcon name={expandedId === drop.id ? 'expand' : 'more'} size={16} />
                      </IconBtn>
                      {#if state !== 'deleted'}
                        <IconBtn
                          label="Delete"
                          tone="danger"
                          onclick={() => deleteDrop(drop)}
                        >
                          <SIcon name="trash" size={16} />
                        </IconBtn>
                      {:else if drop.origin === 'device'}
                        <IconBtn label="Forget from this device" tone="glass" onclick={() => forgetLocal(drop.id)}>
                          <SIcon name="trash" size={16} />
                        </IconBtn>
                      {/if}
                    {/snippet}
                  </ArtifactRow>

                  {#if expandedId === drop.id}
                    <div class="drop-detail-panel">
                      <a href={drop.url} target="_blank" rel="noreferrer" class="drop-url">{drop.url}</a>
                      <div class="detail-actions">
                        {#if canOpen}
                          <a class="detail-action" href={drop.url} target="_blank" rel="noreferrer">
                            <SIcon name="open" size={15} />
                            Open
                          </a>
                          <button type="button" class="detail-action" onclick={() => shareDrop(drop)}>
                            <SIcon name="share" size={15} />
                            Share
                          </button>
                          <button type="button" class="detail-action" onclick={() => {
                            updatingId = updatingId === drop.id ? null : drop.id;
                            updateMode = 'file';
                            updateText = '';
                            updateFile = null;
                          }}>
                            <SIcon name="upload" size={15} />
                            {updatingId === drop.id ? 'Close update' : 'Update'}
                          </button>
                        {:else}
                          <span class="ended-note">This item is {state}. Keep or delete the record.</span>
                        {/if}
                      </div>

                      {#if updatingId === drop.id}
                        <form class="inline-panel" onsubmit={(event) => updateDrop(event, drop)}>
                          <Field label="Replacement type">
                            <Segmented
                              options={updateModeOptions}
                              value={updateMode}
                              onChange={(v) => (updateMode = v as DropArtifactMode)}
                              size="sm"
                            />
                          </Field>
                          {#if updateMode === 'file'}
                            <Field label="File">
                              <label class="file-pick file-pick--small">
                                <span class="file-pick__label">{updateFile ? updateFile.name : drop.privacy === 'sealed' ? 'Replacement HTML or SVG' : 'Replacement file or ZIP'}</span>
                                <input
                                  name="replacement_file"
                                  type="file"
                                  accept={drop.privacy === 'sealed' ? '.html,.htm,.svg' : '.html,.htm,.svg,.zip,.css,.js,.mjs,.json,.png,.jpg,.jpeg,.webp,.gif,.txt,.md'}
                                  onchange={(event) => {
                                    updateFile = (event.currentTarget as HTMLInputElement).files?.[0] ?? null;
                                  }}
                                />
                              </label>
                            </Field>
                          {:else}
                            <Field label="Replacement source">
                              <Textarea bind:value={updateText} name="replacement_source" spellcheck={false} rows={6} />
                            </Field>
                          {/if}
                          <div class="panel-action">
                            <Button type="submit" variant="primary" size="sm" disabled={!canUpdateSubmit(drop)}>
                              {updateBusyId === drop.id ? 'Updating…' : 'Publish version'}
                            </Button>
                          </div>
                        </form>
                      {/if}

                      <div class="version-panel">
                        {#if versionRows[drop.id]?.length}
                          {#each versionRows[drop.id] as version (version.id)}
                            <div class="version-row">
                              <strong class="version-num">v{version.version_number}</strong>
                              <span class="version-date">{formatDate(version.created_at)}</span>
                              <span class="version-size">{formatBytes(version.total_bytes)}</span>
                              {#if version.active}
                                <span class="version-current">{state === 'live' ? 'current' : 'last served'}</span>
                              {/if}
                              {#if !version.active && drop.privacy === 'shareable' && state === 'live'}
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  disabled={rollingBackVersionId === version.id}
                                  onclick={() => rollbackVersion(drop, version)}
                                  aria-label={`Make version ${version.version_number} live`}
                                >↺</Button>
                              {/if}
                            </div>
                          {/each}
                        {:else}
                          <p class="muted-line">Loading versions…</p>
                        {/if}
                      </div>
                    </div>
                  {/if}
                </div>
              {:else}
                <div class="compact-empty">
                  <EmptyState
                    title="No shipped items yet"
                    body="Links appear here after you ship a file, page, or app."
                  />
                </div>
              {/each}
            </div>

            <!-- ── Your apps — on this device ─────────────────────────────── -->
            {#if appDrops.length > 0}
              <div class="app-drops-group">
                <div class="app-drops-header">
                  <span class="app-drops-eyebrow">Your apps — on this device</span>
                  <span class="limit-badge">on this device</span>
                </div>
                <p class="app-drops-scope">
                  These apps are stored on this device only. Claimed apps move to your account (server-backed) — a later step.
                </p>
                <div class="app-drop-list" role="list">
                  {#each appDrops as appDrop (appDrop.slug)}
                    {@const expired = isAppDropExpired(appDrop)}
                    <div class="app-drop-item" class:is-expired={expired} role="listitem">
                      <div class="app-drop-row">
                        <div class="app-drop-meta">
                          <span class="app-drop-title">{appDrop.title}</span>
                          {#if expired}
                            <span class="app-drop-badge app-drop-badge--expired">Expired</span>
                          {:else}
                            <span class="app-drop-badge app-drop-badge--live">Live · {timeLeft(appDrop.expiresAt)}</span>
                          {/if}
                        </div>
                        <div class="app-drop-actions">
                          {#if !expired}
                            <a class="ghost-btn ghost-btn--sm" href={appDrop.liveUrl} target="_blank" rel="noreferrer">Open</a>
                            <button type="button" class="ghost-btn ghost-btn--sm" onclick={() => copyAppLink(appDrop.liveUrl)}>Copy</button>
                            <a class="ghost-btn ghost-btn--sm" href={appDrop.claimUrl} target="_blank" rel="noreferrer">Claim</a>
                          {:else}
                            <span class="app-drop-expired-note">Expired — ship again</span>
                          {/if}
                          <button
                            type="button"
                            class="ghost-btn ghost-btn--sm ghost-btn--danger"
                            onclick={() => removeAppDrop(appDrop.slug)}
                            aria-label="Remove {appDrop.title} from this device"
                          >Remove</button>
                        </div>
                      </div>
                    </div>
                  {/each}
                </div>
              </div>
            {/if}

          </div>
        </Section>
      </section>
    </div>

  </div>
</RailShell>

<style>
  /* ── Layout ──────────────────────────────────────────────────────────────── */
  .drops-page {
    padding-top: clamp(1.25rem, 2.6vw, var(--space-xl, 2rem));
    padding-bottom: calc(140px + var(--safe-bottom, 0px));
  }

  .workspace {
    display: grid;
    grid-template-columns: minmax(320px, 420px) minmax(0, 1fr);
    gap: clamp(1.25rem, 3vw, 3rem);
    align-items: start;
    margin-top: clamp(1.2rem, 2.4vw, 2rem);
  }

  .publish-lane,
  .inventory {
    min-width: 0;
  }

  .workspace :global(.section) {
    padding-block: 0;
  }

  .workspace :global(.section-header) {
    gap: 0.55rem;
  }

  .workspace :global(.section-rule) {
    display: none;
  }

  /* ── Section body wrappers ───────────────────────────────────────────────── */
  .publish-body,
  .inventory-body {
    padding-top: 0.55rem;
    display: grid;
    gap: 0.85rem;
    min-width: 0;
  }

  .compact-empty :global(.empty-state) {
    align-items: flex-start;
    padding: 1rem 0 0.25rem;
    text-align: left;
    gap: 0.35rem;
  }

  .compact-empty :global(.title) {
    font-family: var(--lumen-ui);
    font-size: var(--text-body);
    font-weight: 700;
  }

  .compact-empty :global(.body) {
    max-width: 32rem;
  }

  /* ── Limit badge (Section action slot) ───────────────────────────────────── */
  .limit-badge {
    font-family: var(--lumen-mono);
    font-size: var(--text-caption);
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--lumen-faint);
  }

  /* ── Notice ──────────────────────────────────────────────────────────────── */
  .notice {
    padding: 0.85rem;
    border: 1px solid var(--lumen-state-expiring-border, rgba(232, 197, 71, 0.26));
    border-radius: var(--lumen-r-md);
    background: var(--lumen-state-expiring-bg, rgba(232, 197, 71, 0.06));
    color: var(--lumen-marigold);
    font-size: var(--text-small);
  }

  /* ── Status / error messages ─────────────────────────────────────────────── */
  .status-msg {
    font-size: var(--text-small);
    color: var(--lumen-tan);
    line-height: 1.4;
    margin: 0;
  }

  .error-msg {
    font-size: var(--text-small);
    color: var(--lumen-sunset);
    line-height: 1.4;
    margin: 0;
  }

  /* ── Drop list ───────────────────────────────────────────────────────────── */
  .drop-list {
    display: grid;
    gap: 0.1rem;
    min-width: 0;
    max-width: 100%;
  }

  .drop-item {
    display: grid;
    gap: 0.35rem;
    min-width: 0;
    max-width: 100%;
    padding: 0.18rem 0;
    border-bottom: 1px solid var(--lumen-rule);
    transition: opacity 180ms ease;
  }

  .drop-item:last-child {
    border-bottom: 0;
  }

  .drop-item.is-muted {
    opacity: 0.72;
  }

  .drop-item.is-muted :global(.artifact-row) {
    cursor: default;
  }

  .drop-item.is-muted :global(.artifact-row:hover) {
    transform: none;
    border-color: transparent;
    background: transparent;
    box-shadow: none;
  }

  .drop-item :global(.artifact-row) {
    padding-inline: 0;
    border-radius: var(--sg-r-btn);
  }

  .drop-item :global(.row-actions) {
    gap: 0.35rem;
  }

  .drop-item :global(.icon-btn) {
    width: 38px;
    height: 38px;
    border-radius: var(--sg-r-pill);
  }

  .drop-detail-panel {
    display: grid;
    gap: 0.7rem;
    min-width: 0;
    max-width: 100%;
    margin: 0 0 0.7rem 3.5rem;
    padding: 0 0 0.15rem;
  }

  .detail-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.45rem;
  }

  .ended-note {
    min-height: 34px;
    display: inline-flex;
    align-items: center;
    color: var(--lumen-faint);
    font-size: var(--text-small);
  }

  .detail-action {
    display: inline-flex;
    align-items: center;
    gap: 0.38rem;
    min-height: 34px;
    padding: 0 0.72rem;
    border: 1px solid color-mix(in srgb, var(--lumen-rule) 82%, transparent);
    border-radius: var(--sg-r-pill);
    background: var(--matte-fill);
    color: var(--lumen-tan);
    font-family: var(--lumen-ui);
    font-size: var(--text-small);
    text-decoration: none;
    cursor: pointer;
  }

  .detail-action:hover {
    color: var(--lumen-sunset);
    border-color: var(--line-hi);
    background: var(--matte-fill-hover);
  }

  button.detail-action {
    font: inherit;
  }

  .drop-url {
    display: block;
    font-family: var(--lumen-mono);
    font-size: var(--text-caption);
    letter-spacing: 0.04em;
    color: var(--lumen-faint);
    text-decoration: none;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .drop-url:hover {
    color: var(--lumen-tan);
  }

  /* ── File pick zone (update panel) ──────────────────────────────────────── */
  .file-pick {
    position: relative;
    display: grid;
    place-items: center;
    min-height: 64px;
    padding: 1rem;
    border: 1px solid color-mix(in srgb, var(--lumen-rule) 82%, transparent);
    border-radius: var(--sg-r-btn);
    background: var(--matte-fill);
    color: var(--lumen-tan);
    text-align: center;
    cursor: pointer;
  }

  .file-pick input {
    position: absolute;
    inset: 0;
    opacity: 0;
    cursor: pointer;
    width: 100%;
    height: 100%;
  }

  .file-pick__label {
    font-family: var(--lumen-mono);
    font-size: var(--text-caption);
    letter-spacing: 0.07em;
    text-transform: uppercase;
    pointer-events: none;
  }

  .file-pick--small {
    min-height: 64px;
  }

  /* ── Inline panels ───────────────────────────────────────────────────────── */
  .inline-panel {
    display: grid;
    gap: 0.75rem;
    padding: 0.85rem;
    border: 1px solid color-mix(in srgb, var(--lumen-rule) 82%, transparent);
    border-radius: var(--sg-r-btn);
    background: var(--matte-fill);
    margin-top: 0.25rem;
  }

  .panel-action {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 0.75rem;
  }

  /* ── Version panel ───────────────────────────────────────────────────────── */
  .version-panel {
    display: grid;
    gap: 0;
    padding: 0.2rem 0 0;
    border-top: 1px solid var(--lumen-rule);
  }

  .version-row {
    display: grid;
    grid-template-columns: 70px minmax(0, 1fr) 88px auto;
    gap: 0.7rem;
    align-items: center;
    min-height: 44px;
    padding: 0 0.75rem;
    border-bottom: 1px solid var(--lumen-rule);
    font-size: var(--text-small);
    color: var(--lumen-tan);
  }

  .version-row:last-child {
    border-bottom: 0;
  }

  .version-num {
    font-family: var(--lumen-mono);
    font-size: var(--text-caption);
    letter-spacing: 0.08em;
    color: var(--lumen-cream);
  }

  .version-date,
  .version-size {
    font-family: var(--lumen-mono);
    font-size: var(--text-caption);
    letter-spacing: 0.05em;
  }

  .version-current {
    font-family: var(--lumen-mono);
    font-size: var(--text-caption);
    color: var(--lumen-faint);
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }

  .muted-line {
    font-size: var(--text-small);
    color: var(--lumen-faint);
    padding: 0.75rem;
  }

  /* ── Responsive ──────────────────────────────────────────────────────────── */
  @media (max-width: 1024px) {
    .workspace {
      grid-template-columns: 1fr;
    }
    .publish-lane {
      max-width: 720px;
    }
  }

  @media (max-width: 640px) {
    .drops-page {
      padding-top: 10px;
    }
    .drop-detail-panel {
      margin-left: 0;
    }
    .drop-item :global(.row-state),
    .drop-item :global(.row-placard) {
      display: none;
    }
    .drop-item :global(.row-meta) {
      max-width: 34vw;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .version-row {
      grid-template-columns: 52px minmax(0, 1fr);
    }
    .version-row .version-size {
      display: none;
    }
  }

  /* ── App-drop result reveal ──────────────────────────────────────────────── */
  .app-result-reveal {
    display: grid;
    gap: 0.6rem;
    padding: 0.95rem;
    border: 1px solid var(--lumen-state-live-border, rgba(110, 213, 139, 0.28));
    border-radius: var(--lumen-r-md);
    background: var(--lumen-state-live-bg, rgba(110, 213, 139, 0.05));
  }

  .app-result-head {
    margin: 0;
    color: var(--sage-highlight, var(--lumen-sage));
    font-size: var(--text-small);
    font-weight: 600;
    line-height: 1.4;
  }

  .app-result-copy {
    margin: 0;
    color: var(--lumen-tan);
    font-size: var(--text-small);
    line-height: 1.45;
  }

  .app-result-url {
    display: block;
    font-family: var(--lumen-mono);
    font-size: var(--text-caption);
    letter-spacing: 0.04em;
    color: var(--lumen-faint);
    text-decoration: none;
    overflow-wrap: anywhere;
  }

  .app-result-url:hover {
    color: var(--lumen-tan);
  }

  .app-result-qr {
    align-self: start;
    line-height: 0;
    padding: 0.45rem;
    border: 1px solid var(--lumen-rule);
    border-radius: var(--lumen-r-sm);
    background: var(--lumen-bg-pure, #fff);
    width: fit-content;
  }

  .app-result-qr :global(svg) {
    display: block;
    width: 140px;
    height: 140px;
  }

  .app-result-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.55rem;
    align-items: center;
  }

  .app-result-note {
    margin: 0;
    color: var(--lumen-faint);
    font-size: var(--text-caption);
    line-height: 1.45;
  }

  .app-result-expired {
    color: var(--lumen-sunset, var(--sunset));
  }

  /* ── Shared ghost/primary button styles for app-drop UI ─────────────────── */
  .ghost-btn {
    display: inline-flex;
    align-items: center;
    min-height: 36px;
    padding: 0 0.85rem;
    border: 1px solid color-mix(in srgb, var(--lumen-rule) 82%, transparent);
    border-radius: var(--sg-r-pill);
    background: transparent;
    color: var(--lumen-tan);
    font: inherit;
    font-size: var(--text-small);
    text-decoration: none;
    cursor: pointer;
    transition: color 0.12s ease, background 0.12s ease;
  }

  .ghost-btn:hover {
    color: var(--lumen-sunset, var(--sunset));
    background: var(--matte-fill-hover);
  }

  .ghost-btn--sm {
    min-height: 30px;
    padding: 0 0.65rem;
    font-size: var(--text-caption);
  }

  .ghost-btn--danger:hover {
    color: var(--lumen-sunset, var(--sunset));
    border-color: var(--lumen-sunset, var(--sunset));
  }

  .primary-btn {
    display: inline-flex;
    align-items: center;
    min-height: 36px;
    padding: 0 1rem;
    border: 1px solid var(--sunset, var(--lumen-sunset));
    border-radius: var(--sg-r-pill);
    background: var(--sunset, var(--lumen-sunset));
    color: var(--bg-pure, #fff);
    font: inherit;
    font-size: var(--text-small);
    font-weight: 700;
    text-decoration: none;
    cursor: pointer;
  }

  .primary-btn:hover {
    filter: brightness(1.05);
  }

  /* ── Your apps — on this device ─────────────────────────────────────────── */
  .app-drops-group {
    display: grid;
    gap: 0.55rem;
    padding-top: 1rem;
    border-top: 1px solid var(--lumen-rule);
    margin-top: 0.5rem;
  }

  .app-drops-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
  }

  .app-drops-eyebrow {
    font-family: var(--lumen-mono);
    font-size: var(--text-caption);
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--lumen-tan);
    font-weight: 600;
  }

  .app-drops-scope {
    margin: 0;
    color: var(--lumen-faint);
    font-size: var(--text-caption);
    line-height: 1.45;
  }

  .app-drop-list {
    display: grid;
    gap: 0;
  }

  .app-drop-item {
    padding: 0.45rem 0;
    border-bottom: 1px solid var(--lumen-rule);
    transition: opacity 180ms ease;
  }

  .app-drop-item:last-child {
    border-bottom: 0;
  }

  .app-drop-item.is-expired {
    opacity: 0.72;
  }

  .app-drop-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    flex-wrap: wrap;
    min-width: 0;
  }

  .app-drop-meta {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    min-width: 0;
    flex: 1 1 auto;
  }

  .app-drop-title {
    font-size: var(--text-small);
    color: var(--lumen-cream);
    font-weight: 500;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    max-width: 18rem;
  }

  .app-drop-badge {
    flex: none;
    font-family: var(--lumen-mono);
    font-size: var(--text-caption);
    letter-spacing: 0.06em;
    text-transform: uppercase;
    padding: 0.12em 0.5em;
    border-radius: var(--sg-r-pill);
  }

  .app-drop-badge--live {
    background: var(--lumen-state-live-bg, rgba(110, 213, 139, 0.12));
    color: var(--sage-highlight, var(--lumen-sage));
    border: 1px solid var(--lumen-state-live-border, rgba(110, 213, 139, 0.2));
  }

  .app-drop-badge--expired {
    background: var(--lumen-state-expiring-bg, rgba(232, 197, 71, 0.08));
    color: var(--lumen-marigold);
    border: 1px solid var(--lumen-state-expiring-border, rgba(232, 197, 71, 0.2));
  }

  .app-drop-actions {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 0.35rem;
    flex: none;
  }

  .app-drop-expired-note {
    font-size: var(--text-caption);
    color: var(--lumen-faint);
    font-style: italic;
  }
</style>
