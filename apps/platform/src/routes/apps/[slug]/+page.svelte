<script lang="ts">
  import { enhance } from '$app/forms';
  import type { PageProps } from './$types';
  import IconOrMonogram from '$lib/components/marketplace/IconOrMonogram.svelte';
  import RatingsSummary from '$lib/components/marketplace/RatingsSummary.svelte';
  import LocalAppActions from '$lib/components/marketplace/LocalAppActions.svelte';
  import FeedbackSheet from '$lib/components/feedback/FeedbackSheet.svelte';
  import ReportSheet from '$lib/components/reports/ReportSheet.svelte';
  import Button from '$lib/components/ui/Button.svelte';
  import IconBtn from '$lib/components/ui/IconBtn.svelte';
  import SIcon from '$lib/components/ui/SIcon.svelte';
  import Chip from '$lib/components/ui/Chip.svelte';
  import StatusDot from '$lib/components/ui/StatusDot.svelte';
  import Disclosure from '$lib/components/ui/Disclosure.svelte';
  import { buildTrustStrip } from '$lib/marketplace/trust-signals';
  import { displayCategory } from '$lib/marketplace/display-text';
  import { summarizeChecks } from '$lib/reports/checked-summary';
  import { appShareImageUrl } from '$lib/showcase-slugs';
  import { toast } from '$lib/stores/toast';

  let { data, form }: PageProps = $props();
  let savingProfile = $state(false);
  let feedbackOpen = $state(false);
  let reportOpen = $state(false);

	  // App-specific share/OG: a shared link shows this app, not the generic Shippie card.
  const ogImage = $derived(appShareImageUrl(data.app.slug));
  // Longer body only when the description adds something beyond the tagline.
  const showDescription = $derived(
    Boolean(data.app.description) && data.app.description !== data.app.tagline,
  );
  // Plain-language, user-safe "what we checked" summary (never exposes
  // internal security scores / privacy grades — see checked-summary.ts).
  const checks = $derived(
    data.trustCard
      ? summarizeChecks({
          externalDomains: data.trustCard.externalDomains,
          dataLocation: data.trustCard.dataLocation,
        })
      : null,
  );

  // Share copy varies by viewer:
  //   public app, any viewer → public marketplace URL
  //   private app, owner    → link to access page (where invites live)
  //   private app, invitee  → marketplace detail page (their grant cookie
  //                           survives sharing within their own session
  //                           but not across users; this is a sane default
  //                           — for cross-user sharing, the maker uses the
  //                           invite QR/link in /access)
  function sharePayload(): { title: string; text: string; url: string } {
    const origin =
      typeof window === 'undefined' ? 'https://shippie.app' : window.location.origin;
    if (data.app.visibility === 'private' && data.isMaker) {
      return {
        title: `Share ${data.app.name}`,
        text: `Send a private invite to ${data.app.name}.`,
        url: `${origin}/maker/apps/${encodeURIComponent(data.app.slug)}/access`,
      };
    }
    if (data.app.visibility === 'private') {
      return {
        title: `Join me on ${data.app.name}`,
        text: data.app.tagline ?? `${data.app.name} on Shippie`,
        url: `${origin}/apps/${encodeURIComponent(data.app.slug)}`,
      };
    }
    return {
      title: data.app.name,
      text: data.app.tagline ?? `${data.app.name} on Shippie`,
      url: `${origin}/${encodeURIComponent(data.app.slug)}`,
    };
  }

  async function shareApp() {
    const payload = sharePayload();
    if ('share' in navigator) {
      try {
        await navigator.share(payload);
        return;
      } catch {
        // User cancelled — fall through to copy.
      }
    }
    try {
      await navigator.clipboard.writeText(payload.url);
      toast.push({ kind: 'success', message: 'Link copied to clipboard.' });
    } catch {
      toast.push({ kind: 'error', message: 'Could not copy. Long-press the link to copy.' });
    }
  }

  function eligibilityLabel(value: string): string {
    if (value === 'first_party') return 'First-party container app';
    if (value === 'curated') return 'Curated for Shippie';
    if (value === 'compatible') return 'Container compatible';
    if (value === 'standalone_only') return 'Standalone only';
    if (value === 'blocked') return 'Blocked from container';
    return value.replaceAll('_', ' ');
  }

  function securityLabel(score: number | null): string {
    return score === null ? 'Unscored' : `${score}/100`;
  }

	  const typeLabel = $derived(data.app.type.toLowerCase() === 'app' ? 'app' : data.app.type);
  const categoryLabel = $derived(displayCategory(data.app.category));
  const isRemix = $derived(data.remixEnabled && Boolean(data.ownership.lineage.parentAppId));
  const remixLabel = $derived(
    data.ownership.lineage.parentApp
      ? `Remix of ${data.ownership.lineage.parentApp.name}`
      : data.ownership.lineage.parentAppId
        ? 'Remix'
        : '',
  );
  const slugPattern = '[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?';

  // The passport's trust strip — at-a-glance signals built only from data the
  // loader actually returned (see trust-signals.ts). Never invents a signal.
  const trust = $derived(
    buildTrustStrip({
      trustCard: data.trustCard
        ? {
            privacyGrade: data.trustCard.privacyGrade,
            dataLocation: data.trustCard.dataLocation,
            externalDomains: data.trustCard.externalDomains,
          }
        : null,
      maker: {
        name: data.ownership.maker.name,
        verified: data.ownership.maker.verified,
      },
      signed: Boolean(data.signingTrust),
      offlineReady: data.app.pwaReadiness?.status === 'confirmed',
      isRemix,
      remixLabel,
      visibility: data.app.visibility,
    }),
  );
	</script>

