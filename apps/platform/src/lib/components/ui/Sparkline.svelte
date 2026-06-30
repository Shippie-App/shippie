<script lang="ts">
  import { sparkPoints } from './sparkline-utils.js';
  // Re-export so callers can import from either the .svelte or the utils module.
  export { sparkPoints };

  interface Props {
    values: number[];
    color?: string;
    width?: number;
    height?: number;
  }

  let {
    values = [],
    color = 'var(--lumen-sage)',
    width = 100,
    height = 28,
  }: Props = $props();

  const pts = $derived(sparkPoints(values, width, height));

  // Build the closed polygon for the faint area fill:
  // line points + bottom-right + bottom-left
  const areaPts = $derived(
    pts
      ? `${pts} ${width},${height} 0,${height}`
      : ''
  );
</script>

{#if values.length >= 2}
  <svg
    width={width}
    height={height}
    viewBox="0 0 {width} {height}"
    preserveAspectRatio="none"
    aria-hidden="true"
    class="sparkline"
  >
    <!-- faint area fill -->
    <polygon
      points={areaPts}
      fill={color}
      opacity="0.12"
    />
    <!-- crisp polyline -->
    <polyline
      points={pts}
      fill="none"
      stroke={color}
      stroke-width="1.5"
      stroke-linejoin="round"
      stroke-linecap="round"
      opacity="0.85"
    />
  </svg>
{/if}

<style>
  .sparkline {
    display: block;
    overflow: visible;
  }
</style>
