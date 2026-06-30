<script lang="ts">
  import type { ActionData, PageData } from './$types';
  import KindBadge from '$lib/components/marketplace/KindBadge.svelte';
  import type { AppKind, AppKindProfile, PublicKindStatus } from '$lib/types/app-kind';
  import { pwaChecklist, pwaSurfaceLabel } from '$lib/types/pwa-readiness';
  import PageHeader from '$lib/components/ui/PageHeader.svelte';
  import Section from '$lib/components/ui/Section.svelte';
  import Field from '$lib/components/ui/Field.svelte';
  import Disclosure from '$lib/components/ui/Disclosure.svelte';
  import Button from '$lib/components/ui/Button.svelte';

  let { data, form }: { data: PageData; form: ActionData } = $props();

  const profile = $derived(data.kindProfile as AppKindProfile | null);
  const detected = $derived<AppKind | null>(profile?.detectedKind ?? null);
  const declared = $derived<AppKind | null>(profile?.declaredKind ?? null);
  const status = $derived<PublicKindStatus | null>(profile?.publicKindStatus ?? null);
  const conflict = $derived(profile && declared && declared !== detected ? { declared, detected } : null);
  const probesText = $derived((data.workflowProbes ?? []).join('\n'));
  const pwaReasons = $derived(data.app.currentPwaReadinessReasons ?? []);
  const pwaLabel = $derived(pwaSurfaceLabel(data.app.currentPwaReadiness, pwaReasons));
  const pwaItems = $derived(pwaChecklist(pwaReasons));
</script>

<script lang="ts" module>
  function buildFeedbackSnippet(): string {
    return `import { shippie } from '@shippie/sdk';

shippie.feedback.submit({
  type: 'idea',
  body: 'I would love...',
});`;
  }

  function buildHtmlSnippet(): string {
    return `<button id="shippie-feedback">Share feedback</button>
<script type="module">
  import { shippie } from 'https://cdn.shippie.app/sdk/v1.latest.js';
  document.getElementById('shippie-feedback')?.addEventListener('click', () => {
    shippie.feedback.open('idea');
  });
</` + `script>`;
  }
</script>

<svelte:head><title>Settings · {data.app.name}</title></svelte:head>

<PageHeader
  eyebrow="Maker"
  crumb={data.app.name}
  title="Settings"
/>

