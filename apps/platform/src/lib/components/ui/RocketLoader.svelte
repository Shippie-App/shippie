<script lang="ts">
  /**
   * Shippie's signature loader — calm Spatial Glass treatment.
   * The rocket mark sits inside a softly breathing glass tile; a thin sunset
   * spin ring orbits it. Both animations are driven by the global `sg-breathe`
   * and `sg-spin` keyframes already defined in tokens.css.
   * Reduced-motion users get a fully static, legible tile.
   */
  interface Props {
    label?: string;
    size?: 'sm' | 'md' | 'lg';
  }
  let { label = 'Loading', size = 'md' }: Props = $props();
</script>

<span class="loader size-{size}" role="status" aria-label={label}>
  <span class="ring"></span>
  <span class="tile">
    <!-- Rocket mark — the one carried-over brand identity -->
    <svg class="mark" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M12 2c0 0 5 3 5 9v2l2 2v3h-4v-2a3 3 0 0 1-6 0v2H5v-3l2-2v-2c0-6 5-9 5-9z"/>
      <path d="M9 19c0 1.7 1.3 3 3 3s3-1.3 3-3"/>
      <circle cx="9" cy="10" r="1" fill="currentColor" stroke="none"/>
      <circle cx="15" cy="10" r="1" fill="currentColor" stroke="none"/>
    </svg>
  </span>
  <span class="sr-only">{label}</span>
</span>

<style>
  /* ── Size scale ─────────────────────────────────────────────── */
  .loader {
    position: relative;
    display: inline-grid;
    place-items: center;
    --tile-size: 52px;
    --ring-gap: 8px;
    width: calc(var(--tile-size) + var(--ring-gap) * 2);
    height: calc(var(--tile-size) + var(--ring-gap) * 2);
  }
  .loader.size-sm { --tile-size: 36px; --ring-gap: 6px; }
  .loader.size-lg { --tile-size: 68px; --ring-gap: 10px; }

  /* ── Glass tile (breathes) ──────────────────────────────────── */
  .tile {
    position: absolute;
    inset: var(--ring-gap);
    border-radius: var(--sg-r-md, 16px);
    background: var(--matte-fill, rgba(237,228,211,0.05));
    border: 1px solid var(--line-hi, rgba(237,228,211,0.16));
    box-shadow: var(--bevel, inset 0 1px 0 rgba(255,255,255,.12));
    display: grid;
    place-items: center;
    animation: sg-breathe 2.4s ease-in-out infinite;
  }

  /* ── Rocket mark ────────────────────────────────────────────── */
  .mark {
    width: 44%;
    height: 44%;
    color: var(--sg-cream, #EDE4D3);
  }

  /* ── Sunset spin ring ───────────────────────────────────────── */
  .ring {
    position: absolute;
    inset: 0;
    border-radius: calc(var(--sg-r-md, 16px) + var(--ring-gap));
    border: 1.5px solid transparent;
    border-top-color: var(--sg-sunset, #E8603C);
    border-right-color: var(--sg-sunset-hi, #F47552);
    animation: sg-spin 1.6s linear infinite;
  }

  /* ── Reduced motion ─────────────────────────────────────────── */
  @media (prefers-reduced-motion: reduce) {
    .tile { animation: none; opacity: 1; }
    .ring { animation: none; border-top-color: var(--sg-sunset, #E8603C); border-right-color: transparent; }
  }

  /* ── Screen-reader only ─────────────────────────────────────── */
  .sr-only {
    position: absolute;
    width: 1px; height: 1px;
    padding: 0; margin: -1px;
    overflow: hidden;
    clip: rect(0,0,0,0);
    white-space: nowrap;
    border: 0;
  }
</style>
