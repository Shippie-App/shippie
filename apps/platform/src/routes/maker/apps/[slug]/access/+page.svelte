<script lang="ts">
  import { onMount } from 'svelte';
  import { enhance } from '$app/forms';
  import { qrSvg } from '@shippie/qr';
  import VisibilityPicker from '$components/dashboard/VisibilityPicker.svelte';
  import CreateInviteForm from '$components/dashboard/CreateInviteForm.svelte';
  import InviteRow from '$components/dashboard/InviteRow.svelte';
  import PrivateSpaceShareComposer from '$components/dashboard/PrivateSpaceShareComposer.svelte';
  import type { ActionData, PageData } from './$types';
  import { publicUrlFor, shareStateFor } from '$lib/maker/share';
  import PageHeader from '$lib/components/ui/PageHeader.svelte';
  import Section from '$lib/components/ui/Section.svelte';
  import StatTile from '$lib/components/ui/StatTile.svelte';
  import EmptyState from '$lib/components/ui/EmptyState.svelte';
  import Button from '$lib/components/ui/Button.svelte';
  import Field from '$lib/components/ui/Field.svelte';
  import Input from '$lib/components/ui/Input.svelte';
  import Textarea from '$lib/components/ui/Textarea.svelte';

  let { data, form }: { data: PageData; form: ActionData } = $props();

  const activeInvites = $derived(data.invites.filter(isInviteActive));
  const hostRole = $derived(data.spaces?.roles.find((role) => role.permissions.includes('invite'))?.id ?? 'host');
  const canCreatePrivateSpace = $derived(
    Boolean(data.spaces?.enabled || data.app.visibilityScope === 'private' || data.privateSpaces.length > 0),
  );
  const publicUrl = $derived(publicUrlFor(data.app.slug));
  const share = $derived(shareStateFor(data.app));
  let listingName = $state('');
  let listingTagline = $state('');
  let listingDescription = $state('');
  let listingCategory = $state('');
  let listingIconUrl = $state('');
  let listingShareImageUrl = $state('');
  let listingSeed = $state('');
  let qrMarkup = $state<string | null>(null);
  let copied = $state(false);

  const sharePreviewTitle = $derived(listingName.trim() || data.app.name);
  const sharePreviewDescription = $derived(
    listingTagline.trim() || listingDescription.trim() || `${sharePreviewTitle} on Shippie`,
  );
  const sharePreviewImage = $derived(listingShareImageUrl.trim());
  const sharePreviewIcon = $derived(listingIconUrl.trim());

  $effect(() => {
    const nextSeed = [
      data.app.slug,
      data.app.name,
      data.app.tagline ?? '',
      data.app.description ?? '',
      data.app.category,
      data.app.iconUrl ?? '',
      data.app.screenshotUrls?.[0] ?? '',
    ].join('\u0000');
    if (nextSeed === listingSeed) return;
    listingSeed = nextSeed;
    listingName = data.app.name;
    listingTagline = data.app.tagline ?? '';
    listingDescription = data.app.description ?? '';
    listingCategory = data.app.category;
    listingIconUrl = data.app.iconUrl ?? '';
    listingShareImageUrl = data.app.screenshotUrls?.[0] ?? '';
  });

  onMount(() => {
    if (shareStateFor(data.app).kind !== 'public') return;
    void qrSvg(publicUrl, { ecc: 'M', size: 148 })
      .then((markup) => (qrMarkup = markup))
      .catch(() => (qrMarkup = null));
  });

  function isInviteActive(invite: (typeof data.invites)[number]): boolean {
    if (invite.revokedAt != null) return false;
    if (invite.maxUses != null && invite.usedCount >= invite.maxUses) return false;
    if (invite.expiresAt && Date.parse(invite.expiresAt) <= Date.now()) return false;
    return true;
  }

  async function copyShareUrl() {
    await navigator.clipboard.writeText(publicUrl);
    copied = true;
    window.setTimeout(() => (copied = false), 1400);
  }

  // Listing auto-save: debounced requestSubmit through use:enhance, so
  // edits persist without a save button. checkValidity() keeps half-typed
  // required fields from firing a doomed submit.
  let listingForm: HTMLFormElement | null = null;
  let listingSave = $state<'idle' | 'saving' | 'saved' | 'error'>('idle');
  let listingDebounce: ReturnType<typeof setTimeout> | null = null;

  function scheduleListingSave() {
    if (listingDebounce) clearTimeout(listingDebounce);
    listingDebounce = setTimeout(() => {
      if (!listingForm || !listingForm.checkValidity()) return;
      listingForm.requestSubmit();
    }, 900);
  }

  function enhanceListing() {
    listingSave = 'saving';
    return async ({ update, result }: { update: (opts?: { reset?: boolean }) => Promise<void>; result: { type: string } }) => {
      await update({ reset: false });
      listingSave = result.type === 'success' ? 'saved' : 'error';
    };
  }
