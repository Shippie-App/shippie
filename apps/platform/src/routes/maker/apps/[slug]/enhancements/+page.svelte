<script lang="ts">
  import type { PageProps } from './$types';
  import { enhance } from '$app/forms';
  import PageHeader from '$lib/components/ui/PageHeader.svelte';
  import Section from '$lib/components/ui/Section.svelte';
  import Button from '$lib/components/ui/Button.svelte';

  let { data, form }: PageProps = $props();

  // Local editor state, seeded from the loader's serialized JSON.
  let text = $state('');
  let saving = $state(false);
  let resetting = $state(false);
  let resetArmed = $state(false);
  let resetTimer: number | undefined;

  $effect(() => {
    text = data.initialJsonText;
  });

  // Friendly labels for the auto-detected enhance rules.
  const RULE_LABEL: Record<string, string> = {
    textures: 'Sensory textures (haptic + sound + visual)',
    wakelock: 'Keep screen awake during use',
    'share-target': 'Receive shared content from other apps'
  };

  function clearResetIntent() {
    resetArmed = false;
    if (resetTimer) {
      window.clearTimeout(resetTimer);
      resetTimer = undefined;
    }
  }

  function handleResetClick(e: MouseEvent) {
    if (!resetArmed) {
      e.preventDefault();
      resetArmed = true;
      if (resetTimer) window.clearTimeout(resetTimer);
      resetTimer = window.setTimeout(() => {
        resetArmed = false;
        resetTimer = undefined;
      }, 8000);
      return;
    }

    clearResetIntent();
    resetting = true;
    text = '{}';
  }
</script>

<svelte:head>
  <title>Enhancements · {data.app.name}</title>
</svelte:head>

<Button variant="ghost" href={`/maker/apps/${data.app.slug}/settings`}>Back to Settings</Button>

