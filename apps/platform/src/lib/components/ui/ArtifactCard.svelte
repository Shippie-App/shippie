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

  /** Whether this state gets an accent glow on hover. */
  const glowState = $derived(kind === 'live' || kind === 'shareable');
</script>

<!--
  ArtifactCard — a framed lit object card.
  Layout: art/thumb area (top) → placard caption row (mono caption + name serif) → state chip.
  Matches blend1.html .frame / .work / .placard treatment.
  Hover-lift: translateY(-6px) + accent glow; reduced-motion safe.
-->
<a
  class="artifact-card"
  class:glow-state={glowState}
  href={href ?? undefined}
  role={!href && onOpen ? 'button' : undefined}
  tabindex={!href && onOpen ? 0 : undefined}
  onclick={!href ? onOpen : undefined}
  onkeydown={!href && onOpen
    ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen(); } }
    : undefined}
>
  <!-- Frame: the lit art area (blend1 .frame > .work treatment) -->
  <span class="card-frame">
    <span class="card-art">
      <Thumb kind={thumb} label={name} />
    </span>
  </span>

  <!-- Placard: mono descriptor + serif name (blend1 .placard treatment) -->
  <span class="card-placard">
    <span class="placard-caption">
      {#if placard}
        {placard}
      {:else if meta}
        {meta}
      {/if}
    </span>
    <span class="placard-name">{name}</span>
  </span>

  <!-- State chip -->
  {#if label}
    <span class="card-state">
      <Chip kind={kind === 'expiring' ? 'expiring' : kind === 'sealed' ? 'sealed' : kind === 'expired' ? 'expired' : kind === 'shareable' ? 'shareable' : kind === 'live' ? 'live' : 'neutral'}>{label}</Chip>
    </span>
  {/if}

  <!-- Actions slot (role=none stops click bubbling to the card without creating an a11y issue) -->
  {#if actions}
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <!-- svelte-ignore a11y_click_events_have_key_events -->
    <span class="card-actions" role="none" onclick={(e) => e.stopPropagation()}>
      {@render actions()}
    </span>
  {/if}
</a>

<style>
  /* Card shell — framed lit object (blend1 .frame) */
  .artifact-card {
    position: relative;
    display: flex;
    flex-direction: column;
    border-radius: var(--lumen-r-lg);
    padding: 11px;
    background:
      linear-gradient(180deg, rgba(237, 228, 211, 0.05) 0%, transparent 60%),
      rgba(26, 20, 15, 0.5);
    border: 1px solid var(--lumen-rule);
    box-shadow:
      0 1px 0 rgba(255, 228, 200, 0.08) inset,
      0 36px 76px -50px rgba(0, 0, 0, 0.9),
      0 26px 60px -42px rgba(232, 96, 60, 0.28);
    text-decoration: none;
    color: inherit;
    cursor: pointer;
    transition:
      transform 260ms var(--lumen-ease),
      box-shadow 260ms var(--lumen-ease),
      border-color 200ms var(--lumen-ease);
    outline: none;
    overflow: hidden;
  }

  .artifact-card:hover {
    transform: translateY(-6px);
    border-color: rgba(236, 227, 210, 0.22);
    box-shadow:
      0 1px 0 rgba(255, 228, 200, 0.10) inset,
      0 40px 90px -50px rgba(0, 0, 0, 0.95),
      0 32px 72px -42px rgba(232, 96, 60, 0.38),
      0 16px 40px -20px rgba(0, 0, 0, 0.5);
  }

  /* Accent glow variant for live/shareable states */
  .artifact-card.glow-state:hover {
    box-shadow:
      0 1px 0 rgba(255, 228, 200, 0.12) inset,
      0 0 0 1px rgba(232, 96, 60, 0.28),
      0 40px 90px -50px rgba(0, 0, 0, 0.95),
      0 32px 72px -42px rgba(232, 96, 60, 0.5),
      0 16px 40px -20px rgba(0, 0, 0, 0.5);
  }

  .artifact-card:focus-visible {
    outline: 2px solid var(--lumen-sunset);
    outline-offset: 3px;
  }

  @media (prefers-reduced-motion: reduce) {
    .artifact-card {
      transition: border-color 100ms linear;
    }
    .artifact-card:hover {
      transform: none;
    }
  }

  /* Frame: inner glass border + the art area (blend1 .frame / .work) */
  .card-frame {
    border-radius: var(--lumen-r-md);
    overflow: hidden;
    display: block;
    /* Specular top highlight on the inner frame */
    box-shadow: 0 1px 0 rgba(255, 228, 200, 0.07) inset;
  }

  /* Art area — fixed 178px tall (blend1 .work height) */
  .card-art {
    display: block;
    height: 178px;
    overflow: hidden;
    border-radius: var(--lumen-r-md);
  }

  /* Placard row (blend1 .placard): mono descriptor + serif name */
  .card-placard {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    margin-top: 11px;
    padding: 0 3px;
  }

  .placard-caption {
    font-family: var(--lumen-mono);
    font-size: var(--text-caption);
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--lumen-tan);
  }

  /* Name: serif, cream (blend1 .placard .t) */
  .placard-name {
    font-family: var(--lumen-serif);
    font-size: var(--text-small);
    letter-spacing: 0;
    text-transform: none;
    color: var(--lumen-cream);
  }

  /* State chip — left-aligned below placard */
  .card-state {
    display: flex;
    margin-top: 8px;
    padding: 0 2px;
  }

  /* Actions slot — below state, right-aligned */
  .card-actions {
    display: flex;
    justify-content: flex-end;
    margin-top: 8px;
    gap: 0.5rem;
  }
</style>
