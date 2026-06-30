<script lang="ts">
  import type { PageData } from './$types';

  let { data }: { data: PageData } = $props();
</script>

<svelte:head>
  <title>Trust preview — Shippie internal</title>
  <meta name="robots" content="noindex,nofollow" />
</svelte:head>

<section class="wrap">
  <header>
    <h1>Trust preview</h1>
    <p>
      Stage B harness — per-scanner false-positive rate and promotion gate.
      Hidden from public navigation. Findings ship to the public app surface
      once a scanner stays in <code>ready</code> for two consecutive quarterly
      reviews.
    </p>
  </header>

  {#if data.rows.length === 0}
    <p>No dispositions recorded yet.</p>
  {:else}
    <table>
      <thead>
        <tr>
          <th>Scanner</th>
          <th>Total</th>
          <th>False positives</th>
          <th>Rate</th>
          <th>Promotion</th>
        </tr>
      </thead>
      <tbody>
        {#each data.rows as row (row.stat.scanner)}
          <tr class:ready={row.decision.ready}>
            <td>{row.stat.scanner}</td>
            <td>{row.stat.total}</td>
            <td>{row.stat.falsePositives}</td>
            <td>{(row.stat.rate * 100).toFixed(1)}%</td>
            <td>{row.decision.ready ? 'ready' : row.decision.reason}</td>
          </tr>
        {/each}
      </tbody>
    </table>
  {/if}
</section>

<style>
  .wrap {
    max-width: 720px;
    margin: 40px auto;
    padding: 0 var(--space-md, 16px);
    font-family: var(--font-body);
    color: var(--text);
  }
  header h1 {
    margin: 0 0 6px;
    font-family: var(--lumen-serif);
    font-size: var(--text-subhead);
    font-weight: 300;
    letter-spacing: -0.02em;
    color: var(--lumen-cream);
  }
  header p {
    margin: 0 0 var(--space-lg, 24px);
    color: var(--lumen-tan);
    font-size: var(--text-small);
    line-height: 1.5;
  }
  table {
    width: 100%;
    border-collapse: collapse;
    font-size: var(--text-small);
  }
  th,
  td {
    text-align: left;
    padding: 10px 12px;
    border-bottom: 1px solid var(--lumen-rule);
  }
  th {
    font-family: var(--lumen-mono);
    font-size: var(--text-caption);
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--lumen-faint);
  }
  tr.ready td {
    background: color-mix(in srgb, var(--success, var(--lumen-tan)) 8%, transparent);
  }
  code {
    font-family: var(--lumen-mono);
    font-size: 0.92em;
    background: var(--surface);
    padding: 1px 6px;
    border: 1px solid var(--lumen-rule);
  }
</style>
