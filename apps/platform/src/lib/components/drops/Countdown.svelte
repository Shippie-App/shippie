<!-- src/lib/components/drops/Countdown.svelte -->
<script lang="ts">
  let { expiresAt }: { expiresAt: string } = $props();
  let now = $state(Date.now());
  $effect(() => {
    const t = setInterval(() => (now = Date.now()), 1000);
    return () => clearInterval(t);
  });
  const remaining = $derived(Math.max(0, Date.parse(expiresAt) - now));
  const label = $derived(format(remaining));
  function format(ms: number): string {
    if (ms <= 0) return 'expired';
    const s = Math.floor(ms / 1000), d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
    if (d > 0) return `${d}d ${h}h left`;
    if (h > 0) return `${h}h ${m}m left`;
    if (m > 0) return `${m}m left`;
    return `${s}s left`;
  }
</script>

<span class="drop-countdown" class:expired={remaining <= 0} aria-live="polite">⏱ {label}</span>

<style>
  .drop-countdown { font-variant-numeric: tabular-nums; font-size: var(--text-caption); color: var(--ink-dim, #8a847a); }
  .drop-countdown.expired { color: var(--danger, #c0563a); }
</style>
