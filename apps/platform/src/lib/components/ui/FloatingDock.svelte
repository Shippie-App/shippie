<script lang="ts">
  import SIcon from './SIcon.svelte';

  type NavItem = 'apps' | 'ship' | 'you';

  interface Props {
    active?: NavItem | null;
  }

  let { active = 'apps' }: Props = $props();

  const items: { id: NavItem; label: string; icon: string }[] = [
    { id: 'apps',  label: 'Apps',  icon: 'grid'  },
    { id: 'ship',  label: 'Ship',  icon: 'drops' },
    { id: 'you',   label: 'You',   icon: 'you'   },
  ];

  function hrefFor(id: NavItem): string {
    return `/${id}`;
  }
</script>

<nav class="floating-dock" aria-label="Primary navigation">
  {#each items as item}
    <a
      href={hrefFor(item.id)}
      class="dock-item"
      class:is-active={active === item.id}
      aria-current={active === item.id ? 'page' : undefined}
    >
      <SIcon name={item.icon as any} size={20} label={item.label} />
      <span class="dock-label">{item.label}</span>
    </a>
  {/each}
</nav>

<style>
  .floating-dock {
    position: relative;
    isolation: isolate;
    display: flex;
    gap: 6px;
    padding: 7px;
    border-radius: var(--lumen-r-pill);
    background:
      linear-gradient(180deg, var(--glass-film), transparent 70%),
      var(--glass-tint);
    -webkit-backdrop-filter: blur(var(--glass-blur)) saturate(1.4);
    backdrop-filter: blur(var(--glass-blur)) saturate(1.4);
    border: 1px solid var(--glass-border);
    box-shadow: var(--bevel), var(--lift-float);
    list-style: none;
    margin: 0;
  }

  .floating-dock::before {
    content: "";
    position: absolute;
    inset: -7px;
    z-index: 0;
    border-radius: inherit;
    background: linear-gradient(180deg, rgba(14, 11, 9, 0.5), rgba(14, 11, 9, 0.72));
    pointer-events: none;
  }

  @media (max-width: 640px) {
    .floating-dock::before {
      position: fixed;
      left: 0;
      right: 0;
      bottom: 0;
      height: var(--mobile-dock-clearance);
      border-radius: var(--sg-r-none);
      background: linear-gradient(
        180deg,
        rgba(14, 11, 9, 0),
        rgba(14, 11, 9, 0.82) 34%,
        rgba(14, 11, 9, 0.95)
      );
    }
  }

  .dock-item {
    position: relative;
    z-index: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 4px;
    padding: 8px 16px;
    border-radius: var(--lumen-r-pill);
    text-decoration: none;
    color: var(--lumen-tan);
    transition: color 0.15s ease, background 0.15s ease;
  }

  .dock-item.is-active {
    color: var(--lumen-sunset);
    background: rgba(232, 96, 60, 0.14);
  }

  .dock-label {
    font-family: var(--lumen-ui);
    font-size: 10px;
    font-weight: 600;
    letter-spacing: 0;
    text-transform: none;
    line-height: 1;
  }

  @media (min-width: 641px) {
    .floating-dock {
      gap: clamp(10px, 1.3vw, 18px);
      padding: 12px;
    }

    .dock-item {
      min-width: clamp(118px, 8vw, 146px);
      flex-direction: row;
      justify-content: center;
      gap: 10px;
      padding: 13px clamp(20px, 1.8vw, 28px);
    }

    .dock-label {
      font-size: 12px;
      line-height: 1.1;
    }
  }
</style>
