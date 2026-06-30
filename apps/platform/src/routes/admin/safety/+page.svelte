<script lang="ts">
  import type { PageData } from './$types';
  import type { SafetySignal } from '$server/safety/aggregate';

  let { data }: { data: PageData } = $props();

  const number = new Intl.NumberFormat('en');

  const tiles = $derived([
    { label: 'Open drop reports', value: data.summary.openDropReports, href: '/admin/moderation?tab=drop-reports' },
    { label: 'Open app reports', value: data.summary.openAppReports, href: '/admin/moderation?tab=app-reports' },
    { label: 'Open feedback', value: data.summary.openFeedback, href: '/admin/moderation?tab=feedback' },
    { label: 'Scan-blocked drops', value: data.summary.scanBlockedDrops, href: '/admin/drops' },
    { label: 'Suspended drops', value: data.summary.suspendedDrops, href: '/admin/drops' },
    { label: 'Suspended apps', value: data.summary.suspendedApps, href: '/admin/moderation?tab=app-reports' },
    { label: 'Archived apps', value: data.summary.archivedApps, href: '/admin' },
    { label: 'CSP violations · 24h', value: data.summary.cspViolations24h, href: null },
    { label: 'CSP violations · 7d', value: data.summary.cspViolations7d, href: null },
  ]);

  const TYPE_LABEL: Record<SafetySignal['type'], string> = {
    drop_report: 'Drop report',
    app_report: 'App report',
    feedback: 'Feedback flag',
    scan_block: 'Scan blocked',
    drop_suspended: 'Drop suspended',
    app_suspended: 'App suspended',
    csp_violation: 'CSP violation',
  };

  function drillHref(s: SafetySignal): string | null {
    switch (s.type) {
      case 'drop_report':
        return '/admin/moderation?tab=drop-reports';
      case 'scan_block':
      case 'drop_suspended':
        return `/admin/drops?focus=${encodeURIComponent(s.subjectId ?? s.refId)}`;
      case 'csp_violation':
        return s.subjectId ? `/admin/drops?focus=${encodeURIComponent(s.subjectId)}` : null;
      case 'app_report':
      case 'app_suspended':
        return '/admin/moderation?tab=app-reports';
      case 'feedback':
        return '/admin/moderation?tab=feedback';
      default:
        return null;
    }
  }
</script>

<svelte:head><title>Safety · Admin</title></svelte:head>

<header>
  <p>Admin</p>
  <h1>Safety</h1>
  <span>All abuse signals, one view</span>
</header>