<svelte:head>
  <title>{data.app.name}</title>
  <meta name="description" content={data.app.tagline ?? data.app.description ?? `${data.app.name} on Shippie`} />
	  <!-- App-first share card: the shared link reads as the app itself, not a Shippie page. -->
  <meta property="og:title" content={data.app.name} />
  <meta property="og:site_name" content="Shippie" />
  <meta property="og:description" content={data.app.tagline ?? data.app.description ?? `${data.app.name} on Shippie`} />
  <meta property="og:type" content="website" />
  <meta property="og:url" content={`https://shippie.app/${encodeURIComponent(data.app.slug)}`} />
  {#if ogImage}<meta property="og:image" content={ogImage} />{/if}
  <meta property="og:image:width" content="1200" />
  <meta property="og:image:height" content="630" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content={data.app.name} />
  <meta name="twitter:description" content={data.app.tagline ?? `${data.app.name} on Shippie`} />
  {#if ogImage}<meta name="twitter:image" content={ogImage} />{/if}
</svelte:head>

<main class="app-page">
  <a href="/apps" class="back">All apps</a>

  <section class="app-sheet" aria-labelledby="app-title">
    <div class="identity-row">
      <IconOrMonogram
        name={data.app.name}
        slug={data.app.slug}
        iconUrl={data.app.iconUrl}
        themeColor={data.app.themeColor}
        size={72}
      />
      <div class="identity-copy">
        <p class="meta-line">
          <span>{typeLabel}</span>
          <span>{categoryLabel}</span>
          {#if data.app.archived}<span class="archived-pill">archived</span>{/if}
        </p>
        <h1 id="app-title">{data.app.name}</h1>
        <p class="tagline">{data.app.tagline ?? data.app.description ?? ''}</p>
      </div>
    </div>

    <div class="action-row">
      <Button variant="open" size="md" href={`/${encodeURIComponent(data.app.slug)}`}>
        Open
      </Button>
      <div class="action-cluster" aria-label="More actions">
        <LocalAppActions
          slug={data.app.slug}
          name={data.app.name}
          appUrl={data.ownership.standaloneUrl}
          showFavorite={false}
          variant="inline"
          showStatus={false}
        />
        <IconBtn label={`Share ${data.app.name}`} onclick={shareApp}>
          <SIcon name="share" />
        </IconBtn>
        <IconBtn
          label={`Give feedback on ${data.app.name}`}
          onclick={() => (feedbackOpen = true)}
        >
          <SIcon name="feedback" />
        </IconBtn>
        {#if data.ownership.remixAvailable}
          <IconBtn
            label={`Remix ${data.app.name}`}
            href={`/ship?type=app&remix=${data.app.slug}`}
          >
            <SIcon name="remix" />
          </IconBtn>
        {/if}
      </div>
    </div>

    <div class="trust-strip" role="list" aria-label="Trust at a glance">
      {#each trust.strip as item, i (i)}
        <span class="trust-item" role="listitem"><StatusDot state={item.state} size={7} /> {item.label}</span>
      {/each}
    </div>

    {#if trust.credentials.length > 0}
      <div class="credential-row" aria-label="Credentials">
        {#each trust.credentials as credential (credential.label)}
          <Chip kind={credential.kind}>{credential.label}</Chip>
        {/each}
      </div>
    {/if}

    {#if data.app.archived}
      <p class="archived-note">This app is archived and hidden from public app surfaces. Admins and makers can still inspect the record.</p>
    {/if}
  </section>

  {#if showDescription}
    <section class="plain-section">
      <p>{data.app.description}</p>
    </section>
  {/if}

  <Disclosure summary="App details" open>
    <dl class="facts">
      <div>
        <dt>Made by</dt>
        <dd>{#if data.ownership.maker.username}<a href={`/@${data.ownership.maker.username}`}>{data.ownership.maker.name} <span class="muted">@{data.ownership.maker.username}</span></a>{:else}{data.ownership.maker.name}{/if}</dd>
      </div>
      <div>
        <dt>Runs at</dt>
        <dd><a href={data.ownership.standaloneUrl} target="_blank" rel="noopener">{data.ownership.standaloneUrl.startsWith('/') ? `shippie.app${data.ownership.standaloneUrl}` : new URL(data.ownership.standaloneUrl).host}</a></dd>
      </div>
      <div>
        <dt>Source</dt>
        <dd>{#if data.ownership.sourceRepo}<a href={data.ownership.sourceRepo} target="_blank" rel="noopener">View source</a>{:else}<span class="muted">Not published</span>{/if}</dd>
      </div>
      <div>
        <dt>License</dt>
        <dd>{data.ownership.license ?? 'Unlicensed'}{#if data.remixEnabled} · {data.ownership.remixAvailable ? 'remix allowed' : 'remix closed'}{/if}</dd>
      </div>
      {#if isRemix}
        <div>
          <dt>Remix of</dt>
          <dd>{#if data.ownership.lineage.parentApp}<a href={`/apps/${data.ownership.lineage.parentApp.slug}`}>{data.ownership.lineage.parentApp.name}</a>{:else}another Shippie app{/if}{#if data.ownership.lineage.parentVersion}<span class="muted"> · parent {data.ownership.lineage.parentVersion}</span>{/if}</dd>
        </div>
      {/if}
      {#if data.ownership.customDomains.length > 0}
        <div>
          <dt>Domains</dt>
          <dd class="domain-list">{#each data.ownership.customDomains as domain (domain.domain)}<a href={`https://${domain.domain}/`} target="_blank" rel="noopener">{domain.domain}{domain.isCanonical ? ' · canonical' : ''}</a>{/each}</dd>
        </div>
      {/if}
    </dl>
  </Disclosure>

  {#if data.signingTrust || data.trustCard || data.grantedPermissions.length > 0 || data.ownership.versions.length > 0 || data.connectionBadges.length > 0}
    <Disclosure summary="Trust & access">
      {#if checks}
        <p class="checked-line">{checks.badges[0] ?? 'Checked by Shippie'}{#if checks.connectDomains.length > 0}<span class="muted"> · {checks.connectDomains.length} declared {checks.connectDomains.length === 1 ? 'domain' : 'domains'}</span>{/if}</p>
      {/if}
      {#if data.signingTrust}
        <p class="checked-line"><strong>{data.signingTrust.label}</strong>: {data.signingTrust.summary}{#if data.signingTrust.packageHash}<span class="muted"> · v{data.signingTrust.version ?? 'current'} · {data.signingTrust.packageHash.slice(0, 26)}...</span>{:else}<span class="muted"> · first-party bundle</span>{/if}</p>
      {/if}
      {#if data.connectionBadges.length > 0}
        <div class="badge-row" aria-label="Connections">
          {#each data.connectionBadges as badge (badge.label)}
            <Chip kind="neutral">{badge.label}</Chip>
          {/each}
        </div>
      {/if}
      {#if data.trustCard}
        <dl class="facts">
          <div><dt>Data</dt><dd>{data.trustCard.dataLocation}</dd></div>
          <div><dt>Security</dt><dd>{securityLabel(data.trustCard.securityScore)} · {eligibilityLabel(data.trustCard.containerEligibility)}</dd></div>
          <div><dt>Proof</dt><dd>{data.trustCard.proofBadges.length > 0 ? data.trustCard.proofBadges.join(' · ') : 'No runtime proof badges yet'}</dd></div>
          <div><dt>Permissions</dt><dd>{data.grantedPermissions.length > 0 ? data.grantedPermissions.join(' · ') : 'No extra permissions declared'}</dd></div>
          <div>
            <dt>External connections</dt>
            <dd>{#if data.trustCard.externalDomains.length > 0}<span class="domain-list">{#each data.trustCard.externalDomains as domain (domain.domain)}<span>{domain.domain} · {domain.purpose}{domain.personalData ? ' · may involve personal data' : ''}</span>{/each}</span>{:else}None detected in the latest scan.{/if}</dd>
          </div>
        </dl>
      {/if}
      {#if data.ownership.versions.length > 0}
        <div class="version-list" aria-label="Recent versions">
          {#each data.ownership.versions as version (version.packageHash)}
            <a href={version.packageUrl}>v{version.version} · {version.channel} · {version.containerEligibility.replace('_', ' ')}</a>
          {/each}
        </div>
      {/if}
    </Disclosure>
  {/if}

  {#if data.changelog && data.changelog.entries.length > 0}
    <Disclosure summary="Latest changes">
      <p class="checked-line">{data.changelog.summary}</p>
      <ul class="changelog-entries">
        {#each data.changelog.entries as entry, i (i)}
          <li>{entry}</li>
        {/each}
      </ul>
    </Disclosure>
  {/if}

  {#if data.ratingSummary.count > 0}
    <section class="plain-section">
      <h2>Reviews</h2>
      <RatingsSummary summary={data.ratingSummary} latest={data.latestReviews} />
    </section>
  {/if}

  {#if data.isMaker}
    <Disclosure summary="Edit listing">
     <div class="owner-edit">
      {#if form?.profileOk}<p class="ok">Saved.</p>{/if}
      {#if form?.profileError}<p class="err">{form.profileError}</p>{/if}
      <form
        method="POST"
        action="?/saveProfile"
        use:enhance={() => {
          savingProfile = true;
          return async ({ update, result }) => {
            await update();
            savingProfile = false;
            if (result.type === 'success') {
              toast.push({ kind: 'success', message: 'Listing saved.' });
            }
          };
        }}
      >
        <label>
          Slug
          <input name="slug" value={data.app.slug} maxlength="63" required pattern={slugPattern} />
        </label>
        <label>
          Name
          <input name="name" value={data.app.name} maxlength="80" required />
        </label>
        <label>
          Tagline
          <input name="tagline" value={data.app.tagline ?? ''} maxlength="160" />
        </label>
        <label class="full">
          Description
          <textarea name="description" rows="4" maxlength="1000" placeholder="What does your app do? This appears on the app page.">{data.app.description ?? ''}</textarea>
        </label>
        <label>
          Category
          <input name="category" value={data.app.category} maxlength="48" required />
        </label>
        <label>
          Source repo
          <input name="sourceRepo" value={data.ownership.sourceRepo ?? ''} inputmode="url" />
        </label>
        <label>
          License
          <input name="license" value={data.ownership.license ?? ''} placeholder="MIT, AGPL-3.0, Apache-2.0" />
        </label>
        {#if data.remixEnabled}
          <label class="check-row">
            <input name="remixAllowed" type="checkbox" checked={data.ownership.remixAllowed} />
            Allow remixing when source and license are present
          </label>
        {/if}
        <button type="submit" disabled={savingProfile}>
          {savingProfile ? 'Saving' : 'Save listing'}
        </button>
      </form>
     </div>
    </Disclosure>

    <div class="maker-link">
      <Button href={`/maker/apps/${data.app.slug}`} variant="secondary">
        Open in Maker
      </Button>
    </div>
  {:else}
    <div class="report-row">
      <span>Something off?</span>
      <button type="button" class="report-link" onclick={() => (reportOpen = true)}>Report</button>
    </div>
  {/if}
</main>

<FeedbackSheet
  open={feedbackOpen}
  appName={data.app.name}
  appSlug={data.app.slug}
  onClose={() => (feedbackOpen = false)}
/>

<ReportSheet
  open={reportOpen}
  appName={data.app.name}
  appSlug={data.app.slug}
  onClose={() => (reportOpen = false)}
/>

<style>
  .app-page {
    width: min(900px, calc(100% - clamp(2rem, 7vw, 4.5rem)));
    margin: 0 auto;
    padding: clamp(1.25rem, 3vw, 2.25rem) 0 max(8rem, calc(7rem + env(safe-area-inset-bottom, 0px)));
    color: var(--text);
    display: grid;
    gap: clamp(1rem, 2vw, 1.35rem);
  }
  .app-page .back {
    width: fit-content;
    min-height: 36px;
    margin: 0;
    color: var(--text-light);
    text-decoration: none;
    font-size: var(--text-caption);
  }
  .app-page .back::before {
    content: '<';
    margin-right: 0.45rem;
    color: var(--sunset);
  }
  .app-sheet {
    display: grid;
    gap: clamp(1rem, 2.2vw, 1.35rem);
    padding: 0 0 clamp(1rem, 2.2vw, 1.35rem);
    border-bottom: 1px solid var(--line);
  }
  .identity-row {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    align-items: center;
    gap: clamp(0.9rem, 2vw, 1.25rem);
  }
  .identity-copy {
    min-width: 0;
  }
  .meta-line {
    margin: 0 0 0.35rem;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.45rem;
    color: var(--text-light);
    font-size: var(--text-caption);
  }
  .meta-line span:not(:last-child)::after {
    content: '/';
    margin-left: 0.45rem;
    color: color-mix(in srgb, var(--text-light) 55%, transparent);
  }
  .meta-line .archived-pill::after {
    content: '';
    margin: 0;
  }
  .archived-pill {
    min-height: 24px;
    display: inline-flex;
    align-items: center;
    padding: 0 0.55rem;
    border: 1px solid color-mix(in srgb, var(--sunset) 36%, var(--line));
    border-radius: var(--r-row, 11px);
    color: var(--sunset);
  }
  h1 {
    margin: 0;
    font-family: var(--font-heading);
    font-size: clamp(2.25rem, 7vw, 4.4rem);
    line-height: 0.94;
    letter-spacing: 0;
    overflow-wrap: anywhere;
  }
  .tagline {
    max-width: 58ch;
    margin: 0.45rem 0 0;
    color: var(--text-secondary);
    font-size: var(--text-body);
    line-height: 1.5;
  }
  .action-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.6rem 0.85rem;
  }
  /* Open is the single dominant action; the cluster stays quiet and matte. */
  .action-cluster {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.4rem;
  }
  .action-cluster :global(.local-actions.inline) {
    margin: 0;
  }
  .action-cluster :global(.local-actions.inline button) {
    min-height: 44px;
    padding: 0 0.95rem;
    border-radius: var(--sg-r-btn);
    font-size: var(--text-small);
  }
  /* Compact trust strip — the passport's at-a-glance credential row. */
  .trust-strip {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem 1.1rem;
  }
  .trust-item {
    display: inline-flex;
    align-items: center;
    gap: 0.45rem;
    color: var(--text-secondary);
    font-size: var(--text-small);
    line-height: 1.3;
    overflow-wrap: anywhere;
  }
  .credential-row {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
  }
  .archived-note {
    margin: 0;
    max-width: 62ch;
    color: var(--text-secondary);
    font-size: var(--text-small);
    line-height: 1.5;
  }
  .facts dt {
    color: var(--text-light);
    font-size: var(--text-caption);
    line-height: 1.3;
  }
  .plain-section {
    padding: 0;
  }
  .plain-section h2 {
    margin: 0 0 0.75rem;
    font-family: var(--font-heading);
    font-size: var(--text-subhead);
    letter-spacing: 0;
  }
  .plain-section p {
    margin: 0;
    max-width: 68ch;
    color: var(--text-secondary);
    font-size: var(--text-body);
    line-height: 1.65;
    white-space: pre-line;
  }
  .badge-row {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
    margin-bottom: 0.35rem;
  }
  .facts {
    margin: 0;
    display: grid;
  }
  .facts > div {
    display: grid;
    grid-template-columns: minmax(7rem, 0.28fr) minmax(0, 1fr);
    gap: clamp(0.65rem, 2vw, 1rem);
    align-items: baseline;
    padding: 0.65rem 0;
    border-bottom: 1px solid color-mix(in srgb, var(--line) 72%, transparent);
  }
  .facts > div:last-child {
    border-bottom: 0;
  }
  .facts dd {
    margin: 0;
    color: var(--text);
    font-size: var(--text-small);
    line-height: 1.5;
    overflow-wrap: anywhere;
  }
  .facts a,
  .version-list a {
    color: var(--sunset);
  }
  .muted {
    color: var(--text-light);
  }
  .checked-line {
    margin: 0.35rem 0 0.9rem;
    color: var(--text-secondary);
    font-size: var(--text-small);
    line-height: 1.55;
  }
  .checked-line strong {
    color: var(--text);
  }
  .domain-list,
  .version-list {
    display: grid;
    gap: 0.35rem;
  }
  .version-list {
    margin-top: 0.75rem;
    font-family: var(--font-mono);
    font-size: var(--text-caption);
  }
  .changelog-entries {
    margin: 0;
    padding: 0;
    list-style: none;
    color: var(--text-secondary);
    font-size: var(--text-small);
    line-height: 1.7;
  }
  .changelog-entries li::before {
    content: '- ';
  }
  .owner-edit form {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.85rem;
    margin-top: 0.75rem;
  }
  .owner-edit label {
    display: grid;
    gap: 0.35rem;
    color: var(--text-secondary);
    font-size: var(--text-small);
    font-weight: 700;
  }
  .owner-edit input,
  .owner-edit textarea {
    min-width: 0;
    border: 1px solid var(--border-light);
    background: var(--matte-fill);
    color: var(--text);
    padding: 0.7rem;
    font: inherit;
    border-radius: var(--r-row, 11px);
  }
  .owner-edit textarea {
    resize: vertical;
    line-height: 1.5;
  }
  .owner-edit .full,
  .owner-edit .check-row {
    grid-column: 1 / -1;
  }
  .owner-edit .check-row {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    font-weight: 500;
  }
  .owner-edit .check-row input {
    width: auto;
  }
  .owner-edit button {
    justify-self: start;
    min-height: var(--touch-min, 44px);
    border: 1px solid var(--sunset);
    border-radius: var(--sg-r-btn);
    background: var(--sunset);
    color: white;
    padding: 0.75rem 1rem;
    font-weight: 700;
    cursor: pointer;
  }
  .owner-edit button:disabled {
    opacity: 0.65;
    cursor: progress;
  }
  .report-row,
  .maker-link {
    display: flex;
    align-items: center;
    gap: 0.65rem;
    color: var(--text-light);
    font-size: var(--text-caption);
  }
  .report-link {
    min-height: 34px;
    display: inline-flex;
    align-items: center;
    padding: 0 0.85rem;
    border: 1px solid var(--line);
    border-radius: var(--sg-r-btn);
    background: var(--matte-fill);
    color: var(--text);
    font: inherit;
    font-size: var(--text-caption);
    cursor: pointer;
  }
  .report-link:hover {
    color: var(--sunset);
    border-color: var(--line-hi);
    background: var(--matte-fill-hover);
  }
  .ok {
    color: var(--sage-leaf) !important;
    margin-top: var(--space-sm) !important;
  }
  .err {
    color: var(--sunset) !important;
    margin-top: var(--space-sm) !important;
  }
  @media (max-width: 700px) {
    .app-page {
      width: min(100% - 2rem, 900px);
      padding-top: 1rem;
    }
    .identity-row,
    .facts > div {
      grid-template-columns: 1fr;
    }
    .owner-edit form {
      grid-template-columns: 1fr;
    }
  }
</style>
