<script lang="ts">
  import Glass from '$lib/components/ui/Glass.svelte';
  import Chip from '$lib/components/ui/Chip.svelte';
  import SIcon from '$lib/components/ui/SIcon.svelte';
  import Button from '$lib/components/ui/Button.svelte';

  interface Props {
    url: string;
    expires: string;
    kind?: 'live' | 'sealed' | 'shareable' | 'expiring';
    versions?: number;
    oncopy?: () => void;
    onopen?: () => void;
    onshare?: () => void;
    onversions?: () => void;
    ondelete?: () => void;
  }

  let {
    url,
    expires,
    kind = 'live',
    versions = 1,
    oncopy,
    onopen,
    onshare,
    onversions,
    ondelete,
  }: Props = $props();
</script>

<Glass level={2} radius="xl" class="live-link-panel" aria-label="Live shipped link">
  <div class="sheen" aria-hidden="true"></div>

  <div class="ll-header">
    <Chip {kind} pulse={kind === 'live'}>{kind}</Chip>
    <span class="expiry">
      <SIcon name="clock" size={13} />
      {expires}
    </span>
  </div>

  <div class="url-row">
    <a href={url} target="_blank" rel="noreferrer" class="url-mono">{url}</a>
    <Button variant="secondary" size="sm" onclick={oncopy} aria-label="Copy link">
      <SIcon name="copy" size={15} />
      Copy
    </Button>
  </div>

  <div class="action-row">
    <Button variant="primary" size="sm" onclick={onopen}>
      <SIcon name="open" size={15} />
      Open
    </Button>
    <Button variant="secondary" size="sm" onclick={onshare}>
      <SIcon name="share" size={15} />
      Share
    </Button>
    <Button variant="ghost" size="sm" onclick={onversions}>
      Versions · {versions}
    </Button>
    <span class="spacer"></span>
    <Button variant="ghost" size="sm" onclick={ondelete}>
      <SIcon name="trash" size={15} />
      Delete
    </Button>
  </div>
</Glass>

<style>
  /* LiveLink hero — Glass level 2 panel */
  :global(.live-link-panel) {
    position: relative;
    display: grid;
    gap: 0.85rem;
    padding: 1.1rem 1.15rem 1rem;
    overflow: hidden;
    animation: sg-materialize 180ms var(--sg-ease-smooth) both;
  }

  /* 1px sheen line across the top — plain translucent fill, NOT another backdrop-filter */
  .sheen {
    position: absolute;
    inset: 0 0 auto;
    height: 1px;
    background: linear-gradient(90deg, transparent, rgba(168, 196, 145, 0.6), transparent);
    pointer-events: none;
  }

  .ll-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.6rem;
  }

  .expiry {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    font-family: var(--font-mono);
    font-size: var(--text-caption);
    letter-spacing: 0.07em;
    color: var(--sg-tan);
  }

  .url-row {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    min-width: 0;
    padding: 0.55rem 0.7rem;
    border-radius: var(--sg-r-md);
    background: rgba(0, 0, 0, 0.30);
    border: 1px solid var(--sg-border);
  }

  .url-mono {
    flex: 1;
    min-width: 0;
    font-family: var(--font-mono);
    font-size: var(--text-small);
    color: var(--sg-tan);
    text-decoration: none;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .url-mono:hover {
    color: var(--sg-cream);
  }
  .url-mono:focus-visible {
    outline: 2px solid var(--sg-sunset);
    outline-offset: 2px;
    border-radius: var(--lumen-r-sm);
  }

  .action-row {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 0.5rem;
  }

  .spacer {
    flex: 1;
    min-width: 0.25rem;
  }

  @media (prefers-reduced-motion: reduce) {
    :global(.live-link-panel) {
      animation: none;
    }
  }

  @media (prefers-reduced-transparency: reduce) {
    .url-row {
      background: var(--sg-pitch);
    }
  }

  @media (max-width: 640px) {
    .action-row {
      flex-direction: column;
      align-items: stretch;
    }
    .spacer {
      display: none;
    }
  }
</style>
