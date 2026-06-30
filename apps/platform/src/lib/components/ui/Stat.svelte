<script lang="ts">
  interface Props {
    label: string;
    value: string | number;
    delta?: string;
  }

  let { label, value, delta }: Props = $props();
</script>

<div class="stat">
  <span>{label}</span>
  <strong>{value}</strong>
  {#if delta}<small>{delta}</small>{/if}
</div>

<style>
  .stat {
    display: grid;
    gap: 0.35rem;
    min-width: 0;
  }
  .stat span {
    color: var(--sg-faint);
    font-family: var(--font-mono);
    font-size: var(--text-caption);
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }
  .stat strong {
    color: var(--sg-cream);
    font-family: var(--font-heading);
    font-size: clamp(1.6rem, 3vw, 2.4rem);
    font-weight: 600;
    letter-spacing: -0.03em;
    line-height: 0.95;
  }
  .stat small {
    color: var(--sg-pale-sage);
    font-size: var(--text-small);
  }
</style>
