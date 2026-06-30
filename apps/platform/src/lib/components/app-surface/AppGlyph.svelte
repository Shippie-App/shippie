<script lang="ts">
  /**
   * AppGlyph — the single icon atom for every Shippie surface.
   * Render priority: iconUrl (img) → glyph (emoji) → smart monogram.
   * Terminal style + hybrid square come from @shippie/design-tokens.
   * The same monogram()/accentColor() run in the build-time SVG
   * generator, so live tiles and baked PWA icons match.
   */
  // Import the PURE algorithm subpath, not the package root — the root
  // index.ts pulls in node:path (path constants) which breaks the browser
  // bundle. This module is dependency-free and browser-safe.
  import { monogram, accentColor } from '@shippie/design-tokens/tool-icon';

  interface Props {
    slug: string;
    name: string;
    iconUrl?: string | null;
    glyph?: string | null;
    themeColor?: string | null;
    size?: number;
    running?: boolean;
    float?: boolean;
  }

  let {
    slug,
    name,
    iconUrl = null,
    glyph = null,
    themeColor = null,
    size = 64,
    running = false,
    float = true,
  }: Props = $props();

  const accent = $derived(accentColor(slug, themeColor));
  const mark = $derived(monogram(name, slug));
  // Hide the rocket badge when the tile is too small to read it.
  const showRocket = $derived(running && size >= 28);
</script>

<div
  class="app-glyph"
  class:running
  class:float
  style="--c: {accent}; width: {size}px; height: {size}px; font-size: {Math.round(size * 0.36)}px;"
  aria-hidden="true"
>
  {#if running}<span class="pulse"></span>{/if}
  {#if iconUrl}
    <img src={iconUrl} alt="" width={size} height={size} loading="lazy" decoding="async" />
  {:else if glyph}
    <span class="emoji">{glyph}</span>
  {:else}
    <span class="monogram">{mark}</span>
  {/if}
  {#if showRocket}
    <span class="rocket">
      <svg viewBox="0 0 24 24" fill="none" stroke="var(--c)" stroke-width="2" aria-hidden="true">
        <path d="M5 19c0-3 1-5 3-7 3-3 8-5 11-5 0 3-2 8-5 11-2 2-4 3-7 3l-2-2z" />
        <circle cx="14" cy="10" r="1.4" fill="var(--c)" />
      </svg>
    </span>
  {/if}
</div>

<style>
  .app-glyph {
    position: relative;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border-radius: var(--tool-icon-radius);
    /* Clean near-black tile defined by a crisp accent outline + glyph —
       no colour-wash fill, so the list stays simple on any dark surface. */
    background: var(--tool-icon-tile);
    border: 1px solid color-mix(in srgb, var(--c) 55%, transparent);
    overflow: visible;
  }
  .app-glyph.float { box-shadow: var(--tool-icon-float); }
  .app-glyph img { border-radius: inherit; object-fit: cover; }
  .monogram {
    font-family: var(--font-mono, 'JetBrains Mono', ui-monospace, monospace);
    font-weight: 600;
    letter-spacing: 0.02em;
    color: var(--c);
  }
  .emoji { line-height: 1; }
  .app-glyph.running {
    box-shadow:
      var(--tool-icon-float),
      0 0 0 1.5px color-mix(in srgb, var(--c) 70%, transparent),
      0 0 16px -3px color-mix(in srgb, var(--c) 55%, transparent);
  }
  .rocket {
    /* Tucked into the tile's top-right corner (not floating clear above it),
       so it never pokes into a drawer/sheet handle line sitting just above
       the first row of tiles. z-index keeps it cleanly on top if it does. */
    position: absolute; right: -3px; top: -3px;
    width: 16px; height: 16px; border-radius: 50%;
    background: var(--tool-icon-tile);
    border: 1px solid color-mix(in srgb, var(--c) 60%, transparent);
    display: flex; align-items: center; justify-content: center;
    box-shadow: 0 2px 6px rgba(0, 0, 0, 0.6);
    z-index: 2;
  }
  .rocket svg { width: 9px; height: 9px; }
  .pulse {
    position: absolute; inset: 0; border-radius: inherit;
    border: 1.5px solid var(--c); opacity: 0;
    animation: glyph-pulse 2.4s ease-out infinite;
  }
  @keyframes glyph-pulse {
    0% { opacity: 0.5; transform: scale(1); }
    70% { opacity: 0; transform: scale(1.25); }
    100% { opacity: 0; }
  }
  @media (prefers-reduced-motion: reduce) {
    .pulse { animation: none; display: none; }
  }
</style>
