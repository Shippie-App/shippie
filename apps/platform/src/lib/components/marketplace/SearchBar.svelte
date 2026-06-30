<script lang="ts">
  /**
   * Search input that posts back to /apps/browse?q=. Plain GET form so the
   * URL stays bookmarkable; SvelteKit's load() reads the query string.
   */
  interface Props {
    initial?: string;
    placeholder?: string;
    remixable?: boolean;
    category?: string | null;
  }

  let { initial = '', placeholder = 'Search apps...', remixable = false, category = null }: Props = $props();
  let q = $state('');

  $effect(() => {
    q = initial;
  });
</script>

<form action="/apps/browse" method="get" class="search-form" role="search">
  <input
    type="search"
    name="q"
    bind:value={q}
    {placeholder}
    aria-label="Search apps"
    class="search-input"
    enterkeyhint="search"
    autocomplete="off"
  />
  {#if remixable}
    <input type="hidden" name="remixable" value="1" />
  {/if}
  {#if category}
    <input type="hidden" name="category" value={category} />
  {/if}
  <button type="submit" class="search-btn" aria-label="Search">→</button>
</form>

<style>
  .search-form {
    display: flex;
    align-items: stretch;
    width: 100%;
    max-width: 480px;
    overflow: hidden;
    border: 1px solid var(--lumen-rule);
    border-radius: var(--lumen-r-pill);
    background: var(--matte-fill);
    box-shadow: none;
    transition:
      border-color var(--lumen-ease),
      box-shadow var(--lumen-ease);
  }
  .search-form:focus-within {
    border-color: rgba(232, 96, 60, 0.44);
    box-shadow:
      0 1px 0 rgba(237, 228, 211, 0.06) inset,
      0 12px 30px -24px rgba(0, 0, 0, 0.9);
  }
  .search-input {
    flex: 1;
    padding: 0 var(--space-md);
    height: 48px;
    background: transparent;
    border: none;
    outline: none;
    color: var(--lumen-cream);
    font-family: var(--lumen-mono);
    font-size: var(--text-small);
  }
  .search-input::placeholder { color: var(--lumen-faint); }
  .search-btn {
    width: 54px;
    background: transparent;
    border: none;
    border-left: 1px solid var(--lumen-rule);
    color: var(--lumen-tan);
    cursor: pointer;
    font-family: var(--lumen-mono);
    font-size: var(--text-body);
    transition:
      color var(--lumen-ease),
      background var(--lumen-ease);
  }
  .search-btn:hover {
    color: var(--lumen-sunset);
    background: rgba(232, 96, 60, 0.1);
  }
  @media (prefers-reduced-transparency: reduce) {
    .search-form {
      background: var(--sg-pitch, transparent);
      -webkit-backdrop-filter: none;
      backdrop-filter: none;
    }
  }
</style>
