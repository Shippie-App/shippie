<script lang="ts">
  import type { PageProps } from './$types';
  import PageHeader from '$lib/components/ui/PageHeader.svelte';
  import Section from '$lib/components/ui/Section.svelte';
  import Button from '$lib/components/ui/Button.svelte';
  import EmptyState from '$lib/components/ui/EmptyState.svelte';

  let { data }: PageProps = $props();
  const deploy = $derived(data.deploy);
  const report = $derived(data.report);
  const events = $derived(data.events ?? []);
  const frameworkEvent = $derived(events.find((event) => event.type === 'framework_detected'));
  const routeEvent = $derived(events.find((event) => event.type === 'route_mode_detected'));
  const assetFixes = $derived(events.filter((event) => event.type === 'asset_fixed'));
  const remixSpec = $derived(report?.remixSpec);
  const connectionGuard = $derived(report?.connectionGuard);

  function gradeColor(grade: string | undefined): string {
    if (!grade) return 'var(--text-light)';
    if (grade === 'A+' || grade === 'A') return 'var(--sg-pale-sage)';
    if (grade === 'B') return 'var(--sg-pale-sage)';
    if (grade === 'C') return 'var(--lumen-marigold)';
    return 'var(--sg-rust)'; // F
  }

  function scoreColor(score: number | undefined): string {
    if (score === undefined) return 'var(--text-light)';
    if (score >= 90) return 'var(--sg-pale-sage)';
    if (score >= 70) return 'var(--sg-pale-sage)';
    if (score >= 50) return 'var(--lumen-marigold)';
    return 'var(--sg-rust)';
  }

  function kindBadge(kind: string): string {
    if (kind === 'local') return 'Runs locally';
    if (kind === 'connected') return 'Connected';
    if (kind === 'cloud') return 'Cloud-dependent';
    return kind;
  }

  function eventTitle(event: (typeof events)[number]): string {
    switch (event.type) {
      case 'deploy_received':
        return 'Bundle received';
      case 'framework_detected':
        return 'Framework detected';
      case 'route_mode_detected':
        return 'Routing classified';
      case 'asset_fixed':
        return 'Asset path recovered';
      case 'essentials_injected':
        return 'Essentials injected';
      case 'security_scan_started':
        return 'Security scan started';
      case 'security_scan_finished':
        return 'Security scan finished';
      case 'privacy_audit_finished':
        return 'Privacy audit finished';
      case 'kind_classified':
        return 'App kind classified';
      case 'upload_started':
        return 'Upload started';
      case 'upload_finished':
        return 'Upload finished';
      case 'health_check_finished':
        return 'Health check finished';
      case 'deploy_live':
        return 'Deploy live';
      case 'deploy_failed':
        return 'Deploy failed';
      case 'secret_detected':
        return 'Secret detected';
      default:
        return (event as { type: string }).type;
    }
  }

  function eventDetail(event: (typeof events)[number]): string {
    switch (event.type) {
      case 'deploy_received':
        return `${event.files} files · ${formatBytes(event.bytes)}`;
      case 'framework_detected':
        return `${event.framework} · ${event.indexPath}`;
      case 'route_mode_detected':
        return `${event.mode.toUpperCase()} · ${Math.round(event.confidence * 100)}%`;
      case 'asset_fixed':
        return `${event.before} → ${event.after}`;
      case 'essentials_injected':
        return event.injected.join(', ');
      case 'security_scan_started':
        return `${event.filesToScan} files`;
      case 'security_scan_finished':
        return `${event.blocks} block · ${event.warns} warn · ${event.infos} info`;
      case 'privacy_audit_finished':
        return `${event.trackers} tracker · ${event.feature} feature · ${event.cdn} cdn · ${event.unknown} unknown`;
      case 'kind_classified':
        return `${kindBadge(event.publicKind)} · ${Math.round(event.confidence * 100)}%`;
      case 'upload_started':
      case 'upload_finished':
        return `${event.files} files · ${formatBytes(event.bytes)}`;
      case 'health_check_finished':
        return event.passed
          ? `${event.warnings} warn · ${event.failures} fail`
          : `blocked · ${event.failures} fail`;
      case 'deploy_live':
        return `${event.liveUrl} · ${(event.durationMs / 1000).toFixed(1)}s`;
      case 'deploy_failed':
        return `${event.step}: ${event.reason}`;
      case 'secret_detected':
        return `${event.severity}: ${event.rule} · ${event.location}`;
      default:
        return '';
    }
  }

  function formatBytes(bytes: number): string {
    if (bytes < 1024) return `${bytes}B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)}KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)}MB`;
  }