</script>

<svelte:head><title>Share & Access · {data.app.name}</title></svelte:head>

<div class="access-page">
  <PageHeader eyebrow="Maker" crumb={data.app.name} title="Share &amp; access" />

  <Section eyebrow="Share">
    {#snippet children()}
      {#if share.kind === 'public'}
        <div class="share-panel">
          <div class="qr-box" aria-label={`QR code for ${data.app.name}`}>
            {#if qrMarkup}
              {@html qrMarkup}
            {:else}
              <span class="qr-placeholder">QR</span>
            {/if}
          </div>
          <div class="share-info">
            <strong class="share-title">Public link</strong>
            <p class="share-url">{publicUrl}</p>
            <Button type="button" onclick={copyShareUrl} variant="primary" size="sm">
              {copied ? 'Copied' : 'Copy link'}
            </Button>
          </div>
        </div>
      {:else if share.kind === 'invite'}
        <div class="info-panel">
          <strong>Invite-only</strong>
          <p>Use private spaces or invite links below. Public QR sharing stays off for this app.</p>
        </div>
      {:else}
        <div class="info-panel">
          <strong>{share.reason}</strong>
          <p>Ship or fix the app before sharing a public link.</p>
        </div>
      {/if}
    {/snippet}
  </Section>

  <Section eyebrow="Visibility">
    {#snippet children()}
      <VisibilityPicker
        slug={data.app.slug}
        initial={data.app.visibilityScope as 'public' | 'unlisted' | 'private' | 'team'}
        organizationId={data.app.organizationId}
      />
    {/snippet}
  </Section>

  {#if canCreatePrivateSpace}
    <Section eyebrow="Private spaces">
      {#snippet children()}
        {#if data.app.visibilityScope !== 'private'}
          <p class="section-note">This app can stay listed publicly while each room, household, class, or team space stays private.</p>
        {/if}
        <PrivateSpaceShareComposer
          slug={data.app.slug}
          appName={data.app.name}
          spaces={data.spaces}
          existingSpaces={data.privateSpaces}
        />
      {/snippet}
    </Section>
  {/if}

  <Section eyebrow="Spaces activity">
    {#snippet children()}
      <div class="metrics-grid" aria-label="Private space activity">
        <StatTile label="Spaces" value={String(data.privateSpaceMetrics.totalSpaces)} accent="sage" />
        <StatTile label="Join links" value={String(data.privateSpaceMetrics.activeJoinLinks)} accent="marigold" />
        <StatTile label="Claims" value={String(data.privateSpaceMetrics.totalClaims)} accent="cream" />
        <StatTile label="Invite uses" value={String(data.privateSpaceMetrics.totalInviteUses)} accent="sunset" />
      </div>
      {#if data.privateSpaces.length === 0}
        <EmptyState
          title="No private spaces yet"
          body="Create an invite to start one."
        />
      {:else}
        <div class="space-list">
          {#each data.privateSpaces as space (space.id)}
            <article class="space-row" class:archived={space.status === 'archived'}>
              <div class="space-info">
                <strong class="space-name">{space.name}</strong>
                <p class="space-meta">
                  {space.id} · {space.status}
                  {#if space.latestToken}
                    · latest {space.latestToken.role}
                    · {space.latestToken.inviteUsedCount}{#if space.latestToken.inviteMaxUses != null}/{space.latestToken.inviteMaxUses}{/if} used
                  {/if}
                  · {space.totalClaimCount} claim{space.totalClaimCount === 1 ? '' : 's'}
                </p>
              </div>
              <div class="space-actions">
                <Button
                  href={`/apps?app=${encodeURIComponent(data.app.slug)}&focused=1&space=${encodeURIComponent(space.id)}&role=${encodeURIComponent(hostRole)}`}
                  variant="secondary"
                  size="sm"
                >Host</Button>
                {#if space.status !== 'archived'}
                  <form method="POST" action="?/archiveSpace">
                    <input type="hidden" name="spaceId" value={space.id} />
                    <Button type="submit" variant="ghost" size="sm">Archive</Button>
                  </form>
                {/if}
              </div>
            </article>
          {/each}
        </div>
      {/if}
    {/snippet}
  </Section>

  {#if data.app.visibilityScope !== 'private'}
    <Section eyebrow="Invites">
      {#snippet children()}
        <CreateInviteForm slug={data.app.slug} />
      {/snippet}
    </Section>
  {/if}

  <Section eyebrow="Active invites">
    {#snippet children()}
      {#if activeInvites.length === 0}
        <EmptyState title="No invites yet" body="Create an invite link above to get started." />
      {:else}
        <div class="invite-list">
          {#each activeInvites as inv (inv.id)}
            <InviteRow slug={data.app.slug} invite={{
              id: inv.id,
              token: inv.token,
              kind: inv.kind,
              maxUses: inv.maxUses,
              usedCount: inv.usedCount,
              expiresAt: inv.expiresAt,
            }} />
          {/each}
        </div>
      {/if}
    {/snippet}
  </Section>

  <Section eyebrow="Access list">
    {#snippet children()}
      {#if data.access.length === 0}
        <EmptyState title="Nobody has claimed yet" />
      {:else}
        <ul class="claim-list">
          {#each data.access as a (a.id)}
            <li class="claim-item">{a.userId ?? a.email ?? '—'} · {a.source} · {a.grantedAt}</li>
          {/each}
        </ul>
      {/if}
    {/snippet}
  </Section>

  <Section eyebrow="Public listing">
    {#snippet children()}
      {#if form?.error}<p class="form-err">{form.error}</p>{/if}
      <div class="share-appearance">
        <div class="share-card-preview" style:--preview-accent={data.app.themeColor}>
          <div class="share-copy">
            <span class="share-kicker">Shippie app</span>
            <strong>{sharePreviewTitle}</strong>
            <p>{sharePreviewDescription}</p>
            <span class="share-link">{publicUrl}</span>
          </div>
          <div class="share-media" aria-hidden="true">
            {#if sharePreviewImage}
              <img class="share-main-image" src={sharePreviewImage} alt="" />
            {:else}
              <span class="share-media-fallback">{sharePreviewTitle.slice(0, 2).toUpperCase()}</span>
            {/if}
            <span class="share-icon-badge">
              {#if sharePreviewIcon}
                <img src={sharePreviewIcon} alt="" />
              {:else}
                <span>{sharePreviewTitle.slice(0, 2).toUpperCase()}</span>
              {/if}
            </span>
          </div>
        </div>
      </div>
      <form
        method="POST"
        action="?/save"
        bind:this={listingForm}
        use:enhance={enhanceListing}
        oninput={scheduleListingSave}
        onchange={scheduleListingSave}
        class="listing-form"
      >
        <Field label="Name">
          {#snippet children()}
            <Input name="name" bind:value={listingName} maxlength={80} required />
          {/snippet}
        </Field>
        <Field label="Tagline">
          {#snippet children()}
            <Input name="tagline" bind:value={listingTagline} maxlength={160} />
          {/snippet}
        </Field>
        <Field label="Category">
          {#snippet children()}
            <Input name="category" bind:value={listingCategory} maxlength={48} required />
          {/snippet}
        </Field>
        <div class="field-wide">
          <Field label="Description">
            {#snippet children()}
              <Textarea name="description" rows={7} maxlength={2000} bind:value={listingDescription} />
            {/snippet}
          </Field>
        </div>
        <Field label="Icon URL">
          {#snippet children()}
            <Input name="iconUrl" bind:value={listingIconUrl} inputmode="url" />
          {/snippet}
        </Field>
        <Field label="Share thumbnail URL">
          {#snippet children()}
            <Input name="coverUrl" bind:value={listingShareImageUrl} inputmode="url" />
          {/snippet}
        </Field>
        <Field label="Source repo">
          {#snippet children()}
            <Input name="sourceRepo" value={data.lineage?.sourceRepo ?? data.app.githubRepo ?? ''} inputmode="url" />
          {/snippet}
        </Field>
        <Field label="License">
          {#snippet children()}
            <Input name="license" value={data.lineage?.license ?? ''} placeholder="MIT, AGPL-3.0, Apache-2.0" />
          {/snippet}
        </Field>
        <Field label="Support email">
          {#snippet children()}
            <Input name="supportEmail" value={data.app.supportEmail ?? ''} />
          {/snippet}
        </Field>
        <Field label="Privacy policy URL">
          {#snippet children()}
            <Input name="privacyPolicyUrl" value={data.app.privacyPolicyUrl ?? ''} inputmode="url" />
          {/snippet}
        </Field>
        <Field label="Terms URL">
          {#snippet children()}
            <Input name="termsUrl" value={data.app.termsUrl ?? ''} inputmode="url" />
          {/snippet}
        </Field>
        <label class="remix-check">
          <input name="remixAllowed" type="checkbox" checked={data.lineage?.remixAllowed ?? false} />
          Allow remixing when source and license are present
        </label>
        <p class="autosave" aria-live="polite">
          {#if listingSave === 'saving'}Saving…{:else if listingSave === 'saved'}Saved{:else if listingSave === 'error'}Couldn't save — check the fields above{:else}Changes save automatically{/if}
        </p>
        <noscript><Button type="submit" variant="primary" size="sm">Save listing</Button></noscript>
      </form>
    {/snippet}
  </Section>
</div>

<style>
  .access-page {
    display: grid;
    gap: var(--space-lg);
    max-width: 1080px;
  }

  /* Share panel */
  .share-panel {
    display: grid;
    grid-template-columns: 148px minmax(0, 1fr);
    gap: var(--space-md);
    align-items: center;
  }

  .qr-box {
    width: 148px;
    height: 148px;
    padding: 8px;
    border: 1px solid var(--lumen-rule);
    border-radius: var(--lumen-r-md);
    display: grid;
    place-items: center;
  }

  .qr-box :global(svg) {
    width: 100%;
    height: 100%;
    display: block;
  }

  .qr-placeholder {
    font-family: var(--lumen-mono);
    font-size: var(--text-caption);
    color: var(--lumen-faint);
  }

  .share-info {
    display: grid;
    gap: var(--space-sm);
  }

  .share-title {
    font-size: var(--text-body);
    color: var(--lumen-cream);
  }

  .share-url {
    font-family: var(--lumen-mono);
    font-size: var(--text-caption);
    color: var(--lumen-tan);
    overflow-wrap: anywhere;
    margin: 0;
  }

  .share-appearance {
    margin-bottom: var(--space-md);
  }

  .share-card-preview {
    min-height: 220px;
    border: 1px solid var(--lumen-rule);
    border-radius: var(--lumen-r-md);
    background:
      linear-gradient(135deg, color-mix(in srgb, var(--preview-accent, var(--lumen-sunset)) 32%, transparent), transparent 58%),
      rgba(237, 228, 211, 0.035);
    display: grid;
    grid-template-columns: minmax(0, 1fr) 260px;
    gap: var(--space-md);
    padding: var(--space-lg);
    overflow: hidden;
  }

  .share-copy {
    display: flex;
    flex-direction: column;
    justify-content: center;
    min-width: 0;
  }

  .share-kicker,
  .share-link {
    font-family: var(--lumen-mono);
    font-size: var(--text-caption);
    color: var(--lumen-tan);
  }

  .share-kicker {
    text-transform: uppercase;
    letter-spacing: 0;
    color: color-mix(in srgb, var(--preview-accent, var(--lumen-sunset)) 72%, var(--lumen-cream));
    margin-bottom: var(--space-xs);
  }

  .share-copy strong {
    color: var(--lumen-cream);
    font-size: 4rem;
    line-height: 0.96;
    letter-spacing: 0;
    max-width: 10ch;
  }

  .share-copy p {
    margin: var(--space-sm) 0 var(--space-md);
    color: var(--lumen-tan);
    max-width: 48ch;
    line-height: 1.45;
  }

  .share-media {
    position: relative;
    min-height: 168px;
    border-radius: var(--lumen-r-md);
    border: 1px solid color-mix(in srgb, var(--preview-accent, var(--lumen-sunset)) 36%, var(--lumen-rule));
    background: rgba(0, 0, 0, 0.24);
    display: grid;
    place-items: center;
    overflow: hidden;
  }

  .share-main-image {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }

  .share-media-fallback {
    font-family: var(--lumen-mono);
    font-size: 3rem;
    color: var(--lumen-cream);
  }

  .share-icon-badge {
    position: absolute;
    left: var(--space-sm);
    top: var(--space-sm);
    width: 64px;
    height: 64px;
    border-radius: 16px;
    border: 1px solid rgba(255, 255, 255, 0.28);
    background: color-mix(in srgb, var(--preview-accent, var(--lumen-sunset)) 62%, #111);
    display: grid;
    place-items: center;
    overflow: hidden;
    box-shadow: 0 14px 34px rgba(0, 0, 0, 0.22);
  }

  .share-icon-badge img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }

  .share-icon-badge span {
    font-family: var(--lumen-mono);
    font-size: 1.2rem;
    color: var(--lumen-cream);
  }

  /* Info panel */
  .info-panel {
    border: 1px solid var(--lumen-rule);
    border-radius: var(--lumen-r-md);
    padding: var(--space-md);
    display: grid;
    gap: var(--space-xs);
  }

  .info-panel p {
    margin: 0;
    color: var(--lumen-tan);
    font-size: var(--text-small);
  }

  /* Section note */
  .section-note {
    margin: 0 0 var(--space-sm);
    color: var(--lumen-tan);
    font-size: var(--text-small);
  }

  /* Metrics grid */
  .metrics-grid {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: var(--space-sm);
    margin-bottom: var(--space-md);
  }

  /* Space list */
  .space-list {
    display: flex;
    flex-direction: column;
    gap: var(--space-sm);
    margin-top: var(--space-sm);
  }

  .space-row {
    display: flex;
    justify-content: space-between;
    gap: var(--space-md);
    align-items: center;
    border: 1px solid var(--lumen-rule);
    border-radius: var(--lumen-r-md);
    padding: var(--space-sm) var(--space-md);
  }

  .space-row.archived {
    opacity: 0.62;
  }

  .space-name {
    font-size: var(--text-body);
    color: var(--lumen-cream);
  }

  .space-meta {
    font-family: var(--lumen-mono);
    font-size: var(--text-caption);
    color: var(--lumen-faint);
    margin: 0.25rem 0 0;
  }

  .space-actions {
    display: flex;
    gap: var(--space-sm);
    align-items: center;
    flex-shrink: 0;
  }

  .space-actions form {
    display: contents;
  }

  /* Invite list */
  .invite-list {
    display: flex;
    flex-direction: column;
    gap: var(--space-sm);
  }

  /* Claim list */
  .claim-list {
    list-style: none;
    padding: 0;
    margin: 0;
  }

  .claim-item {
    padding: var(--space-sm) 0;
    border-bottom: 1px solid var(--lumen-rule);
    font-family: var(--lumen-mono);
    font-size: var(--text-small);
    color: var(--lumen-tan);
  }

  /* Listing form */
  .listing-form {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--space-md);
  }

  .field-wide {
    grid-column: 1 / -1;
  }

  .remix-check {
    grid-column: 1 / -1;
    display: flex;
    align-items: center;
    gap: var(--space-sm);
    color: var(--lumen-cream);
    font-size: var(--text-small);
    cursor: pointer;
  }

  .autosave {
    grid-column: 1 / -1;
    margin: 0;
    color: var(--lumen-faint);
    font-family: var(--lumen-mono);
    font-size: var(--text-caption);
  }

  .form-err {
    grid-column: 1 / -1;
    color: var(--lumen-rust);
    font-size: var(--text-small);
    margin: 0;
  }

  @media (max-width: 1024px) {
    .metrics-grid {
      grid-template-columns: 1fr 1fr;
    }
  }

  @media (max-width: 640px) {
    .share-panel,
    .share-card-preview,
    .listing-form {
      grid-template-columns: 1fr;
    }

    .share-card-preview {
      padding: var(--space-md);
    }

    .share-copy strong {
      max-width: none;
      font-size: 2.4rem;
    }

    .share-media {
      min-height: 180px;
    }

    .qr-box {
      width: 112px;
      height: 112px;
    }

    .metrics-grid {
      grid-template-columns: 1fr;
    }

    .space-row {
      align-items: start;
      flex-direction: column;
    }
  }
</style>
