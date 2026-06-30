<!--
  FormatLegend — a quiet inline legend of the six accepted format groups, drawn
  from `ACCEPTED_FILE_GROUPS` so it can never drift from the picker/validator.
  Pure presentation.
-->
<script lang="ts">
  import { ACCEPTED_FILE_GROUPS } from '$lib/drops/accepted-types';
</script>

<ul class="format-legend" aria-label="What works when you ship">
  {#each ACCEPTED_FILE_GROUPS as group (group.label)}
    <li>{group.label}</li>
  {/each}
</ul>

<style>
  .format-legend {
    margin: 0;
    padding: 0;
    list-style: none;
    display: flex;
    justify-content: center;
    flex-wrap: wrap;
    gap: 0.25rem 0.65rem;
    color: var(--text-light);
    font-family: var(--font-mono);
    font-size: var(--text-caption);
    line-height: 1.4;
    opacity: 0.76;
  }
  .format-legend li {
    display: inline-flex;
    align-items: center;
  }
  .format-legend li + li::before {
    content: '·';
    margin-right: 0.65rem;
    color: var(--marigold);
  }

  @media (max-width: 420px) {
    .format-legend {
      justify-content: flex-start;
      gap: 0.2rem 0.5rem;
    }
    .format-legend li:nth-child(n + 5) {
      display: none;
    }
  }
</style>