<div class="settings">
  <!-- SDK Setup -->
  <Section eyebrow="SDK setup">
    {#snippet children()}
      <p class="section-body-text">Use these snippets to send aggregate health signals into Maker.</p>
      <div class="snippet-grid">
        <Disclosure summary="Feedback widget" open>
          {#snippet children()}
            <pre class="code-block">{buildFeedbackSnippet()}</pre>
          {/snippet}
        </Disclosure>
        <Disclosure summary="Plain HTML feedback">
          {#snippet children()}
            <pre class="code-block">{buildHtmlSnippet()}</pre>
          {/snippet}
        </Disclosure>
        <Disclosure summary="Analytics event" open>
          {#snippet children()}
            <pre class="code-block">{`import { shippie } from '@shippie/sdk';

shippie.analytics.track('opened');`}</pre>
          {/snippet}
        </Disclosure>
      </div>
    {/snippet}
  </Section>

  <!-- Deploy history -->
  <Section eyebrow="Deploys">
    {#snippet action()}
      <a href={`/maker/apps/${data.app.slug}/enhancements`} class="section-link">Enhancements →</a>
    {/snippet}
    {#snippet children()}
      <p class="section-body-title">Recent deploy history</p>
      {#if data.deploys.length === 0}
        <p class="muted">No deploys yet.</p>
      {:else}
        <ul class="deploy-list">
          {#each data.deploys as d (d.id)}
            <li>
              <a href={`/maker/apps/${data.app.slug}/deploys/${d.id}`} class="deploy-ver">v{d.version}</a>
              <span class="deploy-status status-{d.status}">{d.status}</span>
              <span class="deploy-src">{d.sourceType}</span>
              <time datetime={d.completedAt ?? d.createdAt} class="deploy-time">{d.completedAt ?? d.createdAt}</time>
            </li>
          {/each}
        </ul>
      {/if}
    {/snippet}
  </Section>

  <!-- App Kind / Connection -->
  <Section eyebrow="App Kind">
    {#snippet children()}
      <p class="section-body-title">Connection status</p>
      {#if profile && detected}
        {#if detected === 'local'}
          <p class="muted">No external connections detected in the latest app profile.</p>
        {:else}
          <div class="kind-row">
            <KindBadge kind={detected} {status} />
          </div>
        {/if}
        {#if conflict}
          <p class="conflict-note">
            You declared this as <strong>{conflict.declared}</strong>, but Shippie detected
            <strong>{conflict.detected}</strong>.
          </p>
        {/if}
        {#if profile.reasons?.length}
          <Disclosure summary="Why this label?">
            {#snippet children()}
              <ul class="reasons-list">
                {#each profile.reasons as r}<li>{r}</li>{/each}
              </ul>
            {/snippet}
          </Disclosure>
        {/if}
        {#if profile.localization?.candidate}
          <p class="localize-note">
            <strong>Eligible to localize:</strong>
            {profile.localization.supportedTransforms.join(', ')}.
            <a href={`/maker/apps/${data.app.slug}/localize`} class="inline-link">Run Localize →</a>
          </p>
        {:else if profile.localization?.blockers?.length}
          <p class="muted">
            Localize blockers: {profile.localization.blockers.join(', ')}.
            <a href={`/maker/apps/${data.app.slug}/remix`} class="inline-link">Try Remix →</a>
          </p>
        {/if}

        <Disclosure summary="Workflow probes">
          {#snippet children()}
            <p class="hint">
              One path per line. The wrapper observes whether each probe completes while the user is offline.
            </p>
            <form method="POST" action="?/saveWorkflowProbes" class="probe-form">
              <Field>
                {#snippet children()}
                  <textarea
                    class="lumen-textarea"
                    name="probes"
                    rows="4"
                    placeholder="/recipes/new
/journal"
                    value={probesText}
                  ></textarea>
                {/snippet}
              </Field>
              <div class="form-actions">
                <Button type="submit" variant="primary" size="sm">Save probes</Button>
                {#if form?.probesOk}
                  <span class="success-msg">Saved {form.probesSaved} probe{form.probesSaved === 1 ? '' : 's'}.</span>
                {/if}
              </div>
            </form>
          {/snippet}
        </Disclosure>

        {#if status !== 'disputed'}
          <Disclosure summary="Dispute detection">
            {#snippet children()}
              <p class="hint">If you believe the detected kind is wrong, tell us why. Reviewed within 48 hours.</p>
              <form method="POST" action="?/disputeKind" class="probe-form">
                <Field>
                  {#snippet children()}
                    <textarea
                      class="lumen-textarea"
                      name="reason"
                      rows="3"
                      placeholder="Explain why this label is wrong (at least 10 chars)"
                    ></textarea>
                  {/snippet}
                </Field>
                <div class="form-actions">
                  <Button type="submit" variant="primary" size="sm">Submit dispute</Button>
                  {#if form?.disputeError}
                    <span class="error-msg">{form.disputeError}</span>
                  {/if}
                  {#if form?.disputeOk}
                    <span class="success-msg">Dispute filed.</span>
                  {/if}
                </div>
              </form>
            {/snippet}
          </Disclosure>
        {:else}
          <form method="POST" action="?/clearDispute" class="inline-form">
            <Button type="submit" variant="secondary" size="sm">Clear dispute</Button>
            {#if form?.clearOk}
              <span class="success-msg">Status reset.</span>
            {/if}
          </form>
        {/if}
      {:else}
        <p class="muted">No kind profile yet. Deploy a version to classify.</p>
      {/if}
    {/snippet}
  </Section>

  <!-- PWA Readiness -->
  <Section eyebrow="PWA readiness">
    {#snippet children()}
      <p class="section-body-title">{pwaLabel}</p>
      <ul class="checklist">
        {#each pwaItems as item (item.id)}
          <li class:item-ok={item.ok}>
            <span class="check-icon">{item.ok ? '✓' : '×'}</span>
            <div class="check-body">
              <strong>{item.label}</strong>
              <p class="check-detail">{item.detail}</p>
            </div>
          </li>
        {/each}
      </ul>
      {#if data.app.currentPwaReadiness !== 'confirmed'}
        <Disclosure summary="Upgrade checklist snippets">
          {#snippet children()}
            <pre class="code-block">{`<link rel="manifest" href="/manifest.webmanifest">
<meta name="theme-color" content="#14120F">
navigator.serviceWorker?.register('/sw.js')`}</pre>
          {/snippet}
        </Disclosure>
      {/if}
    {/snippet}
  </Section>

  <!-- Advanced -->
  <Section eyebrow="Advanced">
    {#snippet action()}
      <a href={`/maker/apps/${data.app.slug}/enhancements`} class="section-link">Open enhancements →</a>
    {/snippet}
    {#snippet children()}
	      <p class="section-body-title">Operations</p>
      <p class="muted">Kind disputes, PWA proof, workflow probes, and deploy history live here so Home stays focused.</p>
    {/snippet}
  </Section>
</div>

<style>
  .settings {
    display: grid;
    gap: var(--space-lg, 1.5rem);
    max-width: 980px;
    margin-top: 1.25rem;
  }

  .section-body-text {
    margin: 0 0 0.85rem;
    color: var(--lumen-tan);
    font-size: var(--text-small);
    line-height: 1.5;
  }

  .section-body-title {
    margin: 0 0 0.75rem;
    color: var(--lumen-cream);
    font-family: var(--lumen-serif);
    font-size: var(--text-subhead);
    font-weight: 400;
    letter-spacing: -0.012em;
    line-height: 1.3;
  }

  .section-link {
    font-family: var(--lumen-mono);
    font-size: var(--text-caption);
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--lumen-sunset);
    text-decoration: none;
  }

  .inline-link {
    color: var(--lumen-sunset);
    text-decoration: none;
    font-weight: 600;
    font-size: var(--text-small);
  }

  .muted {
    margin: 0;
    color: var(--lumen-tan);
    font-size: var(--text-small);
    line-height: 1.5;
  }

  .hint {
    margin: 0 0 0.5rem;
    color: var(--lumen-faint);
    font-size: var(--text-small);
    line-height: 1.5;
  }

  .snippet-grid {
    display: grid;
    gap: 0;
  }

  .code-block {
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    background: rgba(237, 228, 211, 0.04);
    border: 1px solid var(--lumen-rule);
    border-radius: var(--lumen-r-sm);
    padding: 0.75rem;
    font-family: var(--lumen-mono);
    font-size: var(--text-caption);
    color: var(--lumen-cream);
    margin: 0;
  }

  /* Deploy list */
  .deploy-list {
    list-style: none;
    padding: 0;
    margin: 0;
    display: grid;
    gap: 0;
  }

  .deploy-list li {
    display: grid;
    grid-template-columns: 72px auto auto minmax(0, 1fr);
    gap: 0.55rem;
    align-items: center;
    min-height: 42px;
    border-bottom: 1px solid var(--lumen-rule);
    font-size: var(--text-small);
  }

  .deploy-list li:last-child {
    border-bottom: none;
  }

  .deploy-ver,
  .deploy-status,
  .deploy-src,
  .deploy-time {
    font-family: var(--lumen-mono);
    font-size: var(--text-caption);
  }

  .deploy-ver {
    color: var(--lumen-sunset);
    text-decoration: none;
    font-weight: 600;
  }

  .deploy-status {
    padding: 2px 8px;
    border-radius: var(--lumen-r-sm);
    background: rgba(237, 228, 211, 0.05);
  }

  .status-success { background: rgba(46, 125, 91, 0.15); color: var(--success); }
  .status-failed { background: rgba(180, 63, 42, 0.15); color: var(--danger); }
  .status-building { background: rgba(232, 96, 60, 0.15); color: var(--danger-hover); }

  .deploy-src,
  .deploy-time {
    color: var(--lumen-tan);
  }

  .deploy-time {
    text-align: right;
  }

  /* Kind row */
  .kind-row {
    margin-bottom: 0.75rem;
  }

  .conflict-note {
    border-left: 3px solid var(--lumen-sunset);
    padding: 0.55rem 0.75rem;
    margin: 0.6rem 0;
    background: rgba(232, 96, 60, 0.08);
    font-size: var(--text-small);
    color: var(--lumen-cream);
    border-radius: 0 var(--lumen-r-sm) var(--lumen-r-sm) 0;
  }

  .localize-note {
    border-left: 3px solid var(--success, #2e7d5b);
    padding: 0.55rem 0.75rem;
    margin: 0.6rem 0;
    background: rgba(46, 125, 91, 0.1);
    font-size: var(--text-small);
    color: var(--lumen-cream);
    border-radius: 0 var(--lumen-r-sm) var(--lumen-r-sm) 0;
  }

  .reasons-list {
    list-style: disc;
    padding-left: 1.25rem;
    margin: 0;
    color: var(--lumen-tan);
    font-size: var(--text-small);
    display: grid;
    gap: 0.3rem;
  }

  /* Forms */
  .probe-form {
    display: grid;
    gap: 0.5rem;
    margin-top: 0.5rem;
  }

  .lumen-textarea {
    width: 100%;
    padding: 0.6rem 0.75rem;
    font-family: var(--lumen-mono);
    font-size: var(--text-small);
    color: var(--lumen-cream);
    background: rgba(237, 228, 211, 0.03);
    border: 1px solid var(--lumen-rule);
    border-radius: var(--lumen-r-md);
    box-shadow: inset 0 1px 0 rgba(0, 0, 0, 0.3);
    resize: vertical;
    box-sizing: border-box;
    outline: none;
    transition: border-color 0.2s var(--lumen-ease);
  }

  .lumen-textarea:focus {
    border-color: var(--lumen-sunset);
  }

  .form-actions {
    display: flex;
    align-items: center;
    gap: 0.75rem;
  }

  .inline-form {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    margin-top: 0.6rem;
  }

  .success-msg {
    font-size: var(--text-caption);
    color: var(--success);
  }

  .error-msg {
    font-size: var(--text-caption);
    color: var(--danger);
  }

  /* PWA Checklist */
  .checklist {
    list-style: none;
    padding: 0;
    margin: 0 0 0.75rem;
    display: grid;
    gap: 0;
  }

  .checklist li {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: 0.55rem;
    align-items: start;
    border-top: 1px solid var(--lumen-rule);
    padding: 0.65rem 0;
  }

  .checklist li:first-child {
    border-top: none;
  }

  .check-icon {
    font-family: var(--lumen-mono);
    font-size: var(--text-caption);
    color: var(--danger);
    padding-top: 0.1rem;
  }

  .item-ok .check-icon {
    color: var(--success);
  }

  .check-body strong {
    font-size: var(--text-small);
    color: var(--lumen-cream);
  }

  .check-detail {
    margin: 0.15rem 0 0;
    color: var(--lumen-tan);
    font-size: var(--text-caption);
    line-height: 1.4;
  }

  @media (max-width: 640px) {
    .deploy-list li {
      grid-template-columns: 58px auto 1fr;
    }

    .deploy-time {
      grid-column: 1 / -1;
      text-align: left;
    }
  }
</style>
