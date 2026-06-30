<script lang="ts">
  import type { Snippet } from 'svelte';
  import Thumb from './Thumb.svelte';
  import Chip from './Chip.svelte';
  import type { ThumbArtKind } from './thumb-kind';

  type ArtifactState = 'live' | 'sealed' | 'shareable' | 'expiring' | 'expired' | 'neutral';

  interface Props {
    name: string;
    kind?: ArtifactState;
    meta?: string;
    thumb?: ThumbArtKind;
    placard?: string;
    href?: string;
    onOpen?: () => void;
    actions?: Snippet;
  }

  let {
    name,
    kind = 'neutral',
    meta,
    thumb = 'mono',
    placard,
    href,
    onOpen,
    actions,
  }: Props = $props();

  /** Chip label map for each state. */
  const stateLabel: Record<ArtifactState, string> = {
    live: 'Live',
    sealed: 'Sealed',
    shareable: 'Shareable',
    expiring: 'Expiring',
    expired: 'Expired',
    neutral: '',
  };

  const label = $derived(stateLabel[kind]);
</script>

<!--
  ArtifactRow — a horizontal list item representing one artifact.
  Thumb (44px) · name (serif) · state chip · meta (mono tan) · actions slot.
  Hover-lift: a tiny translate + soft accent shadow on --lumen-ease; reduced-motion safe.
-->
<a
  class="artifact-row"
  href={href ?? undefined}
  role={!href && onOpen ? 'button' : undefined}
  tabindex={!href && onOpen ? 0 : undefined}
  onclick={!href ? onOpen : undefined}
  onkeydown={!href && onOpen
    ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen(); } }
    : undefined}
>
  <!-- Thumb -->
  <span class="row-thumb">
    <Thumb kind={thumb} label={name} />
  </span>

  <!-- Name -->
  <span class="row-name">{name}</span>

  <!-- State indicator: chip label for non-neutral states -->
  {#if label}
    <span class="row-state">
      <Chip kind={kind === 'expiring' ? 'expiring' : kind === 'sealed' ? 'sealed' : kind === 'expired' ? 'expired' : kind === 'shareable' ? 'shareable' : kind === 'live' ? 'live' : 'neutral'}>{label}</Chip>
    </span>
  {/if}

  <!-- Meta -->
  {#if meta}
    <span class="row-meta">{meta}</span>
  {/if}

  <!-- Placard (optional secondary label) -->
  {#if placard}
    <span class="row-placard">{placard}</span>
  {/if}

  <!-- Actions slot (role=none stops click bubbling to the row without creating an a11y issue) -->
  {#if actions}
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <!-- svelte-ignore a11y_click_events_have_key_events -->
    <span class="row-actions" role="none" onclick={(e) => e.stopPropagation()}>
      {@render actions()}
    </span>
  {/if}
</a>

<style>
  .artifact-row {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    min-width: 0;
    max-width: 100%;
    padding: 0.5rem 0.75rem;
    border-radius: var(--lumen-r-md);
    border: 1px solid transparent;
    text-decoration: none;
    color: inherit;
    cursor: pointer;
    transition:
      transform 150ms var(--lumen-ease),
      box-shadow 150ms var(--lumen-ease),
      background 120ms var(--lumen-ease),
      border-color 120ms var(--lumen-ease);
    outline: none;
  }

  .artifact-row:hover {
    transform: translateY(-1px);
    background: rgba(236, 227, 210, 0.04);
    border-color: var(--lumen-rule);
    box-shadow:
      0 6px 16px -12px rgba(232, 96, 60, 0.2),
      0 1px 4px -3px rgba(0, 0, 0, 0.45);
  }

  .artifact-row:focus-visible {
    outline: 2px solid var(--lumen-sunset);
    outline-offset: 2px;
  }

  @media (prefers-reduced-motion: reduce) {
    .artifact-row {
      transition: background 100ms linear, border-color 100ms linear;
    }
    .artifact-row:hover {
      transform: none;
      box-shadow: none;
    }
  }

  /* Thumb container — fixed 44px square */
  .row-thumb {
    flex: none;
    width: 44px;
    height: 44px;
    border-radius: var(--lumen-r-sm);
    overflow: hidden;
    display: block;
  }

  /* Name — serif, cream, grows to fill space */
  .row-name {
    flex: 1;
    min-width: 0;
    font-family: var(--lumen-serif);
    font-size: var(--text-body);
    color: var(--lumen-cream);
    line-height: 1.3;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  /* State chip, aligned baseline */
  .row-state {
    flex: none;
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
  }

  /* Meta — mono, tan */
  .row-meta {
    flex: none;
    min-width: 0;
    max-width: min(22rem, 34vw);
    font-family: var(--lumen-mono);
    font-size: var(--text-caption);
    color: var(--lumen-tan);
    letter-spacing: 0.06em;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  /* Placard — mono, faint, secondary descriptor */
  .row-placard {
    flex: none;
    font-family: var(--lumen-mono);
    font-size: var(--text-caption);
    color: var(--lumen-faint);
    letter-spacing: 0.08em;
    text-transform: uppercase;
    white-space: nowrap;
  }

  /* Actions slot — pulled to the far right, no event bubble */
  .row-actions {
    flex: none;
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
  }

  @media (max-width: 640px) {
    .artifact-row {
      display: grid;
      grid-template-columns: 38px minmax(0, 1fr) auto;
      grid-template-areas:
        "thumb name actions"
        "thumb meta state";
      gap: 0.18rem 0.72rem;
      padding: 0.62rem 0;
      transition:
        background 120ms var(--lumen-ease),
        border-color 120ms var(--lumen-ease);
    }

    .artifact-row:hover {
      transform: none;
      box-shadow: none;
    }

    .row-thumb {
      grid-area: thumb;
      width: 38px;
      height: 38px;
      align-self: center;
    }

    .row-name {
      grid-area: name;
      font-family: var(--lumen-ui);
      font-size: var(--text-body);
      font-weight: 700;
      line-height: 1.2;
    }

    .row-state {
      grid-area: state;
      justify-self: end;
      align-self: center;
    }

    .row-meta {
      grid-area: meta;
      max-width: none;
      font-family: var(--lumen-ui);
      font-size: var(--text-small);
      letter-spacing: 0;
      color: var(--lumen-faint);
    }

    .row-placard {
      display: none;
    }

    .row-actions {
      grid-area: actions;
      justify-self: end;
      align-self: center;
    }
  }
</style>
