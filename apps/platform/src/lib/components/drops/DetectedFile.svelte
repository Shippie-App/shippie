<!--
  DetectedFile — the chosen-file chip: shows the name, the auto-detected format
  group + render hint, and the human size. When the file is a type Drops won't
  host, shows a friendly error (the parent reads `blocked` to disable submit).
  Pure view derived from `describeDropFile`.
-->
<script lang="ts">
  import { describeDropFile } from '$lib/drops/describe-drop-file';
  import { humanFileSize, blockedDropFileMessage } from '$lib/drops/drop-submit';

  let {
    file,
    previewUrl = null,
  }: { file: File; previewUrl?: string | null } = $props();

  const description = $derived(describeDropFile(file.name));
</script>

<div class="detected" class:blocked={description.blocked}>
  <div class="detected-head">
    {#if previewUrl}
      <img class="file-thumb" src={previewUrl} alt="" />
    {:else}
      <span class="file-chip" aria-hidden="true">{file.name.split('.').pop()?.toUpperCase() || 'FILE'}</span>
    {/if}
    <div class="detected-copy">
      <span class="file-name">{file.name}</span>
      <span class="detail">
        {description.group} · {description.renderHint} · {humanFileSize(file.size)}
      </span>
    </div>
  </div>
  {#if description.blocked}
    <p class="error" role="alert">{blockedDropFileMessage()}</p>
  {/if}
</div>

<style>
  .detected {
    display: grid;
    gap: 0.5rem;
  }
  .detected-head {
    display: grid;
    justify-items: center;
    gap: 0.4rem;
  }
  .file-thumb {
    max-width: 100%;
    max-height: 92px;
    border: 1px solid var(--border-light);
    object-fit: contain;
  }
  .file-chip {
    display: inline-grid;
    place-items: center;
    min-width: 48px;
    height: 48px;
    padding: 0 0.5rem;
    border: 1px solid var(--border-light);
    background: var(--bg);
    color: var(--marigold);
    font-family: var(--font-mono);
    font-size: var(--text-caption);
  }
  .detected-copy {
    display: grid;
    gap: 0.2rem;
    justify-items: center;
    text-align: center;
  }
  .file-name {
    color: var(--text);
    font-size: var(--text-small);
    overflow-wrap: anywhere;
  }
  .detail {
    color: var(--text-light);
    font-family: var(--font-mono);
    font-size: var(--text-caption);
    line-height: 1.4;
  }
  .error {
    margin: 0;
    color: var(--sunset);
    font-size: var(--text-small);
    line-height: 1.4;
  }
</style>