{#if data.unavailable}
  <p class="notice">{data.unavailable}</p>
{/if}

<p class="boundary">
  Metadata only. Shippie sees that a drop was reported or that a CSP rule fired —
  it cannot read drop contents. Sealed drops are unreadable; shareable drop bodies
  stay in storage, never on this dashboard.
</p>

<section class="tiles" aria-label="Safety summary">
  {#each tiles as tile (tile.label)}
    {#if tile.href}
      <a class="tile" href={tile.href}>
        <span class="value" class:hot={tile.value > 0}>{number.format(tile.value)}</span>
        <span class="label">{tile.label}</span>
      </a>
    {:else}
      <div class="tile">
        <span class="value" class:hot={tile.value > 0}>{number.format(tile.value)}</span>
        <span class="label">{tile.label}</span>
      </div>
    {/if}
  {/each}
</section>

<section aria-label="Recent signals">
  <div class="section-heading">
    <p>Recent signals</p>
    <h2>{number.format(data.signals.length)} event{data.signals.length === 1 ? '' : 's'}</h2>
  </div>
  <div class="table-wrap">
    <table>
      <thead>
        <tr>
          <th>Type</th>
          <th>Reference</th>
          <th>Reason / directive</th>
          <th>When</th>
          <th>Review</th>
        </tr>
      </thead>
      <tbody>
        {#each data.signals as signal (signal.type + ':' + signal.refId)}
          <tr>
            <td><span class="type type-{signal.type}">{TYPE_LABEL[signal.type]}</span></td>
            <td><code>{signal.subjectId ?? signal.refId}</code></td>
            <td>{signal.reason ?? '—'}</td>
            <td><time>{signal.when}</time></td>
            <td>
              {#if drillHref(signal)}
                <a class="drill" href={drillHref(signal)}>Open →</a>
              {:else}
                <span class="muted">—</span>
              {/if}
            </td>
          </tr>
        {/each}
        {#if data.signals.length === 0}
          <tr><td colspan="5" class="empty">No active safety signals.</td></tr>
        {/if}
      </tbody>
    </table>
  </div>
</section>

<style>
  header { display: flex; gap: 1rem; align-items: end; margin-bottom: 1.25rem; }
  header p, header span { margin: 0; color: var(--text-secondary); font-family: var(--font-mono); font-size: var(--text-caption); }
  h1 { margin: 0; font-size: var(--text-title); }
  .notice { border: 1px solid var(--sunset); color: var(--sunset); padding: 0.6rem 0.8rem; }
  .boundary {
    border: 1px solid var(--border-light); color: var(--text-secondary);
    padding: 0.7rem 0.85rem; max-width: 76ch; margin: 0 0 1.5rem;
    font-size: var(--text-small); line-height: 1.5;
  }
  .tiles {
    display: grid; grid-template-columns: repeat(auto-fill, minmax(160px, 1fr));
    gap: 0; border: 1px solid var(--border-light); margin-bottom: 2rem;
  }
  .tile {
    display: flex; flex-direction: column; gap: 0.35rem; padding: 1rem 1.1rem;
    border-right: 1px solid var(--border-light); border-bottom: 1px solid var(--border-light);
    text-decoration: none; color: inherit; background: transparent;
  }
  a.tile:hover { background: rgba(255,255,255,0.04); }
  .tile .value { font-size: var(--text-heading); font-variant-numeric: tabular-nums; color: var(--text); }
  .tile .value.hot { color: var(--sunset); }
  .tile .label { font-family: var(--font-mono); font-size: var(--text-caption); text-transform: uppercase; color: var(--text-secondary); }
  .section-heading { margin-bottom: 0.75rem; }
  .section-heading p { margin: 0; font-family: var(--font-mono); font-size: var(--text-caption); text-transform: uppercase; color: var(--text-secondary); }
  .section-heading h2 { margin: 0.1rem 0 0; font-size: var(--text-subtitle, var(--text-title)); }
  .table-wrap { overflow-x: auto; border-top: 1px solid var(--border-light); }
  table { width: 100%; border-collapse: collapse; font-size: var(--text-small); }
  th, td { text-align: left; padding: 0.6rem 0.75rem; border-bottom: 1px solid var(--border-light); vertical-align: top; }
  th { font-family: var(--font-mono); font-size: var(--text-caption); text-transform: uppercase; color: var(--text-secondary); font-weight: 400; }
  td code { font-family: var(--font-mono); font-size: var(--text-caption); color: var(--text); }
  time { font-family: var(--font-mono); font-size: var(--text-caption); color: var(--text-light); }
  .type { border: 1px solid var(--border-light); padding: 2px 7px; font-family: var(--font-mono); font-size: var(--text-caption); text-transform: uppercase; white-space: nowrap; }
  .type-csp_violation, .type-scan_block { border-color: var(--sunset); color: var(--sunset); }
  .type-drop_report, .type-app_report, .type-feedback { border-color: rgba(232,197,71,0.38); color: var(--marigold); }
  .drill { color: var(--sunset); text-decoration: none; font-family: var(--font-mono); font-size: var(--text-caption); }
  .drill:hover { text-decoration: underline; }
  .muted { color: var(--text-light); }
  .empty { color: var(--text-secondary); text-align: center; padding: 2rem 0; }
</style>
