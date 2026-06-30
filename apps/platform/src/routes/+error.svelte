<script lang="ts">
  import { page } from '$app/state';

  function retry() {
    location.reload();
  }

  function repairShell() {
    const repair = (window as unknown as { __shippieRepairShell?: () => void }).__shippieRepairShell;
    if (repair) {
      repair();
      return;
    }
    location.href = '/';
  }
</script>

<svelte:head>
  <title>Something went wrong · Shippie</title>
</svelte:head>

<div class="page">
  <div class="card">
    <svg class="rocket" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" aria-hidden="true">
      <g transform="translate(0,10)">
        <path d="M512 180 L442 250 H582 Z" fill="#EDE4D3"/>
        <path d="M512 180 L512 250 L582 250 Z" fill="#D8C9A5" opacity="0.55"/>
        <rect x="440" y="260" width="64" height="64" fill="#3A4D35"/>
        <rect x="520" y="260" width="64" height="64" fill="#E8603C"/>
        <rect x="440" y="340" width="64" height="64" fill="#5E7B5C"/>
        <rect x="520" y="340" width="64" height="64" fill="#A8C491"/>
        <rect x="440" y="420" width="64" height="64" fill="#5E7B5C"/>
        <rect x="520" y="420" width="64" height="64" fill="#A8C491"/>
        <rect x="440" y="500" width="64" height="64" fill="#3A4D35"/>
        <rect x="520" y="500" width="64" height="64" fill="#7A9A6E"/>
        <rect x="440" y="580" width="64" height="64" fill="#7A9A6E"/>
        <rect x="520" y="580" width="64" height="64" fill="#5E7B5C"/>
        <path d="M356 516 L430 590 L430 676 L356 603 Z" fill="#5E7B5C"/>
        <path d="M356 617 L430 676 L430 708 L356 651 Z" fill="#5E7B5C"/>
        <path d="M668 516 L594 590 L594 676 L668 603 Z" fill="#A8C491"/>
        <path d="M668 617 L594 676 L594 708 L668 651 Z" fill="#A8C491"/>
        <path d="M512 652 C530 690 550 717 552 757 C537 742 522 746 512 780 C502 746 487 742 472 757 C474 717 494 690 512 652 Z" fill="#E8603C"/>
      </g>
    </svg>

    <p class="status">Error {page.status}</p>
    <h1>Something went wrong.</h1>
    <p class="message">{page.error?.message ?? 'The page didn\'t load. Try again, or head back home.'}</p>

    <div class="actions">
      <button class="primary" onclick={retry}>Retry</button>
      <button class="ghost" onclick={repairShell}>Repair Shippie</button>
    </div>

    <nav class="route-out" aria-label="Go to">
      <a href="/apps">Apps</a>
      <a href="/ship">Ship</a>
      <a href="/you">You</a>
    </nav>
  </div>
</div>

<style>
  /* Self-contained — this page may render without the +layout.svelte
     (e.g. when a layout-server-load throws). All styling lives here. */
  .page {
    min-height: 100svh;
    min-height: 100dvh;
    background:
      radial-gradient(ellipse at 50% 34%, rgba(232, 96, 60, 0.12), transparent 68%),
      var(--lumen-canvas, #0A0807);
    color: var(--lumen-cream, #EDE4D3);
    display: grid;
    place-items: center;
    padding: 32px;
    font-family: var(--font-body);
  }

  .card {
    max-width: 480px;
    padding: clamp(1.2rem, 4vw, 2rem);
    border: 1px solid var(--lumen-rule);
    border-radius: var(--lumen-r-xl);
    background:
      linear-gradient(180deg, var(--glass-film, rgba(237, 228, 211, 0.09)), transparent 64%),
      var(--glass-tint, rgba(18, 15, 12, 0.4));
    -webkit-backdrop-filter: blur(var(--glass-blur, 4px)) saturate(1.18);
    backdrop-filter: blur(var(--glass-blur, 4px)) saturate(1.18);
    box-shadow: var(--bevel, inset 0 1px 0 rgba(255,255,255,.12)), var(--lift-float, 0 24px 58px -34px rgba(0, 0, 0, 0.9));
    text-align: center;
  }

  .rocket {
    width: 96px;
    height: 96px;
    margin-bottom: 24px;
  }

  .status {
    font-family: var(--font-mono);
    font-size: var(--text-small);
    color: var(--lumen-tan);
    text-transform: uppercase;
    letter-spacing: 0.08em;
    margin: 0 0 8px;
  }

  h1 {
    font-family: var(--font-heading);
    font-size: var(--text-display);
    font-weight: 600;
    line-height: 1.1;
    margin: 0 0 16px;
    color: var(--lumen-cream);
  }

  .message {
    font-size: var(--text-body);
    line-height: 1.5;
    color: var(--lumen-tan);
    margin: 0 0 32px;
  }

  .actions {
    display: flex;
    gap: 12px;
    justify-content: center;
    flex-wrap: wrap;
  }

  .primary,
  .ghost {
    font-family: var(--font-body);
    font-size: var(--text-body);
    font-weight: 600;
    padding: 12px 24px;
    border: 1px solid transparent;
    border-radius: var(--lumen-r-btn);
    cursor: pointer;
    text-decoration: none;
    transition: background 120ms ease, border-color 120ms ease, color 120ms ease;
  }

  .primary {
    background: var(--lumen-sunset);
    color: var(--lumen-sunset-ink);
    border-color: var(--lumen-sunset);
  }

  .primary:hover {
    background: var(--lumen-sunset-hi);
    border-color: var(--lumen-sunset-hi);
  }

  .ghost {
    background: transparent;
    color: var(--lumen-cream);
    border-color: var(--sg-border-hi);
  }

  .ghost:hover {
    border-color: var(--sg-sage);
    color: var(--lumen-sage);
  }

  /* Consistent Apps · Ship · You route-out, so an error never strands you. */
  .route-out {
    display: flex;
    gap: 24px;
    justify-content: center;
    margin-top: 28px;
    padding-top: 20px;
    border-top: 1px solid var(--lumen-rule);
  }
  .route-out a {
    font-family: var(--font-mono);
    font-size: var(--text-small);
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--lumen-tan);
    text-decoration: none;
  }
  .route-out a:hover {
    color: var(--lumen-sunset);
  }
</style>
