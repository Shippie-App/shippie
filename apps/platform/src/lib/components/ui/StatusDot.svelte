<script lang="ts">
  type State =
    | 'live'
    | 'sealed'
    | 'shareable'
    | 'expiring'
    | 'expired'
    | 'running'
    | 'neutral';

  interface Props {
    state?: State;
    pulse?: boolean;
    size?: number;
    label?: string;
  }

  let {
    state = 'neutral',
    pulse = false,
    size = 8,
    label = undefined,
  }: Props = $props();

  /** Whether this state naturally pulses (overridden by `pulse` prop too). */
  const autoPulse = $derived(state === 'live' || state === 'running');
  const shouldPulse = $derived(autoPulse || pulse);
  const stateTokens: Record<State, string> = {
    live: 'var(--lumen-state-live-fg)',
    sealed: 'var(--lumen-state-sealed-fg)',
    shareable: 'var(--lumen-state-shareable-fg)',
    expiring: 'var(--lumen-state-expiring-fg)',
    expired: 'var(--lumen-state-expired-fg)',
    running: 'var(--lumen-state-running-fg)',
    neutral: 'var(--lumen-tan)',
  };

  /**
   * Resolve the dot colour token.
   * neutral → --lumen-tan; all others → --lumen-state-<state>-fg.
   */
  const colorVar = $derived(stateTokens[state] ?? stateTokens.neutral);

  /**
   * Glow shadow: live/running states (and when pulse is forced) get a
   * soft colour-matched glow; expired/neutral are flat.
   */
  const glowVar = $derived(
    shouldPulse
      ? `0 0 ${size}px 2px ${colorVar}`
      : 'none'
  );
</script>

<!--
  StatusDot — a small presence / aliveness indicator.
  Decorative by default (aria-hidden); pass `label` to make it accessible.
-->
<span
  class="status-dot"
  class:is-pulsing={shouldPulse}
  aria-hidden={label ? undefined : 'true'}
  aria-label={label}
  role={label ? 'img' : undefined}
  style:--dot-color={colorVar}
  style:--dot-glow={glowVar}
  style:--dot-size="{size}px"
></span>

<style>
  .status-dot {
    position: relative;
    display: inline-block;
    width: var(--dot-size);
    height: var(--dot-size);
    border-radius: 50%;
    background-color: var(--dot-color);
    box-shadow: var(--dot-glow);
    flex-shrink: 0;
    vertical-align: middle;
  }

  /* Ring that pulses outward — only rendered when pulsing */
  .status-dot.is-pulsing::after {
    content: '';
    position: absolute;
    inset: 0;
    border-radius: 50%;
    background-color: var(--dot-color);
    animation: lumen-pulse 1.8s ease-out infinite;
  }

  /* Honour reduced-motion: freeze the ring, remove glow */
  @media (prefers-reduced-motion: reduce) {
    .status-dot.is-pulsing {
      box-shadow: none;
    }
    .status-dot.is-pulsing::after {
      animation: none;
      opacity: 0;
    }
  }
</style>
