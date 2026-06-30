<script lang="ts">
  interface Props {
    checked?: boolean;
    onchange?: (v: boolean) => void;
    label?: string;
    disabled?: boolean;
  }

  let {
    checked = $bindable(false),
    onchange,
    label,
    disabled = false,
  }: Props = $props();

  function toggle() {
    if (disabled) return;
    checked = !checked;
    onchange?.(checked);
  }

  function onkeydown(e: KeyboardEvent) {
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      toggle();
    }
  }
</script>

<button
  type="button"
  class="toggle"
  role="switch"
  aria-checked={checked}
  aria-label={label}
  {disabled}
  onclick={toggle}
  {onkeydown}
>
  {#if label}
    <span class="label">{label}</span>
  {/if}
  <span class="track" class:on={checked} class:off={!checked} aria-hidden="true">
    <span class="knob"></span>
  </span>
</button>

<style>
  .toggle {
    display: flex;
    align-items: center;
    gap: 10px;
    background: none;
    border: none;
    padding: 0;
    cursor: pointer;
    font: inherit;
    color: inherit;
    text-align: left;
  }

  .toggle:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }

  .toggle:focus-visible .track {
    box-shadow:
      0 0 0 3px rgba(232, 96, 60, 0.16);
  }

  .label {
    font-family: var(--lumen-ui);
    font-size: 14px;
    color: var(--lumen-cream);
    flex: 1;
  }

  .track {
    position: relative;
    flex: none;
    width: 42px;
    height: 24px;
    border-radius: var(--lumen-r-pill);
    transition: background 0.2s var(--lumen-ease), box-shadow 0.15s var(--lumen-ease);
  }

  .track.on {
    background: var(--lumen-sunset);
    box-shadow: inset 0 1px 0 rgba(255, 220, 190, 0.4);
  }

  .track.off {
    background: rgba(237, 228, 211, 0.1);
    border: 1px solid var(--lumen-rule);
  }

  .knob {
    position: absolute;
    top: 3px;
    width: 18px;
    height: 18px;
    border-radius: 50%;
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.5);
    transition: left 0.2s var(--lumen-ease), right 0.2s var(--lumen-ease), background 0.2s var(--lumen-ease);
  }

  .on .knob {
    right: 3px;
    left: auto;
    background: #F7EEDD;
  }

  .off .knob {
    left: 3px;
    right: auto;
    background: var(--lumen-tan);
  }

  /* Reduced motion: skip transition, jump immediately */
  @media (prefers-reduced-motion: reduce) {
    .track,
    .knob {
      transition: none;
    }
  }
</style>
