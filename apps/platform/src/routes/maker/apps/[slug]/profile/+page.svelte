<script lang="ts">
  import PageHeader from '$lib/components/ui/PageHeader.svelte';
</script>

<svelte:head><title>Profile moved · Shippie</title></svelte:head>

<PageHeader eyebrow="Maker" title="Profile" rule={false} />

<p class="redirect-note">Profile moved to Share &amp; Access.</p>

<style>
  .redirect-note {
    color: var(--text-muted-warm);
    font-size: var(--text-small);
  }
</style>
