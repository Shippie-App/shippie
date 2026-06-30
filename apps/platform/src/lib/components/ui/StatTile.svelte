<script lang="ts">
  import Sparkline from './Sparkline.svelte';

  type Accent = 'sage' | 'sunset' | 'marigold' | 'rust' | 'cream';

  interface Props {
    label: string;
    value: string;
    unit?: string;
    delta?: string;
    deltaUp?: boolean;
    accent?: Accent;
    values?: number[];
  }

  let {
    label,
    value,
    unit,
    delta,
    deltaUp = true,
    accent = 'sage',
    values,
  }: Props = $props();

  const accentToken: Record<Accent, string> = {
    sage:     'var(--lumen-sage)',
    sunset:   'var(--lumen-sunset)',
    marigold: 'var(--lumen-marigold)',
    rust:     'var(--lumen-rust)',
    cream:    'var(--lumen-cream)',
  };

  const valueColor = $derived(accentToken[accent]);
  const sparkColor = $derived(accentToken[accent]);
  const deltaColor = $derived(deltaUp ? 'var(--lumen-sage)' : 'var(--lumen-rust)');
  const deltaSymbol = $derived(deltaUp ? '▲' : '▼');
</script>

<div class="stat-tile sg-glass sg-glass-1">
  <span class="label">{label}</span>

  <div class="value-row">
    <strong class="value" style:color={valueColor}>{value}</strong>
    {#if unit}
      <span class="unit">{unit}</span>
    {/if}
  </div>

  {#if delta}
    <span class="delta" style:color={deltaColor}>
      {deltaSymbol}&nbsp;{delta}
    </span>
  {/if}

  {#if values && values.length >= 2}
    <div class="spark-wrap">
      <Sparkline {values} color={sparkColor} width={100} height={26} />
    </div>
  {/if}
</div>

<style>
  .stat-tile {
    display: grid;
    gap: 0;
    padding: 15px;
    border-radius: var(--lumen-r-lg);
    min-width: 0;
  }

  .label {
    font-family: var(--lumen-mono);
    font-size: 9.5px;
    letter-spacing: 0.14em;
    text-transform: uppercase;
    color: var(--lumen-faint);
  }

  .value-row {
    display: flex;
    align-items: baseline;
    gap: 4px;
    margin-top: 9px;
  }

  .value {
    font-family: var(--lumen-serif);
    font-size: clamp(1.6rem, 3vw, 1.875rem);
    font-weight: 600;
    letter-spacing: -0.02em;
    line-height: 1;
  }

  .unit {
    font-family: var(--lumen-mono);
    font-size: 0.75rem;
    color: var(--lumen-tan);
    letter-spacing: 0.04em;
    line-height: 1;
  }

  .delta {
    font-family: var(--lumen-mono);
    font-size: 9.5px;
    letter-spacing: 0.04em;
    margin-top: 7px;
  }

  .spark-wrap {
    margin-top: 9px;
    width: 100%;
  }

  /* stretch sparkline to fill available width */
  .spark-wrap :global(.sparkline) {
    width: 100%;
    height: 26px;
  }
</style>