<PageHeader eyebrow="Maker" crumb={data.app.name} title="Enhancements">
  {#snippet actions()}
    {#if data.profile}
      <p class="lede">
        Shippie auto-detected the following capabilities for
        <strong>{data.profile.inferredName}</strong>. Override anything in
        <code>shippie.json</code> below.
      </p>
      <p class="meta">
        Inferred category: <strong>{data.profile.category.primary}</strong>
        {#if data.profile.category.confidence > 0}
          · {Math.round(data.profile.category.confidence * 100)}% confidence
        {/if}
      </p>
    {:else}
      <p class="lede">
        This app hasn't been analysed yet. The next deploy will populate this view.
      </p>
    {/if}
  {/snippet}
</PageHeader>

{#if data.profile}
  <Section eyebrow="Active (auto-detected)">
    {#if data.detected.length === 0}
      <p class="muted">No enhancements active.</p>
    {:else}
      <ul class="detected">
        {#each data.detected as { selector, rule } (`${selector}::${rule}`)}
          <li>
            <span class="rule">{RULE_LABEL[rule] ?? rule}</span>
            <code class="selector">{selector}</code>
          </li>
        {/each}
      </ul>
    {/if}
  </Section>

  <Section eyebrow="Available (opt-in)">
    {#if data.available.length === 0}
      <p class="muted">You've enabled every available capability.</p>
    {:else}
      <ul class="available">
        {#each data.available as cap (cap.id)}
          <li class="cap-card">
            <h3>{cap.label}</h3>
            <p>{cap.blurb}</p>
            <a href={cap.docsHref}>Docs →</a>
          </li>
        {/each}
      </ul>
    {/if}
  </Section>
{/if}

<Section eyebrow="shippie.json">
  <p class="muted">Override anything Shippie auto-detected. Saves apply on the next deploy.</p>

  <form
    method="POST"
    action="?/save"
    use:enhance={() => {
      saving = true;
      if (resetArmed) clearResetIntent();
      return async ({ update }) => {
        await update({ reset: false });
        saving = false;
        resetting = false;
      };
    }}
  >
    <textarea
      name="shippieJson"
      bind:value={text}
      rows="14"
      spellcheck="false"
      autocomplete="off"
    ></textarea>

    {#if form?.error}
      <p class="error">{form.error}</p>
    {:else if form?.saved}
      <p class="ok">
        {form.reset ? 'Reset. Next deploy uses auto-detected defaults.' : 'Saved. Next deploy uses the new config.'}
      </p>
    {/if}

    <div class="actions">
      <Button variant="primary" type="submit" disabled={saving || resetting}>
        {saving ? 'Saving…' : 'Save'}
      </Button>
      <button
        type="submit"
        formaction="?/reset"
        class="btn-reset"
        disabled={saving || resetting}
        aria-pressed={resetArmed}
        onclick={handleResetClick}
      >
        {resetting ? 'Resetting…' : resetArmed ? 'Tap again to reset' : 'Reset to auto'}
      </button>
    </div>
    {#if resetArmed}
      <p class="warn" role="status">This clears your shippie.json overrides and returns to auto-detected enhancements.</p>
    {/if}
  </form>
</Section>

<style>
  .lede {
    color: var(--text-secondary);
    margin: 0;
    font-size: var(--text-body);
  }
  .meta {
    color: var(--text-light);
    font-family: var(--font-mono);
    font-size: var(--text-small);
    margin: 0.25rem 0 0;
  }
  code {
    font-family: var(--font-mono);
    font-size: 0.95em;
    color: var(--marigold);
  }

  .muted {
    color: var(--text-light);
    margin: 0 0 0.75rem;
  }

  .detected {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .detected li {
    padding: 10px 14px;
    border: 1px solid var(--border-light);
    border-radius: var(--sg-r-md);
    background: var(--surface);
    font-size: var(--text-small);
    display: grid;
    grid-template-columns: 1fr auto;
    gap: 12px;
    align-items: center;
  }
  .selector {
    color: var(--text-light);
    font-size: var(--text-caption);
  }

  .available {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
    gap: var(--space-md);
  }
  .cap-card {
    padding: 14px 16px;
    border: 1px solid var(--border-light);
    border-radius: var(--sg-r-md);
    background: var(--surface);
  }
  .cap-card h3 {
    margin: 0 0 0.25rem;
    font-size: var(--text-body);
    font-weight: 600;
  }
  .cap-card p {
    margin: 0 0 0.5rem;
    font-size: var(--text-small);
    color: var(--text-secondary);
    line-height: 1.5;
  }
  .cap-card a {
    color: var(--sunset);
    font-size: var(--text-small);
    font-weight: 500;
  }
  .cap-card a:hover { text-decoration: underline; }

  textarea {
    width: 100%;
    font-family: var(--font-mono);
    font-size: var(--text-body);
    padding: 12px;
    border: 1px solid var(--border);
    border-radius: var(--sg-r-md);
    background: var(--surface);
    color: var(--text);
    resize: vertical;
    min-height: 280px;
  }
  textarea:focus {
    outline: none;
    border-color: var(--sunset);
  }

  .error {
    color: var(--danger);
    font-size: var(--text-small);
    margin: 8px 0 0;
  }
  .ok {
    color: var(--sage-leaf);
    font-size: var(--text-small);
    margin: 8px 0 0;
  }
  .warn {
    color: var(--danger);
    font-size: var(--text-small);
    margin: 8px 0 0;
  }

  .actions {
    display: flex;
    gap: 0.5rem;
    margin-top: 12px;
  }
  .btn-reset {
    padding: 0.5rem 1rem;
    border-radius: var(--sg-r-md);
    font-size: var(--text-small);
    font-weight: 500;
    cursor: pointer;
    border: 1px solid var(--border);
    background: transparent;
    color: var(--text);
    min-height: var(--touch-min, 44px);
  }
  .btn-reset:disabled { opacity: 0.6; cursor: not-allowed; }
  .btn-reset:hover:not(:disabled) { border-color: var(--text-secondary); }
</style>