</script>

<svelte:head>
  <title>Deploy v{deploy.version} — Shippie</title>
</svelte:head>

<div class="page">
  <Button variant="ghost" href={`/maker/apps/${data.app.slug}`}>Back to Apps</Button>

  <PageHeader
    eyebrow="Maker"
    crumb={data.app.slug}
    title="Deploy v{deploy.version}"
  >
    {#snippet actions()}
      <span class="status status-{deploy.status}">{deploy.status}</span>
    {/snippet}
  </PageHeader>

  <p class="meta">
    {deploy.sourceType} · {new Date(deploy.createdAt).toLocaleString()}
    {#if deploy.durationMs}· {(deploy.durationMs / 1000).toFixed(1)}s{/if}
    {#if deploy.commitSha}· <code>{deploy.commitSha.slice(0, 7)}</code>{/if}
  </p>

  {#if !report}
    <EmptyState
      title="No deploy report"
      body="No deploy report for this version. Older deploys (pre-Phase 2) shipped without a report — re-deploy to see security, privacy, and kind detail."
    />
  {:else}
    <section class="grid">
      <div class="card score">
        <h3>Security</h3>
        <div class="big-number" style="color: {scoreColor(report.security.score?.value)}">
          {report.security.score?.value ?? '—'}<span class="small">/100</span>
        </div>
        <p class="sub">
          {report.security.blocks} block · {report.security.warns} warn · {report.security.infos} info
        </p>
        <p class="caveat">Internal score — not surfaced to users yet.</p>
      </div>

      <div class="card grade">
        <h3>Privacy</h3>
        <div class="big-number" style="color: {gradeColor(report.privacy.grade?.grade)}">
          {report.privacy.grade?.grade ?? '—'}
        </div>
        <p class="sub">{report.privacy.grade?.reason ?? ''}</p>
        <p class="caveat">Internal grade — not surfaced to users yet.</p>
      </div>

      <div class="card kind">
        <h3>Kind</h3>
        <div class="badge">{kindBadge(report.kind.public)}</div>
        <p class="sub">
          confidence {Math.round((report.kind.confidence ?? 0) * 100)}% · status {report.kind.publicStatus}
        </p>
        {#if report.kind.reasons.length}
          <ul class="reasons">
            {#each report.kind.reasons.slice(0, 3) as reason}
              <li>{reason}</li>
            {/each}
          </ul>
        {/if}
      </div>
    </section>

    <Section eyebrow="Deploy Intelligence">
      {#snippet action()}
        <span class="pill">critical path</span>
      {/snippet}
      <div class="truth-grid">
        <div>
          <span class="label">Framework</span>
          <strong>{frameworkEvent?.framework ?? 'Unknown'}</strong>
          {#if frameworkEvent?.indexPath}
            <p>{frameworkEvent.indexPath}</p>
          {/if}
        </div>
        <div>
          <span class="label">Routing</span>
          <strong>{report.routing?.mode?.toUpperCase() ?? routeEvent?.mode?.toUpperCase() ?? 'Unknown'}</strong>
          <p>
            {#if report.routing?.confidence !== undefined}
              {Math.round(report.routing.confidence * 100)}% confidence
            {:else if routeEvent?.confidence !== undefined}
              {Math.round(routeEvent.confidence * 100)}% confidence
            {:else}
              Awaiting route probe
            {/if}
          </p>
        </div>
        <div>
          <span class="label">Recovered Assets</span>
          <strong>{assetFixes.length}</strong>
          <p>{assetFixes.length === 1 ? 'path fixed' : 'paths fixed'}</p>
        </div>
      </div>
      {#if report.routing?.reasons?.length || routeEvent?.reasons?.length}
        <ul class="reasons route-reasons">
          {#each (report.routing?.reasons ?? routeEvent?.reasons ?? []).slice(0, 3) as reason}
            <li>{reason}</li>
          {/each}
        </ul>
      {/if}
      {#if assetFixes.length}
        <div class="fixes">
          {#each assetFixes.slice(0, 8) as fix}
            <div class="fix-row">
              <code>{fix.file}</code>
              <span>{fix.before}</span>
              <span aria-hidden="true">→</span>
              <strong>{fix.after}</strong>
            </div>
          {/each}
          {#if assetFixes.length > 8}
            <p class="caveat">Showing 8 of {assetFixes.length} recovered asset paths.</p>
          {/if}
        </div>
      {/if}
    </Section>

    {#if remixSpec}
      <Section eyebrow="Remix Plan">
        {#snippet action()}
          <span class="pill">intent capture</span>
        {/snippet}
        <div class="truth-grid">
          <div>
            <span class="label">Routes</span>
            <strong>{remixSpec.routes.length}</strong>
            <p>{remixSpec.routes.slice(0, 3).map((route) => route.path).join(', ') || 'Needs maker notes'}</p>
          </div>
          <div>
            <span class="label">Data</span>
            <strong>{remixSpec.schema.length}</strong>
            <p>{remixSpec.schema.slice(0, 3).map((table) => table.name).join(', ') || 'No entities detected'}</p>
          </div>
          <div>
            <span class="label">Forms</span>
            <strong>{remixSpec.forms.length}</strong>
            <p>{remixSpec.forms.slice(0, 2).map((form) => form.inputs.join(', ')).join(' · ') || 'No forms detected'}</p>
          </div>
          <div>
            <span class="label">APIs</span>
            <strong>{remixSpec.externalApis.length}</strong>
            <p>{remixSpec.externalApis.slice(0, 3).map((api) => api.host).join(', ') || 'No external APIs'}</p>
          </div>
        </div>
        {#if remixSpec.detectedStack.length}
          <p class="caveat">Stack hints: {remixSpec.detectedStack.join(', ')}</p>
        {/if}
        {#if remixSpec.openQuestions.length}
          <ul class="reasons route-reasons">
            {#each remixSpec.openQuestions.slice(0, 3) as question}
              <li>{question}</li>
            {/each}
          </ul>
        {/if}
      </Section>
    {/if}

    {#if report.security.score?.deductions.length}
      <Section eyebrow="Why This Score?">
        <ul class="deductions">
          {#each report.security.score.deductions as deduction}
            <li>
              <span class="delta">{deduction.delta}</span>
              <span class="rule">{deduction.rule}</span>
              <span class="reason">{deduction.reason}</span>
              <span class="count">×{deduction.count}</span>
            </li>
          {/each}
        </ul>
      </Section>
    {/if}

    {#if report.security.findings.length}
      <Section eyebrow="Security Findings ({report.security.findings.length})">
        <ul class="findings">
          {#each report.security.findings.slice(0, 30) as finding}
            <li class="finding finding-{finding.severity}">
              <div class="finding-head">
                <span class="severity">{finding.severity}</span>
                <span class="rule">{finding.rule}</span>
                <span class="location">{finding.location}</span>
              </div>
              <p class="reason">{finding.reason}</p>
              {#if finding.snippet}
                <code>{finding.snippet}</code>
              {/if}
            </li>
          {/each}
        </ul>
      </Section>
    {/if}

    {#if connectionGuard}
      <Section eyebrow="Connection Guard">
        {#snippet action()}
          <span class="pill">
            {connectionGuard.blocks} block · {connectionGuard.warns} warn · {connectionGuard.connections.length} host{connectionGuard.connections.length === 1 ? '' : 's'}
          </span>
        {/snippet}
        <p class="sub">{connectionGuard.summary}</p>
        {#if connectionGuard.connections.length}
          <table class="connection-table">
            <thead>
              <tr>
                <th>Host</th>
                <th>Risk</th>
                <th>Purpose</th>
                <th>Destinations</th>
                <th>Data</th>
              </tr>
            </thead>
            <tbody>
              {#each connectionGuard.connections as connection}
                <tr class="risk-{connection.risk}">
                  <td><code>{connection.host}</code></td>
                  <td>{connection.risk}</td>
                  <td>{connection.purpose}</td>
                  <td>{connection.destinations.join(', ')}</td>
                  <td>{connection.data.join(', ') || 'none detected'}</td>
                </tr>
              {/each}
            </tbody>
          </table>
        {/if}
        {#if connectionGuard.findings.length}
          <ul class="findings connection-findings">
            {#each connectionGuard.findings.slice(0, 12) as finding}
              <li class="finding finding-{finding.severity}">
                <div class="finding-head">
                  <span class="severity">{finding.severity}</span>
                  <span class="rule">{finding.id}</span>
                  <span class="location">{finding.location}</span>
                </div>
                <p class="reason">{finding.detail}</p>
              </li>
            {/each}
          </ul>
        {/if}
      </Section>
    {/if}

    {#if report.privacy.domains.length}
      <Section eyebrow="Outbound Domains ({report.privacy.domains.length})">
        <table>
          <thead>
            <tr>
              <th>Host</th>
              <th>Category</th>
              <th>Files</th>
              <th>Why</th>
            </tr>
          </thead>
          <tbody>
            {#each report.privacy.domains as domain}
              <tr class="domain-{domain.category}">
                <td><code>{domain.host}</code></td>
                <td>{domain.category}</td>
                <td>{domain.occurrences}</td>
                <td class="reason">{domain.reason}</td>
              </tr>
            {/each}
          </tbody>
        </table>
      </Section>
    {/if}

    {#if report.steps.length}
      <Section eyebrow="Pipeline Steps">
        <ul class="steps">
          {#each report.steps as step}
            <li class="step step-{step.status}">
              <span class="step-status">{step.status}</span>
              <span class="step-title">{step.title}</span>
              <span class="step-elapsed">{(step.finishedAtMs / 1000).toFixed(2)}s</span>
              {#if step.notes && step.notes.length}
                <ul class="step-notes">
                  {#each step.notes as note}<li>{note}</li>{/each}
                </ul>
              {/if}
            </li>
          {/each}
        </ul>
        {#if data.hasStream}
          <p class="stream-link">
            Live stream: <code>GET /api/deploy/{deploy.id}/stream</code>
          </p>
        {/if}
      </Section>
    {/if}

    {#if events.length}
      <Section eyebrow="Deploy Stream">
        {#snippet action()}
          <span class="pill">{events.length} events</span>
        {/snippet}
        <ol class="event-stream">
          {#each events.slice(0, 40) as event}
            <li class="event event-{event.type}">
              <span class="event-time">{(event.elapsedMs / 1000).toFixed(2)}s</span>
              <div>
                <strong>{eventTitle(event)}</strong>
                <p>{eventDetail(event)}</p>
              </div>
            </li>
          {/each}
        </ol>
      </Section>
    {/if}
  {/if}
</div>

<style>
  .page {
    max-width: 1100px;
    margin: 0 auto;
    padding: var(--space-lg);
    display: flex;
    flex-direction: column;
    gap: var(--space-lg);
  }
  .status {
    font-size: var(--text-caption);
    text-transform: uppercase;
    letter-spacing: 0.05em;
    padding: 0.2rem 0.5rem;
    border-radius: var(--sg-r-md);
    background: var(--surface-alt);
  }
  .status-success { background: rgba(61, 139, 92, 0.15); color: var(--success-hover); }
  .status-failed  { background: rgba(200, 75, 75, 0.15); color: var(--danger-soft); }
  .meta {
    color: var(--text-light);
    font-size: var(--text-body);
    margin: 0;
  }
  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
    gap: 1rem;
  }
  .card {
    background: var(--surface);
    border: 1px solid var(--border-light);
    border-radius: var(--sg-r-md);
    padding: 1.25rem;
  }
  .card h3 {
    margin: 0 0 0.5rem 0;
    font-size: var(--text-body);
    color: var(--text-secondary);
  }
  .pill {
    font-size: var(--text-caption);
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: var(--text-light);
    border: 1px solid var(--border-light);
    border-radius: var(--sg-r-md);
    padding: 0.2rem 0.5rem;
  }
  .truth-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
    gap: 0.75rem;
  }
  .truth-grid > div {
    background: var(--surface-alt);
    border: 1px solid var(--border-light);
    border-radius: var(--sg-r-md);
    padding: 0.85rem;
  }
  .truth-grid .label {
    display: block;
    margin-bottom: 0.35rem;
    color: var(--text-light);
    font-size: var(--text-caption);
    text-transform: uppercase;
    letter-spacing: 0.08em;
  }
  .truth-grid strong {
    display: block;
    font-size: var(--text-body);
  }
  .truth-grid p {
    margin: 0.3rem 0 0;
    color: var(--text-light);
    font-size: var(--text-small);
  }
  .route-reasons {
    margin-top: 1rem;
  }
  .fixes {
    margin-top: 1rem;
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
  }
  .fix-row {
    display: grid;
    grid-template-columns: minmax(120px, 0.9fr) minmax(120px, 1fr) auto minmax(120px, 1fr);
    gap: 0.55rem;
    align-items: center;
    padding: 0.45rem 0.55rem;
    border-radius: var(--sg-r-md);
    background: rgba(61, 139, 92, 0.05);
    font-size: var(--text-small);
  }
  .fix-row code,
  .fix-row span,
  .fix-row strong {
    overflow-wrap: anywhere;
  }
  .fix-row code {
    color: var(--text-light);
    font-size: var(--text-small);
  }
  .fix-row strong {
    color: var(--success-hover);
    font-weight: 500;
  }
  .big-number {
    font-size: var(--text-display);
    font-weight: 600;
    line-height: 1;
    font-family: var(--font-heading);
  }
  .big-number .small {
    font-size: var(--text-subhead);
    color: var(--text-light);
  }
  .sub {
    margin: 0.5rem 0 0 0;
    font-size: var(--text-body);
    color: var(--text-secondary);
  }
  .caveat {
    margin: 0.75rem 0 0 0;
    font-size: var(--text-small);
    color: var(--text-light);
    font-style: italic;
  }
  .badge {
    display: inline-block;
    padding: 0.4rem 0.75rem;
    border-radius: var(--sg-r-md);
    background: var(--surface-alt);
    font-size: var(--text-body);
    font-weight: 500;
    margin-top: 0.25rem;
  }
  .reasons {
    margin: 0.75rem 0 0 0;
    padding-left: 1rem;
    font-size: var(--text-small);
    color: var(--text-light);
  }
  .deductions {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }
  .deductions li {
    display: grid;
    grid-template-columns: 60px 200px 1fr 60px;
    gap: 0.75rem;
    align-items: center;
    padding: 0.5rem 0;
    border-bottom: 1px solid var(--border-light);
    font-size: var(--text-body);
  }
  .deductions .delta { color: var(--danger-soft); font-weight: 600; }
  .deductions .rule { color: var(--text-secondary); font-family: var(--font-mono); }
  .deductions .count { text-align: right; color: var(--text-light); }
  .findings {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }
  .finding {
    border-left: 3px solid var(--border-light);
    padding: 0.5rem 0.75rem;
  }
  .finding-block { border-color: var(--danger-soft); }
  .finding-warn  { border-color: var(--warning); }
  .finding-info  { border-color: var(--text-light); }
  .finding-head {
    display: flex;
    gap: 0.75rem;
    align-items: center;
    font-size: var(--text-small);
  }
  .finding-head .severity {
    text-transform: uppercase;
    font-weight: 600;
    font-size: var(--text-caption);
  }
  .finding-head .rule { color: var(--text-secondary); font-family: var(--font-mono); }
  .finding-head .location { color: var(--text-light); margin-left: auto; font-family: var(--font-mono); font-size: var(--text-small); }
  .finding .reason { margin: 0.25rem 0; font-size: var(--text-body); }
  .finding code {
    display: inline-block;
    background: var(--surface-alt);
    padding: 0.15rem 0.4rem;
    border-radius: var(--sg-r-md);
    font-size: var(--text-small);
  }
  table {
    width: 100%;
    border-collapse: collapse;
    font-size: var(--text-body);
  }
  th, td {
    padding: 0.5rem 0.75rem;
    border-bottom: 1px solid var(--border-light);
    text-align: left;
  }
  th {
    color: var(--text-secondary);
    font-weight: 500;
    font-size: var(--text-small);
    text-transform: uppercase;
    letter-spacing: 0.05em;
  }
  .domain-tracker { background: rgba(200, 75, 75, 0.05); }
  .domain-unknown { background: rgba(232, 165, 71, 0.05); }
  .risk-high { background: rgba(200, 75, 75, 0.05); }
  .risk-medium { background: rgba(232, 165, 71, 0.05); }
  .risk-low { background: rgba(61, 139, 92, 0.05); }
  .connection-table td {
    vertical-align: top;
  }
  .connection-findings {
    margin-top: 1rem;
  }
  td.reason { color: var(--text-light); font-size: var(--text-small); }
  .steps {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
  }
  .step {
    display: grid;
    grid-template-columns: 60px 1fr auto;
    gap: 0.75rem;
    align-items: baseline;
    padding: 0.4rem 0.5rem;
    border-radius: var(--sg-r-md);
    font-size: var(--text-body);
  }
  .step-ok      { background: rgba(61, 139, 92, 0.05); }
  .step-warn    { background: rgba(232, 165, 71, 0.05); }
  .step-block   { background: rgba(200, 75, 75, 0.05); }
  .step-skipped { background: var(--surface-alt); }
  .step-status {
    font-size: var(--text-caption);
    text-transform: uppercase;
    color: var(--text-light);
  }
  .step-elapsed {
    font-family: var(--font-mono);
    font-size: var(--text-small);
    color: var(--text-light);
  }
  .step-notes {
    grid-column: 2 / -1;
    margin: 0.25rem 0 0 0;
    padding-left: 1rem;
    font-size: var(--text-small);
    color: var(--text-light);
  }
  .stream-link {
    margin-top: 1rem;
    font-size: var(--text-small);
    color: var(--text-light);
  }
  .event-stream {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }
  .event {
    display: grid;
    grid-template-columns: 64px 1fr;
    gap: 0.75rem;
    padding: 0.55rem 0.65rem;
    border: 1px solid var(--border-light);
    border-radius: var(--sg-r-md);
    background: var(--surface-alt);
  }
  .event-time {
    color: var(--text-light);
    font-family: var(--font-mono);
    font-size: var(--text-small);
  }
  .event strong {
    display: block;
    font-size: var(--text-body);
  }
  .event p {
    margin: 0.2rem 0 0;
    color: var(--text-light);
    font-size: var(--text-small);
    overflow-wrap: anywhere;
  }
  .event-asset_fixed,
  .event-deploy_live {
    border-color: rgba(61, 139, 92, 0.25);
    background: rgba(61, 139, 92, 0.05);
  }
  .event-secret_detected,
  .event-deploy_failed {
    border-color: rgba(200, 75, 75, 0.25);
    background: rgba(200, 75, 75, 0.05);
  }
</style>
