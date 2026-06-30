<script lang="ts">
  /**
   * IconOrMonogram — kept as a stable name for ~10 existing call sites.
   * Now a thin wrapper over AppGlyph (the real icon atom). Do not add
   * visual logic here; change AppGlyph instead.
   */
  import AppGlyph from '$lib/components/app-surface/AppGlyph.svelte';

  interface Props {
    name: string;
    slug: string;
    iconUrl: string | null | undefined;
    themeColor: string;
    size?: number;
    /** Retained for call-site compatibility; AppGlyph derives its own scale. */
    fontScale?: number;
    glyph?: string | null;
    running?: boolean;
    float?: boolean;
  }

  let {
    name,
    slug,
    iconUrl,
    themeColor,
    size = 64,
    glyph = null,
    running = false,
    float = false,
  }: Props = $props();
</script>

<AppGlyph {name} {slug} {iconUrl} {themeColor} {glyph} {size} {running} {float} />
