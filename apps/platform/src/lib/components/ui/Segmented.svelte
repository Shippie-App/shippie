<script lang="ts">
  interface Option {
    value: string;
    label: string;
  }

  interface Props {
    options: Option[];
    value: string;
    onChange: (v: string) => void;
    size?: 'sm' | 'md';
  }

  let { options, value, onChange, size = 'md' }: Props = $props();

  // Roving tabindex: only the active (or first if none) segment is in the tab order.
  function tabIndex(opt: Option): number {
    return opt.value === value ? 0 : -1;
  }

  function select(v: string) {
    if (v !== value) onChange(v);
  }

  function onkeydown(e: KeyboardEvent, index: number) {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      const dir = e.key === 'ArrowRight' ? 1 : -1;
      const next = (index + dir + options.length) % options.length;
      const nextOpt = options[next];
      select(nextOpt.value);
      // Move DOM focus to the newly activated segment.
      const list = (e.currentTarget as HTMLElement).closest('[role="tablist"]');
      const tabs = list?.querySelectorAll<HTMLElement>('[role="tab"]');
      tabs?.[next]?.focus();
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      select(options[index].value);
    }
  }
</script>

<div
  role="tablist"
  class="segmented size-{size}"
  aria-label="Segmented control"
>
  {#each options as opt, i (opt.value)}
    <button
      type="button"
      role="tab"
      class="segment"
      class:active={opt.value === value}
      aria-selected={opt.value === value}
      tabindex={tabIndex(opt)}
      onclick={() => select(opt.value)}
      onkeydown={(e) => onkeydown(e, i)}
    >
      {opt.label}
    </button>
  {/each}
</div>

<style>
  .segmented {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    padding: 3px;
    border-radius: var(--lumen-r-pill);
    border: 1px solid var(--lumen-rule);
    background: rgba(236, 227, 210, 0.04);
  }

  .segment {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border: none;
    border-radius: var(--lumen-r-pill);
    background: transparent;
    cursor: pointer;
    font-family: var(--lumen-mono);
    text-transform: uppercase;
    letter-spacing: 0.12em;
    color: var(--lumen-tan);
    transition:
      background 0.18s var(--lumen-ease),
      color 0.18s var(--lumen-ease);
    white-space: nowrap;
  }

  /* Size variants */
  .size-md .segment {
    font-size: 10.5px;
    padding: 5px 14px;
  }

  .size-sm .segment {
    font-size: 9.5px;
    padding: 3px 10px;
  }

  /* Active state — sunset-tint glass bg + sunset label */
  .segment.active {
    background: var(--lumen-state-shareable-bg);
    color: var(--lumen-sunset);
  }

  /* Focus ring */
  .segment:focus-visible {
    outline: none;
    box-shadow: 0 0 0 2px var(--lumen-state-shareable-bg),
                0 0 0 3px var(--lumen-sunset);
  }

  /* Reduced motion: disable transitions */
  @media (prefers-reduced-motion: reduce) {
    .segment {
      transition: none;
    }
  }
</style>
