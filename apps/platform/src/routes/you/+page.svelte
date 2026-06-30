<script lang="ts">
  import { onMount } from 'svelte';
  import type { PageData } from './$types';
  import RailShell from '$lib/container/RailShell.svelte';
  import {
    describeOfflineHealth,
    formatOfflineBytes,
    getOfflineStorageEstimate,
    requestPersistentOfflineStorage,
  } from '$lib/offline/download-app';
  import { cachedSlugs, offlineStatuses, refreshCachedSlugs, repairAppOffline } from '$lib/stores/cached-slugs';
  import {
    clearLauncherMemory,
    hydrateLauncherMemory,
    launcherMemory,
  } from '$lib/stores/launcher-memory';
  import { eraseShellBackupClientSide } from '$lib/shell/shell-backup-erase';
  import { createShellBackupController } from '$lib/shell/shell-backup';
  import { localFeedbackIds } from '$lib/feedback/local-store';
  import type { UserFeedbackView } from '$lib/feedback/history';
  import FeedbackSheet from '$lib/components/feedback/FeedbackSheet.svelte';
  import Countdown from '$lib/components/drops/Countdown.svelte';
  import { appendSealedDropKey } from '$lib/drops/sealed-client';
  import {
    buildDropBody,
    dropErrorMessage,
    humanFileSize,
    type ArtifactMode,
  } from '$lib/drops/drop-submit';
  import { SHAREABLE_ACCEPT_ATTR } from '$lib/drops/accepted-types';
  import { loadDropKey } from '$lib/drops/local-keys';
  import { decodeKeyParam } from '$lib/drops/collect-create';
  import {
    fetchAndDecryptResponses,
    readKeyMaterialFromHash,
    serializeResponsesForDownload,
    type DecryptedResponse,
  } from '$lib/drops/read-responses';
  import PageHeader from '$lib/components/ui/PageHeader.svelte';
  import Section from '$lib/components/ui/Section.svelte';
  import ArtifactRow from '$lib/components/ui/ArtifactRow.svelte';
  import EmptyState from '$lib/components/ui/EmptyState.svelte';
  import Button from '$lib/components/ui/Button.svelte';
  import Chip from '$lib/components/ui/Chip.svelte';

  let { data }: { data: PageData } = $props();

  type YouApp = (typeof data.apps)[number];
  type YouDrop = (typeof data.drops)[number];

  // Shape of a row from GET /api/drops/[id]/versions — the same payload /drops
  // consumed before drop management moved here.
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

  // "Your drops": owner-scoped, metadata-only rows from the loader (same
  // listUserDrops call /drops uses). Inline controls reuse the public delete
  // API (owner path — the signed-in cookie authorizes; no delete-token needed
  // here). Local edits (e.g. after delete) overlay the server rows so the UI
  // updates without a reload.
  let dropEdits = $state<Record<string, YouDrop>>({});
  let deletingDropId = $state<string | null>(null);
  let extendingDropId = $state<string | null>(null);
  let dropStatus = $state('');

  // Account erasure: a deliberate, typed-confirmation flow. The user must type
  // their exact username (or email) to arm the irreversible "Delete everything"
  // action, which sweeps every owned app/drop/collection across D1/R2/KV.
  let deleteAccountOpen = $state(false);
  let deleteConfirmText = $state('');
  let deletingAccount = $state(false);
  let deleteAccountStatus = $state('');
  const accountHandle = $derived(data.user?.username ?? data.user?.email ?? '');
  const deleteArmed = $derived(
    deleteConfirmText.trim().toLowerCase() !== '' &&
      (deleteConfirmText.trim().toLowerCase() === (data.user?.username ?? '').toLowerCase() ||
        deleteConfirmText.trim().toLowerCase() === (data.user?.email ?? '').toLowerCase()),
  );

  async function deleteAccount() {
    if (deletingAccount || !deleteArmed) return;
    deletingAccount = true;
    deleteAccountStatus = '';
    try {
      const res = await fetch('/you/account/delete', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ confirm: deleteConfirmText.trim() }),
      });
      if (!res.ok) {
        let message = 'Deletion failed';
        try {
          const payload = (await res.json()) as { error?: string; reason?: string };
          message = payload?.reason ?? payload?.error ?? message;
        } catch {
          // keep default
        }
        throw new Error(message);
      }
      // Server-side erasure is done (user_dock + all user data wiped).
      // Now erase the client-side vault backup (shippie-shell vault object)
      // so the opaque ciphertext doesn't linger in vault_objects.
      // Best-effort: the account is already gone server-side.
      await eraseShellBackupClientSide(
        createShellBackupController({
          // After erasure the user is anonymous (no account); use null adapter.
          isAnonymous: true,
        }),
      );
      // Everything is gone and the session is invalidated — send the now
      // signed-out user to the homepage.
      window.location.href = '/';
    } catch (err) {
      deleteAccountStatus = err instanceof Error ? err.message : 'Deletion failed';
      deletingAccount = false;
    }
  }

  // Extend presets, mirroring the create panel. Signed-in /you owners can keep a
  // Drop up to 30 days; the server clamps via clampTtl regardless.
  const EXTEND_PRESETS: { label: string; hours: number }[] = [
    { label: '+24h', hours: 24 },
    { label: '+7d', hours: 168 },
    { label: '+30d', hours: 720 },
  ];

  async function extendDrop(drop: YouDrop, ttlHours: number) {
    if (extendingDropId) return;
    extendingDropId = drop.id;
    dropStatus = '';
    try {
      // Owner path: the signed-in session cookie authorizes the extend (the
      // endpoint allows owner OR delete-token), so no token header is needed.
      const res = await fetch(`/api/drops/${encodeURIComponent(drop.id)}/extend`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ttl_hours: ttlHours }),
      });
      const payload = (await res.json().catch(() => ({}))) as { expires_at?: string; error?: string };
      if (!res.ok || !payload.expires_at) {
        throw new Error(payload.error || 'Extend failed');
      }
      const updatedAt = new Date().toISOString();
      dropEdits = {
        ...dropEdits,
        [drop.id]: { ...drop, expiresAt: payload.expires_at, state: 'live', updatedAt },
      };
      dropStatus = 'Shipped item extended';
    } catch (err) {
      dropStatus = err instanceof Error ? err.message : 'Extend failed';
    } finally {
      extendingDropId = null;
    }
  }

  // Update (new version) + version history / rollback. Ported from /drops so
  // /you is the single drop-management home. The update path seals client-side
  // (buildDropBody → seal_version:2, never plaintext) and posts the ciphertext
  // envelope to the SAME version endpoint; rollback hits the same PATCH. The
  // signed-in owner cookie authorizes — no delete-token needed here.
  const UPDATE_TTL_HOURS = 24;
  let updatingDropId = $state<string | null>(null);
  let updateMode = $state<ArtifactMode>('file');
  let updateText = $state('');
  let updateFile = $state<File | null>(null);
  let updateBusyId = $state<string | null>(null);
  let versionsOpenId = $state<string | null>(null);
  let versionRows = $state<Record<string, VersionRow[]>>({});
  let rollingBackVersionId = $state<string | null>(null);

  function openUpdate(drop: YouDrop) {
    updatingDropId = updatingDropId === drop.id ? null : drop.id;
    updateMode = 'file';
    updateText = '';
    updateFile = null;
  }

  function canUpdateSubmit(drop: YouDrop): boolean {
    if (updateBusyId === drop.id) return false;
    if (updateMode === 'file') return Boolean(updateFile);
    return updateText.trim().length > 0;
  }

  async function updateDrop(event: SubmitEvent, drop: YouDrop) {
    event.preventDefault();
    if (updateBusyId) return;
    updateBusyId = drop.id;
    dropStatus = '';
    try {
      // Seal the new version IN THE BROWSER (same path create uses) → the body
      // carries seal_version:2 ciphertext; the raw key only ever rides the URL
      // fragment, never the POST body.
      const { body, sealedKey } = await buildDropBody({
        mode: updateMode,
        text: updateText,
        file: updateFile,
        title: dropTitle(drop),
        ttlHours: UPDATE_TTL_HOURS,
        source: 'web',
      });
      const res = await fetch(`/api/drops/${encodeURIComponent(drop.id)}/versions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body,
      });
      const payload = (await res.json().catch(() => ({}))) as Record<string, any>;
      if (!res.ok) throw new Error(dropErrorMessage(payload, res));
      const version = Number(payload.version ?? drop.latestVersion + 1);
      const sealedUrl = appendSealedDropKey(String(payload.url ?? drop.url), sealedKey);
      const updatedAt = new Date().toISOString();
      dropEdits = {
        ...dropEdits,
        [drop.id]: {
          ...drop,
          state: 'live',
          url: sealedUrl,
          totalBytes: Number(payload.total_bytes ?? drop.totalBytes),
          fileCount: Number(payload.files ?? drop.fileCount),
          expiresAt: String(payload.expires_at ?? drop.expiresAt),
          updatedAt,
          versionCount: Math.max(drop.versionCount + 1, version),
          latestVersion: version,
          activeVersion: version,
        },
      };
      updatingDropId = null;
      updateFile = null;
      updateText = '';
      versionRows = { ...versionRows, [drop.id]: [] };
      dropStatus = `Version ${version} live`;
    } catch (err) {
      dropStatus = err instanceof Error ? err.message : 'Update failed';
    } finally {
      updateBusyId = null;
    }
  }

  async function toggleVersions(drop: YouDrop) {
    if (versionsOpenId === drop.id) {
      versionsOpenId = null;
      return;
    }
    versionsOpenId = drop.id;
    if (versionRows[drop.id]?.length) return;
    try {
      const res = await fetch(`/api/drops/${encodeURIComponent(drop.id)}/versions`);
      const payload = (await res.json().catch(() => ({}))) as Record<string, any>;
      if (!res.ok) throw new Error(dropErrorMessage(payload, res));
      versionRows = {
        ...versionRows,
        [drop.id]: Array.isArray(payload.versions) ? payload.versions : [],
      };
    } catch (err) {
      dropStatus = err instanceof Error ? err.message : 'Version history unavailable';
    }
  }

  async function rollbackVersion(drop: YouDrop, version: VersionRow) {
    // Rollback is only safe for plaintext shareable drops — a sealed drop's URL
    // key is bound to one ciphertext, so swapping the active version would break
    // its #key. Same guard /drops applied. Owner cookie authorizes the PATCH.
    if (
      rollingBackVersionId ||
      version.active ||
      dropState(drop) !== 'live' ||
      drop.privacy === 'sealed'
    ) {
      return;
    }
    rollingBackVersionId = version.id;
    dropStatus = '';
    try {
      const res = await fetch(`/api/drops/${encodeURIComponent(drop.id)}/versions`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ version_number: version.version_number }),
      });
      const payload = (await res.json().catch(() => ({}))) as Record<string, any>;
      if (!res.ok) throw new Error(dropErrorMessage(payload, res));
      const activeVersion = Number(payload.version ?? version.version_number);
      const updatedAt = new Date().toISOString();
      dropEdits = {
        ...dropEdits,
        [drop.id]: {
          ...drop,
          state: 'live',
          url: String(payload.url ?? drop.url),
          totalBytes: Number(payload.total_bytes ?? drop.totalBytes),
          fileCount: Number(payload.files ?? drop.fileCount),
          expiresAt: String(payload.expires_at ?? drop.expiresAt),
          updatedAt,
          activeVersion,
        },
      };
      versionRows = {
        ...versionRows,
        [drop.id]: (versionRows[drop.id] ?? []).map((row) => ({
          ...row,
          active: row.version_number === activeVersion,
        })),
      };
      dropStatus = `Version ${activeVersion} live`;
    } catch (err) {
      dropStatus = err instanceof Error ? err.message : 'Rollback failed';
    } finally {
      rollingBackVersionId = null;
    }
  }

  function formatVersionDate(value: string): string {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return value;
    return new Intl.DateTimeFormat('en', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(date);
  }

  const drops = $derived.by<YouDrop[]>(() => {
    const byId = new Map(data.drops.map((drop) => [drop.id, drop]));
    for (const drop of Object.values(dropEdits)) byId.set(drop.id, drop);
    return [...byId.values()]
      .filter((drop) => drop.state !== 'deleted')
      .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  });
  const liveDropCount = $derived(drops.filter((drop) => dropState(drop) === 'live').length);

  function dropState(drop: YouDrop): YouDrop['state'] {
    if (drop.state === 'deleted' || drop.state === 'suspended' || drop.state === 'missing') return drop.state;
    if (Date.parse(drop.expiresAt) <= Date.now()) return 'expired';
    return drop.state;
  }

  function dropStateLabel(drop: YouDrop): string {
    const state = dropState(drop);
    if (state === 'missing') return 'unavailable';
    return state;
  }

  function formatDropBytes(value: number): string {
    const size = Math.max(0, Number(value) || 0);
    if (size < 1024) return `${size} B`;
    if (size < 1024 * 1024) return `${(size / 1024).toFixed(size < 10 * 1024 ? 1 : 0)} KB`;
    return `${(size / (1024 * 1024)).toFixed(size < 10 * 1024 * 1024 ? 1 : 0)} MB`;
  }

  function dropTitle(drop: YouDrop): string {
    if (drop.title?.trim()) return drop.title;
    try {
      return new URL(drop.url).pathname.split('/').filter(Boolean).at(-1)?.replace(/\.[^.]+$/, '') || 'Shipped item';
    } catch {
      return 'Shipped item';
    }
  }

  async function readJson(res: Response): Promise<Record<string, any>> {
    try {
      return await res.json();
    } catch {
      return {};
    }
  }

  async function copyDropLink(drop: YouDrop) {
    try {
      await navigator.clipboard.writeText(drop.url);
      dropStatus = 'Link copied';
    } catch {
      dropStatus = 'Copy failed';
    }
  }

  async function shareDrop(drop: YouDrop) {
    try {
      if (navigator.share) {
        await navigator.share({ title: dropTitle(drop), url: drop.url });
        dropStatus = 'Share sheet opened';
      } else {
        await navigator.clipboard.writeText(drop.url);
        dropStatus = 'Link copied';
      }
    } catch {
      try {
        await navigator.clipboard.writeText(drop.url);
        dropStatus = 'Link copied';
      } catch {
        dropStatus = 'Copy failed';
      }
    }
  }

  async function deleteDrop(drop: YouDrop) {
    if (deletingDropId) return;
    if (!window.confirm(`Delete "${dropTitle(drop)}"? The link will stop working. This can't be undone.`)) return;
    deletingDropId = drop.id;
    dropStatus = '';
    try {
      // Owner path: the signed-in session cookie authorizes the delete, so no
      // delete-token header is needed (deleteDrop allows owner OR token).
      const res = await fetch(`/api/drops/${encodeURIComponent(drop.id)}`, { method: 'DELETE' });
      if (!res.ok) {
        const payload = await readJson(res);
        throw new Error(dropErrorMessage(payload, res));
      }
      const deletedAt = new Date().toISOString();
      dropEdits = { ...dropEdits, [drop.id]: { ...drop, state: 'deleted', updatedAt: deletedAt } };
      dropStatus = 'Shipped item deleted';
    } catch (err) {
      dropStatus = err instanceof Error ? err.message : 'Delete failed';
    } finally {
      deletingDropId = null;
    }
  }

  // Collecting-drop read panel: load the local private key (or read it from the
  // read-link #fragment, or prompt the user to paste their read-link), fetch the
  // ciphertext, and decrypt IN THE BROWSER ONLY. Plaintext never returns to the
  // server, and we keep it per-drop so opening one drop's responses doesn't leak
  // into another's view.
  let readingDropId = $state<string | null>(null);
  let readError = $state('');
  let decryptedByDrop = $state<Record<string, DecryptedResponse[]>>({});

  async function readDropResponses(drop: YouDrop) {
    if (readingDropId || !drop.collectionId) return;
    readingDropId = drop.id;
    readError = '';
    try {
      const hash = readKeyMaterialFromHash(typeof location !== 'undefined' ? location.hash : '');
      let jwk = await loadDropKey(drop.id);
      let readToken: string | null = hash.rt;

      if (!jwk && hash.k) {
        try {
          jwk = decodeKeyParam(hash.k);
        } catch {
          jwk = null;
        }
      }
      if (!jwk) {
        // Last resort: ask for the secret read-link and parse it.
        const pasted = typeof window !== 'undefined'
          ? window.prompt('Paste your private read-link to read responses on this device:')
          : null;
        if (pasted) {
          const frag = pasted.includes('#') ? pasted.slice(pasted.indexOf('#')) : '';
          const material = readKeyMaterialFromHash(frag);
          readToken = readToken ?? material.rt;
          if (material.k) {
            try {
              jwk = decodeKeyParam(material.k);
            } catch {
              jwk = null;
            }
          }
        }
      }
      if (!jwk) {
        throw new Error('No read key on this device. Open your private read-link here, or paste it when asked.');
      }

      const responses = await fetchAndDecryptResponses({
        collectionId: drop.collectionId,
        privateKeyJwk: jwk,
        readToken,
      });
      decryptedByDrop = { ...decryptedByDrop, [drop.id]: responses };
    } catch (err) {
      readError = err instanceof Error ? err.message : "Couldn't read responses.";
    } finally {
      readingDropId = null;
    }
  }

  function downloadDropResponses(drop: YouDrop) {
    const responses = decryptedByDrop[drop.id] ?? [];
    const json = serializeResponsesForDownload(drop.id, responses);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${drop.id}-responses.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  let storageUsage = $state(0);
  let storageQuota = $state(0);
  let storagePinned = $state(false);
  let storagePinning = $state(false);

  const dockAppCount = $derived.by(() => {
    const slugs = new Set<string>();
    for (const slug of $launcherMemory.saved) slugs.add(slug);
    for (const recent of $launcherMemory.recents) slugs.add(recent.slug);
    return slugs.size;
  });
  const totalLaunches = $derived(
    Object.values($launcherMemory.launchCounts ?? {}).reduce((sum, count) => sum + count, 0),
  );
  const offlineApps = $derived.by(() =>
    data.apps.filter((app) => $cachedSlugs.has(app.slug) || $offlineStatuses[app.slug]?.state === 'saved'),
  );
  const offlineAttentionRows = $derived.by(() =>
    data.apps
      .map((app) => {
        const status = $offlineStatuses[app.slug];
        const health = describeOfflineHealth(status, {
          cached: $cachedSlugs.has(app.slug),
          online: typeof navigator === 'undefined' ? true : navigator.onLine,
        });
        return { app, health };
      })
      .filter(({ health }) => health.state === 'needs_refresh' || health.state === 'needs_connection' || health.state === 'failed'),
  );
  const hasLocalData = $derived(dockAppCount > 0 || offlineApps.length > 0 || totalLaunches > 0);
  const privateMakerCount = $derived(
    data.makerApps.filter((app: { visibilityScope: string }) => app.visibilityScope === 'private').length,
  );

  // "Your feedback": signed-in items come from the loader (by user id); items
  // submitted on this device (incl. while signed out) are fetched by id from
  // the capability endpoint. Merge, server-authoritative, newest first.
  let localFeedback = $state<UserFeedbackView[]>([]);
  const feedbackHistory = $derived.by(() => {
    const byId = new Map<string, UserFeedbackView>();
    for (const item of localFeedback) byId.set(item.id, item);
    for (const item of data.myFeedback) byId.set(item.id, item);
    return [...byId.values()].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  });

  function formatFeedbackDate(value: string): string {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return value;
    return new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric' }).format(date);
  }

  onMount(() => {
    hydrateLauncherMemory();
    void refreshCachedSlugs(data.apps.map((app) => app.slug));
    void refreshStorageEstimate();
    void loadLocalFeedback();
  });

  async function loadLocalFeedback() {
    const ids = localFeedbackIds();
    if (ids.length === 0) return;
    try {
      const res = await fetch(`/api/feedback/mine?ids=${ids.map(encodeURIComponent).join(',')}`);
      if (!res.ok) return;
      const payload = (await res.json()) as { items?: UserFeedbackView[] };
      localFeedback = Array.isArray(payload.items) ? payload.items : [];
    } catch {
      // best-effort — the local entries simply won't refresh
    }
  }

  async function refreshStorageEstimate() {
    const estimate = await getOfflineStorageEstimate();
    storageUsage = estimate.usage;
    storageQuota = estimate.quota;
    storagePinned = estimate.persisted;
  }

  async function pinStorage() {
    storagePinning = true;
    try {
      storagePinned = await requestPersistentOfflineStorage();
      await refreshStorageEstimate();
    } finally {
      storagePinning = false;
    }
  }

  let contactOpen = $state(false);

  function clearLocalMemory() {
    if (!hasLocalData) return;
    const ok = window.confirm(
      'Clear recent and saved app shortcuts on this device? Your offline files and app data stay untouched.',
    );
    if (ok) clearLauncherMemory();
  }

  function repairOfflineCopy(app: YouApp) {
    void repairAppOffline(app.slug).then(refreshStorageEstimate).catch(() => {});
  }

  function feedbackKind(tone: string): 'live' | 'expiring' | 'neutral' | 'sealed' {
    if (tone === 'open') return 'live';
    if (tone === 'progress') return 'expiring';
    if (tone === 'done') return 'sealed';
    return 'neutral';
  }
</script>

<svelte:head>
  <title>You · Shippie</title>
  <meta
    name="description"
    content="Your Shippie space: this device, phrase backup and sync, shipped items, saved apps, and help."
  />
</svelte:head>

<RailShell user={data.user} current="you" mobileDock={false}>
<div class="you-page">
  <div class="wrap">
    <PageHeader eyebrow="Shippie" title="You" rule={false} />

    <section class="you-guide" aria-label="Your Shippie space">
      <div class="guide-copy">
        <p class="guide-title">Two simple ways to use Shippie.</p>
        <p>
          Stay on this device, or add a phrase when you want backup, restore, and cross-device sync.
          Shippie cannot see the data inside your apps.
        </p>
      </div>
      <div class="guide-actions">
        <Button variant="secondary" size="sm" href="/apps">Browse apps</Button>
        <Button variant="secondary" size="sm" href="/ship">Ship</Button>
        {#if !data.user}
          <Button variant="primary" size="sm" href="/auth/login?return_to=%2Fyou">Sign in</Button>
        {/if}
      </div>
    </section>

    <section class="mode-strip" aria-label="How Shippie keeps data">
      <div class:active={data.dataMode === 'device-only'}>
        <span>This device only</span>
        <strong>Use apps without signing in.</strong>
        <small>Saved apps and app data stay in this browser.</small>
      </div>
      <div class:active={data.dataMode === 'phrase-sync'}>
        <span>Back up &amp; sync</span>
        <strong>Your phrase brings Shippie back.</strong>
        <small>Restore on another device; Shippie cannot read your data.</small>
      </div>
    </section>

    <div class="content">
      <div class="main-column">

      <!-- Account -->
      <Section eyebrow="Account">
        {#snippet children()}
          {#if data.user}
            <div class="account-card">
              <div class="account-info">
                <p class="account-name">{data.user.displayName ?? data.user.username ?? (data.user.isAnonymous ? 'Phrase account' : data.user.email)}</p>
                {#if !data.user.isAnonymous}
                  <p class="account-email">{data.user.email}</p>
                {:else}
                  <p class="account-email">Back up &amp; sync with your phrase</p>
                {/if}
              </div>
              <div class="account-actions">
                <Button variant="primary" size="sm" href="/you/access">Access</Button>
                {#if data.user.isAdmin}
                  <Button variant="secondary" size="sm" href="/you/security">Back up &amp; sync</Button>
                  <Button variant="secondary" size="sm" href="/admin">Admin</Button>
                {/if}
                <form method="POST" action="/auth/logout" style="display:contents">
                  <Button variant="ghost" size="sm" type="submit">Sign out</Button>
                </form>
              </div>
            </div>
            <div class="maker-row">
              <Button variant="primary" size="sm" href="/maker/apps">Manage apps</Button>
              <Button variant="secondary" size="sm" href="/ship?type=app">Ship an app</Button>
              <span class="apps-meta">{data.makerApps.length} total · {privateMakerCount} private</span>
            </div>

            <div class="danger-zone">
              {#if !deleteAccountOpen}
                <button type="button" class="danger-toggle" onclick={() => (deleteAccountOpen = true)}>
                  Delete account &amp; data
                </button>
              {:else}
                <div class="danger-body">
                  <p class="danger-title">Delete account &amp; data</p>
                  <p class="danger-note">
                    This permanently erases your account, every app you've published, all your shipped items
                    and collections (files and sealed responses included). It can't be undone.
                  </p>
                  <label class="danger-field" for="delete-confirm">
                    Type <strong>{accountHandle}</strong> to confirm
                  </label>
                  <input
                    id="delete-confirm"
                    type="text"
                    autocomplete="off"
                    spellcheck="false"
                    bind:value={deleteConfirmText}
                    placeholder={accountHandle}
                    disabled={deletingAccount}
                  />
                  {#if deleteAccountStatus}
                    <p class="danger-error" role="alert">{deleteAccountStatus}</p>
                  {/if}
                  <div class="danger-actions">
                    <button
                      type="button"
                      class="danger-cancel"
                      onclick={() => {
                        deleteAccountOpen = false;
                        deleteConfirmText = '';
                        deleteAccountStatus = '';
                      }}
                      disabled={deletingAccount}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      class="danger-confirm"
                      onclick={deleteAccount}
                      disabled={!deleteArmed || deletingAccount}
                    >
                      {deletingAccount ? 'Deleting…' : 'Delete everything'}
                    </button>
                  </div>
                </div>
              {/if}
            </div>
          {:else}
            <div class="account-card">
              <div class="account-info">
                <p class="account-name">This device only</p>
                <p class="account-email">Set up a phrase when you want backup, restore, and sync.</p>
              </div>
              <div class="account-actions">
                <Button variant="primary" size="sm" href="/auth/login?return_to=%2Fyou">Sign in</Button>
                <Button variant="secondary" size="sm" href="/auth/login?return_to=%2Fyou">Set up phrase</Button>
              </div>
            </div>
          {/if}
        {/snippet}
      </Section>

      <!-- Shipped items (signed-in only) -->
      {#if data.user}
        <Section eyebrow="Shipped items">
          {#snippet children()}
            {#if drops.length > 0}
              <div class="drop-list">
                {#each drops as drop (drop.id)}
                  {@const state = dropState(drop)}
                  <div class="drop-row" class:muted={state !== 'live'}>
                    <div class="drop-main">
                      <div class="drop-top">
                        <strong class="drop-title-text">{dropTitle(drop)}</strong>
                        <span class="drop-state state-{state}">{dropStateLabel(drop)}</span>
                      </div>
                      <a class="drop-url" href={drop.url} target="_blank" rel="noreferrer">{drop.url}</a>
                      <div class="drop-meta">
                        <span>{drop.collecting ? 'collecting · sealed' : drop.privacy === 'sealed' ? 'private · encrypted' : 'anyone with the link'}</span>
                        <span>{drop.fileCount} file{drop.fileCount === 1 ? '' : 's'}</span>
                        <span>{formatDropBytes(drop.totalBytes)}</span>
                        {#if drop.collecting}
                          <span>{drop.responseCount} response{drop.responseCount === 1 ? '' : 's'}</span>
                        {/if}
                        {#if state === 'live'}
                          <Countdown expiresAt={drop.expiresAt} />
                        {/if}
                      </div>

                      {#if drop.collecting}
                        <div class="collect-read">
                          <div class="collect-read-actions">
                            <button
                              type="button"
                              disabled={readingDropId === drop.id}
                              onclick={() => readDropResponses(drop)}
                            >{readingDropId === drop.id ? 'Reading…' : 'Read responses'}</button>
                            {#if decryptedByDrop[drop.id]}
                              <button type="button" onclick={() => downloadDropResponses(drop)}>Download</button>
                            {/if}
                          </div>
                          {#if readError && readingDropId === null && decryptedByDrop[drop.id] === undefined}
                            <p class="error" role="alert">{readError}</p>
                          {/if}
                          {#if decryptedByDrop[drop.id]}
                            {#if decryptedByDrop[drop.id].length === 0}
                              <p class="collect-empty">No responses yet (or none readable with this key).</p>
                            {:else}
                              <ul class="collect-list">
                                {#each decryptedByDrop[drop.id] as response (response.id)}
                                  <li><span class="collect-when">{new Date(response.createdAt).toLocaleString()}</span><span class="collect-text">{response.text}</span></li>
                                {/each}
                              </ul>
                            {/if}
                            <p class="collect-foot">Decrypted in your browser — never sent back to Shippie.</p>
                          {/if}
                        </div>
                      {/if}

                      {#if updatingDropId === drop.id}
                        <form class="inline-panel" onsubmit={(event) => updateDrop(event, drop)}>
                          <p class="panel-hint">Swap in a new version. Your link stays the same.</p>
                          <div class="segmented" role="group" aria-label="What's the new version">
                            <button type="button" class:active={updateMode === 'file'} onclick={() => (updateMode = 'file')}>A file</button>
                            <button type="button" class:active={updateMode === 'html'} onclick={() => (updateMode = 'html')}>Web page</button>
                            <button type="button" class:active={updateMode === 'svg'} onclick={() => (updateMode = 'svg')}>SVG</button>
                          </div>
                          {#if updateMode === 'file'}
                            <label class="file-pick">
                              <span>{updateFile ? `${updateFile.name} · ${humanFileSize(updateFile.size)}` : 'Choose a new file'}</span>
                              <input
                                type="file"
                                accept={SHAREABLE_ACCEPT_ATTR}
                                onchange={(event) => {
                                  updateFile = (event.currentTarget as HTMLInputElement).files?.[0] ?? null;
                                }}
                              />
                            </label>
                          {:else}
                            <textarea bind:value={updateText} spellcheck="false" aria-label="New version source"></textarea>
                          {/if}
                          <button class="update-submit" type="submit" disabled={!canUpdateSubmit(drop)}>
                            {updateBusyId === drop.id ? 'Updating…' : 'Ship new version'}
                          </button>
                        </form>
                      {/if}

                      {#if versionsOpenId === drop.id}
                        <div class="inline-panel version-panel">
                          {#if versionRows[drop.id]?.length}
                            {#each versionRows[drop.id] as version (version.id)}
                              <div class="version-row">
                                <strong>v{version.version_number}</strong>
                                <span>{formatVersionDate(version.created_at)}</span>
                                <span>{formatDropBytes(version.total_bytes)}</span>
                                {#if version.active}
                                  <span class="current-version">current</span>
                                {:else if drop.privacy === 'shareable' && state === 'live'}
                                  <button
                                    class="version-action"
                                    type="button"
                                    aria-label={`Make version ${version.version_number} live`}
                                    disabled={rollingBackVersionId === version.id}
                                    onclick={() => rollbackVersion(drop, version)}
                                  >{rollingBackVersionId === version.id ? 'Restoring…' : 'Make live'}</button>
                                {/if}
                              </div>
                            {/each}
                          {:else}
                            <p class="collect-empty">Loading versions…</p>
                          {/if}
                        </div>
                      {/if}
                    </div>
                    <div class="drop-actions" aria-label={`Actions for ${dropTitle(drop)}`}>
                      <a href={drop.url} target="_blank" rel="noreferrer">Open</a>
                      <button type="button" onclick={() => copyDropLink(drop)}>Copy link</button>
                      <button type="button" onclick={() => shareDrop(drop)}>Share</button>
                      {#if state === 'live'}
                        <button
                          type="button"
                          aria-expanded={updatingDropId === drop.id}
                          onclick={() => openUpdate(drop)}
                        >Ship new version</button>
                      {/if}
                      <button
                        type="button"
                        aria-expanded={versionsOpenId === drop.id}
                        onclick={() => toggleVersions(drop)}
                      >Versions</button>
                      {#if state === 'live' || state === 'expired'}
                        <span class="drop-extend" role="group" aria-label={`Extend ${dropTitle(drop)}`}>
                          <span class="drop-extend-label">{extendingDropId === drop.id ? 'Extending…' : 'Extend'}</span>
                          {#each EXTEND_PRESETS as preset (preset.hours)}
                            <button
                              type="button"
                              disabled={extendingDropId === drop.id}
                              onclick={() => extendDrop(drop, preset.hours)}
                            >{preset.label}</button>
                          {/each}
                        </span>
                      {/if}
                      <button
                        type="button"
                        class="drop-danger"
                        disabled={deletingDropId === drop.id}
                        onclick={() => deleteDrop(drop)}
                      >{deletingDropId === drop.id ? 'Deleting…' : 'Delete'}</button>
                    </div>
                  </div>
                {/each}
              </div>
              <div class="drop-foot">
                <Button variant="primary" size="sm" href="/ship">Manage shipped items</Button>
                {#if dropStatus}<p class="drop-status" role="status">{dropStatus}</p>{/if}
              </div>
            {:else}
              <EmptyState
                title="No shipped items yet"
                body="Ship a file, page, image, or app and it shows up here with controls to open, copy, share, or delete."
              />
            {/if}
          {/snippet}
      </Section>
      {/if}

      <!-- Feedback -->
      {#if data.user || feedbackHistory.length > 0}
        <Section eyebrow="Feedback">
          {#snippet children()}
            {#if feedbackHistory.length > 0}
              <div class="artifact-list">
                {#each feedbackHistory as item (item.id)}
                  <ArtifactRow
                    name={item.appName}
                    kind={feedbackKind(item.tone)}
                    meta={formatFeedbackDate(item.createdAt)}
                  >
                    {#snippet actions()}
                      <Chip kind={feedbackKind(item.tone)}>{item.status}</Chip>
                    {/snippet}
                  </ArtifactRow>
                  {#if item.preview || item.makerReply}
                    <div class="feedback-detail">
                      {#if item.preview}<p class="fb-preview">{item.preview}</p>{/if}
                      {#if item.makerReply}
                        <p class="fb-reply"><span class="fb-reply-label">Maker reply</span>{item.makerReply}</p>
                      {/if}
                    </div>
                  {/if}
                {/each}
              </div>
            {:else}
              <div class="compact-empty">
                <EmptyState
                  title="No feedback yet."
                  body="App notes and maker replies appear here."
                />
              </div>
            {/if}
          {/snippet}
        </Section>
      {/if}

      </div>
      <aside class="side-column">

      <!-- Data -->
      <Section eyebrow="This device">
        {#snippet children()}
          <p class="device-note">
            Saved apps and offline copies stay in this browser. Add a phrase to bring them back on another device.
          </p>
          <div class="device-strip">
            <div>
              <span>Space used</span>
              <strong>{formatOfflineBytes(storageUsage) || 'Measuring'}</strong>
              {#if storageQuota > 0}
                <small>of {formatOfflineBytes(storageQuota)}</small>
              {/if}
            </div>
            <div>
              <span>Saved offline</span>
              <strong>{storagePinned ? 'Protected' : 'Standard'}</strong>
              <small>{offlineApps.length} saved</small>
            </div>
          </div>

          {#if offlineAttentionRows.length > 0}
            <div class="attention-block">
              <p class="attention-label">{offlineAttentionRows.length} saved {offlineAttentionRows.length === 1 ? 'app needs' : 'apps need'} attention</p>
              <div class="artifact-list">
                {#each offlineAttentionRows.slice(0, 5) as row (row.app.slug)}
                  <ArtifactRow
                    name={row.app.name}
                    kind="expiring"
                    meta={row.health.label}
                  >
                    {#snippet actions()}
                      {#if row.health.actionable}
                        <Button variant="secondary" size="sm" onclick={() => repairOfflineCopy(row.app)}>Repair</Button>
                      {/if}
                    {/snippet}
                  </ArtifactRow>
                {/each}
              </div>
            </div>
          {/if}

          <div class="data-actions">
            <Button variant="primary" size="sm" href="/apps?section=data">Manage data</Button>
            <Button
              variant="secondary"
              size="sm"
              disabled={storagePinned || storagePinning}
              onclick={pinStorage}
            >{storagePinned ? 'Offline protected' : storagePinning ? 'Protecting…' : 'Keep offline'}</Button>
            <Button
              variant="ghost"
              size="sm"
              disabled={!hasLocalData}
              onclick={clearLocalMemory}
            >Clear recents</Button>
          </div>
        {/snippet}
      </Section>

      <!-- Help -->
      <Section eyebrow="Help">
        {#snippet children()}
          <div class="help-tray">
            <div class="link-row">
              <Button variant="secondary" size="sm" href="/docs#help">Docs</Button>
              <Button variant="secondary" size="sm" href="/docs#privacy">Privacy</Button>
              <Button variant="ghost" size="sm" onclick={() => (contactOpen = true)}>Contact</Button>
            </div>
          </div>
        {/snippet}
      </Section>

      </aside>

    </div>
  </div>
</div>
</RailShell>

<FeedbackSheet open={contactOpen} onClose={() => (contactOpen = false)} initialType="help" />

<style>
  .you-page {
    padding-top: var(--space-xl);
    padding-bottom: max(8rem, calc(var(--space-3xl) + env(safe-area-inset-bottom, 0px)));
    overflow-x: clip;
    scroll-padding-bottom: calc(132px + var(--safe-bottom));
  }

  .you-page .wrap {
    max-width: 1280px;
  }

  .you-guide {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: clamp(1rem, 3vw, 2rem);
    margin: 0.2rem 0 clamp(1.15rem, 2.8vw, 2rem);
    padding: 0 0 clamp(1rem, 2.3vw, 1.45rem);
    border-bottom: 1px solid var(--line);
  }

  .mode-strip {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    margin: 0 0 clamp(1.15rem, 2.8vw, 2rem);
    border-top: 1px solid var(--line);
    border-bottom: 1px solid var(--line);
  }

  .mode-strip > div {
    min-width: 0;
    display: grid;
    gap: 0.25rem;
    padding: clamp(0.85rem, 1.8vw, 1.1rem) clamp(0.75rem, 1.6vw, 1rem);
    border-left: 1px solid transparent;
  }

  .mode-strip > div + div {
    border-left-color: var(--line);
  }

  .mode-strip > div.active {
    background: color-mix(in srgb, var(--lumen-sunset) 9%, transparent);
  }

  .mode-strip span {
    font-family: var(--lumen-mono);
    font-size: var(--text-caption);
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--lumen-sunset);
  }

  .mode-strip strong {
    color: var(--lumen-cream);
    font-size: var(--text-small);
    line-height: 1.3;
  }

  .mode-strip small {
    color: var(--lumen-tan);
    font-size: var(--text-caption);
    line-height: 1.45;
  }

  .guide-copy {
    display: grid;
    gap: 0.25rem;
    max-width: 43rem;
  }

  .guide-copy p {
    margin: 0;
    color: var(--lumen-tan);
    font-size: var(--text-small);
    line-height: 1.5;
  }

  .guide-copy .guide-title {
    color: var(--lumen-cream);
    font-size: var(--text-body);
    font-weight: 700;
  }

  .guide-actions {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: var(--space-sm);
    flex-wrap: wrap;
  }

  .lede {
    max-width: 36rem;
    margin: 0.35rem 0 clamp(1rem, 2.2vw, 1.5rem);
    color: var(--lumen-tan);
    font-size: var(--text-small);
    line-height: 1.5;
  }

  .content {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(300px, 360px);
    gap: clamp(1.5rem, 4vw, 4rem);
    align-items: start;
  }

  .content :global(.section) {
    padding-block: 0;
  }

  .content :global(.section-rule) {
    display: none;
  }

  .main-column,
  .side-column {
    display: grid;
    gap: clamp(1.15rem, 2.4vw, 1.65rem);
    min-width: 0;
  }

  /* Account card */
  .account-card {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-lg);
    padding: clamp(0.95rem, 2vw, 1.2rem);
    border: 1px solid var(--line);
    border-radius: var(--r-row, 12px);
    background: var(--matte-fill);
    flex-wrap: wrap;
  }

  .account-info {
    display: grid;
    gap: 0.25rem;
  }

  .account-name {
    margin: 0;
    font-family: var(--lumen-ui);
    font-size: var(--text-body);
    font-weight: 700;
    color: var(--lumen-cream);
  }

  .account-email {
    margin: 0;
    font-family: var(--lumen-ui);
    font-size: var(--text-small);
    color: var(--lumen-tan);
    letter-spacing: 0;
  }

  .account-actions {
    display: flex;
    align-items: center;
    gap: var(--space-sm);
    flex-wrap: wrap;
  }

  .maker-row {
    display: flex;
    align-items: center;
    gap: var(--space-sm);
    flex-wrap: wrap;
    margin-top: var(--space-sm);
  }

  .apps-meta {
    font-family: var(--lumen-mono);
    font-size: var(--text-caption);
    color: var(--lumen-faint);
    letter-spacing: 0.06em;
  }

  /* Account erasure — quiet until summoned, then unmistakably destructive. */
  .danger-zone {
    margin-top: var(--space-md);
    padding-top: var(--space-md);
    border-top: 1px solid var(--lumen-rule);
  }

  .danger-toggle {
    min-height: var(--touch-min);
    display: inline-flex;
    align-items: center;
    padding: 0 12px;
    border: 1px solid var(--lumen-rule);
    background: var(--matte-fill);
    color: var(--lumen-faint);
    font-family: var(--lumen-ui);
    font-size: var(--text-caption);
    letter-spacing: 0;
    text-transform: none;
    cursor: pointer;
    border-radius: var(--sg-r-btn);
  }

  .danger-toggle:hover {
    color: var(--danger, #e04040);
    border-color: var(--danger, #e04040);
  }

  .danger-body {
    display: grid;
    gap: var(--space-sm);
    padding: var(--space-md);
    border: 1px solid var(--danger, #e04040);
    background: var(--surface-alt);
    border-radius: var(--lumen-r-md);
  }

  .danger-title {
    margin: 0;
    font-family: var(--lumen-serif);
    font-size: var(--text-body);
    color: var(--danger, #e04040);
  }

  .danger-note {
    margin: 0;
    max-width: 38rem;
    color: var(--lumen-tan);
    font-size: var(--text-small);
    line-height: 1.5;
  }

  .danger-field {
    font-size: var(--text-caption);
    color: var(--lumen-tan);
  }

  .danger-body input {
    min-height: var(--touch-min);
    padding: 0 12px;
    border: 1px solid color-mix(in srgb, var(--lumen-rule) 82%, transparent);
    background: var(--matte-fill);
    color: var(--lumen-cream);
    font-family: var(--lumen-mono);
    font-size: var(--text-small);
    border-radius: var(--lumen-r-sm);
  }

  .danger-body input:focus-visible {
    outline: 2px solid var(--danger, #e04040);
    outline-offset: 1px;
  }

  .danger-error {
    margin: 0;
    color: var(--danger, #e04040);
    font-size: var(--text-caption);
  }

  .danger-actions {
    display: flex;
    gap: var(--space-sm);
    margin-top: var(--space-sm);
  }

  .danger-cancel,
  .danger-confirm {
    min-height: var(--touch-min);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 0 14px;
    border: 1px solid var(--lumen-rule);
    background: transparent;
    color: var(--lumen-cream);
    font-family: var(--lumen-mono);
    font-size: var(--text-caption);
    letter-spacing: 0.06em;
    text-transform: uppercase;
    cursor: pointer;
    border-radius: var(--lumen-r-sm);
  }

  .danger-cancel:hover:not(:disabled) {
    color: var(--lumen-sunset);
    border-color: var(--lumen-sunset);
  }

  .danger-confirm {
    border-color: var(--danger, #e04040);
    color: var(--danger, #e04040);
  }

  .danger-confirm:hover:not(:disabled) {
    background: var(--danger, #e04040);
    color: var(--surface);
  }

  .danger-cancel:disabled,
  .danger-confirm:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  /* Drop list */
  .drop-list {
    display: grid;
    gap: 0;
    border-top: 1px solid var(--lumen-rule);
    border-bottom: 1px solid var(--lumen-rule);
  }

  .drop-row {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: var(--space-md);
    padding: var(--space-md) 0;
    border-bottom: 1px solid var(--lumen-rule);
  }

  .drop-row:last-child {
    border-bottom: none;
  }

  .drop-row.muted {
    opacity: 0.72;
  }

  .drop-main {
    min-width: 0;
    display: grid;
    gap: 0.3rem;
  }

  .drop-top {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    flex-wrap: wrap;
  }

  .drop-title-text {
    font-family: var(--lumen-serif);
    font-size: var(--text-body);
    color: var(--lumen-cream);
    overflow-wrap: anywhere;
  }

  .drop-state {
    flex: none;
    font-family: var(--lumen-mono);
    font-size: var(--text-caption);
    letter-spacing: 0.06em;
    padding: 2px 7px;
    border: 1px solid var(--lumen-rule);
    color: var(--lumen-tan);
    border-radius: var(--lumen-r-sm);
  }

  .drop-state.state-live {
    border-color: var(--success);
    color: var(--success);
  }

  .drop-state.state-suspended {
    border-color: var(--lumen-sunset);
    color: var(--lumen-sunset);
  }

  .drop-url {
    min-width: 0;
    color: var(--lumen-tan);
    font-family: var(--lumen-mono);
    font-size: var(--text-small);
    overflow-wrap: anywhere;
    text-decoration: none;
  }

  .drop-url:hover {
    color: var(--lumen-sunset);
  }

  .drop-meta {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem 0.7rem;
    color: var(--lumen-faint);
    font-family: var(--lumen-mono);
    font-size: var(--text-caption);
  }

  .collect-read {
    margin-top: 0.5rem;
    display: grid;
    gap: 0.4rem;
  }

  .collect-read-actions {
    display: flex;
    gap: 0.4rem;
    flex-wrap: wrap;
  }

  .collect-read-actions button {
    font-family: var(--lumen-mono);
    font-size: var(--text-caption);
    padding: 3px 9px;
    border: 1px solid var(--lumen-rule);
    background: transparent;
    color: var(--lumen-cream);
    cursor: pointer;
    border-radius: var(--lumen-r-sm);
  }

  .collect-read-actions button:disabled {
    opacity: 0.6;
    cursor: default;
  }

  .collect-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 0.4rem;
  }

  .collect-list li {
    display: grid;
    gap: 0.15rem;
    padding: 0.5rem;
    border: 1px solid var(--lumen-rule);
    border-radius: var(--lumen-r-sm);
  }

  .collect-when {
    font-size: var(--text-caption);
    color: var(--lumen-faint);
    font-family: var(--lumen-mono);
  }

  .collect-text {
    overflow-wrap: anywhere;
    white-space: pre-wrap;
    color: var(--lumen-cream);
  }

  .collect-empty,
  .collect-foot {
    margin: 0;
    font-size: var(--text-caption);
    color: var(--lumen-faint);
    font-family: var(--lumen-mono);
  }

  .drop-actions {
    display: flex;
    flex-wrap: wrap;
    align-content: start;
    justify-content: flex-end;
    gap: 0.35rem;
    height: max-content;
  }

  .drop-actions a,
  .drop-actions button {
    min-height: var(--touch-min);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 0 0.7rem;
    border: 1px solid color-mix(in srgb, var(--lumen-rule) 82%, transparent);
    border-radius: var(--sg-r-btn);
    background: var(--matte-fill);
    color: var(--lumen-tan);
    font-family: var(--lumen-mono);
    font-size: var(--text-caption);
    letter-spacing: 0.06em;
    text-transform: uppercase;
    text-decoration: none;
    white-space: nowrap;
    cursor: pointer;
  }

  .drop-actions a:hover,
  .drop-actions button:hover {
    color: var(--lumen-sunset);
    background: var(--matte-fill-hover);
    border-color: color-mix(in srgb, var(--lumen-sunset) 42%, var(--lumen-rule));
  }

  .drop-actions button:disabled {
    cursor: default;
    opacity: 0.55;
  }

  .drop-actions .drop-danger {
    color: var(--lumen-tan);
  }

  .drop-actions .drop-danger:hover {
    color: var(--danger, #e04040);
  }

  .drop-extend {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    flex-wrap: wrap;
  }

  .drop-extend-label {
    display: inline-flex;
    align-items: center;
    padding: 0 0.6rem;
    min-height: var(--touch-min);
    background: transparent;
    color: var(--lumen-faint);
    font-family: var(--lumen-mono);
    font-size: var(--text-caption);
    letter-spacing: 0.06em;
    text-transform: uppercase;
    white-space: nowrap;
  }

  .inline-panel {
    margin-top: 0.5rem;
    display: grid;
    gap: 0.6rem;
    padding: var(--space-md);
    border: 1px solid color-mix(in srgb, var(--lumen-rule) 82%, transparent);
    background: var(--matte-fill);
    border-radius: var(--sg-r-btn);
  }

  .panel-hint {
    margin: 0;
    color: var(--lumen-tan);
    font-size: var(--text-small);
    line-height: 1.4;
  }

  .inline-panel .segmented {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 0.35rem;
  }

  .inline-panel .segmented button {
    min-height: var(--touch-min);
    border: 1px solid color-mix(in srgb, var(--lumen-rule) 78%, transparent);
    border-radius: var(--sg-r-btn);
    background: color-mix(in srgb, var(--matte-fill) 74%, transparent);
    color: var(--lumen-tan);
    font-family: var(--lumen-mono);
    font-size: var(--text-caption);
    letter-spacing: 0.06em;
    text-transform: uppercase;
    cursor: pointer;
  }

  .inline-panel .segmented button.active,
  .inline-panel .segmented button:hover {
    color: var(--lumen-sunset);
    background: var(--matte-fill-hover);
    border-color: color-mix(in srgb, var(--lumen-sunset) 42%, var(--lumen-rule));
  }

  .file-pick {
    position: relative;
    min-height: 64px;
    display: grid;
    place-items: center;
    padding: 0.75rem;
    border: 1px solid color-mix(in srgb, var(--lumen-rule) 82%, transparent);
    background: var(--matte-fill);
    color: var(--lumen-tan);
    text-align: center;
    font-size: var(--text-small);
    border-radius: var(--sg-r-btn);
  }

  .file-pick input {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    opacity: 0;
    cursor: pointer;
  }

  .inline-panel textarea {
    min-height: 140px;
    width: 100%;
    resize: vertical;
    padding: 0.6rem;
    border: 1px solid color-mix(in srgb, var(--lumen-rule) 82%, transparent);
    background: var(--matte-fill);
    color: var(--lumen-cream);
    font-family: var(--lumen-mono);
    font-size: var(--text-small);
    line-height: 1.45;
    border-radius: var(--sg-r-btn);
  }

  .inline-panel textarea:focus-visible,
  .file-pick:focus-within {
    outline: 2px solid var(--lumen-sunset);
    outline-offset: -2px;
  }

  .update-submit {
    justify-self: start;
    min-height: var(--touch-min);
    padding: 0 14px;
    border: 1px solid var(--lumen-sunset);
    background: var(--lumen-sunset);
    color: var(--surface);
    font-family: var(--lumen-mono);
    font-size: var(--text-caption);
    letter-spacing: 0.06em;
    text-transform: uppercase;
    cursor: pointer;
    border-radius: var(--lumen-r-sm);
  }

  .update-submit:disabled {
    cursor: default;
    opacity: 0.55;
  }

  .version-panel {
    gap: 0;
    padding: 0;
  }

  .version-row {
    display: grid;
    grid-template-columns: 56px minmax(0, 1fr) 84px auto;
    gap: 0.6rem;
    align-items: center;
    min-height: var(--touch-min);
    padding: 0 0.75rem;
    border-bottom: 1px solid var(--lumen-rule);
    font-family: var(--lumen-mono);
    font-size: var(--text-caption);
    color: var(--lumen-tan);
  }

  .version-row:last-child {
    border-bottom: none;
  }

  .version-row strong {
    color: var(--lumen-cream);
  }

  .current-version {
    color: var(--lumen-faint);
    text-transform: uppercase;
    letter-spacing: 0.06em;
  }

  .version-action {
    min-height: 32px;
    padding: 0 0.6rem;
    border: 1px solid color-mix(in srgb, var(--lumen-rule) 82%, transparent);
    background: var(--matte-fill);
    color: var(--lumen-tan);
    font-family: var(--lumen-mono);
    font-size: var(--text-caption);
    letter-spacing: 0.06em;
    text-transform: uppercase;
    cursor: pointer;
    border-radius: var(--sg-r-btn);
  }

  .version-action:hover {
    color: var(--lumen-sunset);
    background: var(--surface-alt);
  }

  .version-action:disabled {
    cursor: default;
    opacity: 0.55;
  }

  .drop-foot {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 10px;
    margin-top: var(--space-sm);
  }

  .drop-status {
    margin: 0;
    color: var(--lumen-tan);
    font-size: var(--text-small);
  }

  /* Feedback */
  .artifact-list {
    display: grid;
    gap: 2px;
  }

  .feedback-detail {
    padding: 0 var(--space-md) var(--space-sm) calc(44px + 0.75rem + 0.75rem);
    display: grid;
    gap: var(--space-xs);
  }

  .fb-preview {
    margin: 0;
    color: var(--lumen-tan);
    font-size: var(--text-small);
    line-height: 1.4;
  }

  .fb-reply {
    margin: 0;
    padding: var(--space-xs) var(--space-sm);
    border-left: 2px solid var(--lumen-sunset);
    background: rgba(232, 96, 60, 0.06);
    color: var(--lumen-tan);
    font-size: var(--text-small);
    line-height: 1.4;
  }

  .fb-reply-label {
    display: block;
    font-family: var(--lumen-mono);
    font-size: var(--text-caption);
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--lumen-sunset);
    margin-bottom: 0.2rem;
  }

  /* Data */
  .device-note {
    margin: 0;
    color: var(--lumen-tan);
    font-size: var(--text-small);
    line-height: 1.5;
  }

  .device-strip {
    display: grid;
    grid-template-columns: 1fr;
    border: 1px solid color-mix(in srgb, var(--lumen-rule) 82%, transparent);
    border-radius: var(--sg-r-btn);
    background: var(--matte-fill);
  }

  .device-strip > div {
    min-width: 0;
    display: grid;
    gap: 0.25rem;
    padding: 0.85rem;
  }

  .device-strip > div + div {
    padding-left: 0.85rem;
    border-left: 0;
    border-top: 1px solid var(--lumen-rule);
  }

  .device-strip span,
  .device-strip small {
    color: var(--lumen-faint);
    font-family: var(--lumen-mono);
    font-size: var(--text-caption);
    letter-spacing: 0.07em;
    text-transform: uppercase;
  }

  .device-strip strong {
    color: var(--lumen-cream);
    font-family: var(--lumen-serif);
    font-size: clamp(1.45rem, 5vw, 2.1rem);
    line-height: 1;
    letter-spacing: 0;
  }

  .attention-block {
    margin-top: var(--space-md);
    display: grid;
    gap: var(--space-sm);
  }

  .attention-label {
    margin: 0;
    font-family: var(--lumen-mono);
    font-size: 10px;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--lumen-faint);
  }

  .data-actions {
    display: flex;
    align-items: center;
    gap: var(--space-sm);
    flex-wrap: wrap;
    margin-top: var(--space-md);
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

  /* Help */
  .help-tray {
    display: flex;
    align-items: center;
    justify-content: flex-start;
    gap: var(--space-md);
    padding-block: 0.25rem;
    flex-wrap: wrap;
  }

  .help-tray p {
    margin: 0;
    color: var(--lumen-tan);
    font-size: var(--text-small);
    line-height: 1.5;
  }

  .link-row {
    display: flex;
    align-items: center;
    gap: var(--space-sm);
    flex-wrap: wrap;
    margin-top: 0;
  }

  @media (max-width: 900px) {
    .content {
      grid-template-columns: 1fr;
      gap: clamp(1.35rem, 3vw, 2rem);
    }

    .side-column {
      grid-template-columns: 1fr 1fr;
      align-items: start;
    }
  }

  @media (max-width: 640px) {
    .you-page {
      padding-top: 0.85rem;
      padding-bottom: calc(148px + var(--safe-bottom));
    }

    .you-page .wrap {
      max-width: none;
      padding-inline: var(--mobile-page-gutter) var(--mobile-page-gutter-right);
    }

    .you-page :global(.page-header) {
      padding-bottom: 0.35rem;
    }

    .you-page :global(.page-header__title) {
      font-size: clamp(2.35rem, 11vw, 2.95rem);
    }

    .you-guide {
      display: grid;
      gap: 0.9rem;
      margin-top: 0;
    }

    .guide-actions {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(92px, 1fr));
      justify-content: stretch;
    }

    .guide-actions :global(.btn) {
      justify-content: center;
      min-width: 0;
      padding-inline: 0.65rem;
    }

    .mode-strip {
      grid-template-columns: 1fr;
    }

    .mode-strip > div + div {
      border-left: 0;
      border-top: 1px solid var(--line);
    }

    .content,
    .main-column,
    .side-column {
      gap: 1rem;
    }

    .content :global(.section) {
      gap: 0.55rem;
    }

    .account-card {
      gap: 0.9rem;
      padding: 1rem;
      flex-direction: column;
      align-items: flex-start;
    }

    .data-actions {
      width: 100%;
    }

    .data-actions :global(.btn) {
      flex: 1 1 0;
      justify-content: center;
      min-width: 0;
    }

    .account-actions :global(.btn) {
      min-width: 124px;
      justify-content: center;
    }

    .artifact-list {
      gap: 0;
      border-top: 1px solid var(--line-soft);
      border-bottom: 1px solid var(--line-soft);
    }

    .artifact-list :global(.artifact-row) {
      border-radius: var(--sg-r-sm);
      padding: 0.72rem 0;
      border-bottom: 1px solid var(--line-soft);
      background: transparent;
    }

    .artifact-list :global(.artifact-row:last-child) {
      border-bottom: 0;
    }

    .feedback-detail {
      padding: 0 0 0.7rem calc(38px + 0.75rem);
      border-bottom: 1px solid var(--line-soft);
    }

    .compact-empty :global(.empty-state) {
      padding-top: 0.25rem;
    }

    .device-strip {
      border: 0;
      border-radius: var(--sg-r-sm);
      background: transparent;
    }

    .device-strip > div {
      grid-template-columns: minmax(0, 1fr) auto;
      grid-template-areas:
        "label value"
        "sub sub";
      align-items: baseline;
      gap: 0.15rem 0.85rem;
      padding: 0.72rem 0;
      border-top: 1px solid var(--line-soft);
    }

    .device-strip > div + div {
      border-top: 1px solid var(--line-soft);
      padding-left: 0;
    }

    .device-strip span {
      grid-area: label;
    }

    .device-strip strong {
      grid-area: value;
      font-family: var(--lumen-ui);
      font-size: var(--text-body);
      font-weight: 700;
      text-align: right;
    }

    .device-strip small {
      grid-area: sub;
      letter-spacing: 0.04em;
    }

    .data-actions {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 0.7rem;
      margin-top: 0.8rem;
    }

    .data-actions :global(.btn:nth-child(3)) {
      grid-column: 1 / -1;
    }

    .drop-row {
      flex-direction: column;
    }

    .drop-actions {
      justify-content: flex-start;
      width: 100%;
    }

    .side-column {
      grid-template-columns: 1fr;
    }

    .help-tray,
    .link-row {
      width: 100%;
    }

    .link-row {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }

    .link-row :global(.btn) {
      justify-content: center;
      min-width: 0;
      padding-inline: 0.65rem;
    }
  }

  @media (max-width: 420px) {
    .device-strip {
      grid-template-columns: 1fr;
    }
    .device-strip > div + div {
      padding-left: 0;
      border-left: 0;
      border-top: 1px solid var(--lumen-rule);
    }
  }
</style>
