<script lang="ts">
  import FeedbackSheet from '$lib/components/feedback/FeedbackSheet.svelte';

  let contactOpen = $state(false);

  const whitepaper = [
    'Shippie is a private app home: open small useful apps, save them offline, and keep their working data on your device by default.',
    'When an app asks for AI, it goes through a declared Shippie task, so the model only receives the specific context needed for that action.',
    'You can stay on one device or add a phrase for backup, restore, and sync; Shippie cannot read your phrase or app data.',
  ];

  const modelSteps = [
    {
      label: 'Local app',
      title: 'Runs here',
      body: 'Apps open from Shippie and keep records, files, and state close to the device first.',
    },
    {
      label: 'AI task',
      title: 'Asked on purpose',
      body: 'A model only sees the prompt and context the app declares for that task.',
    },
    {
      label: 'Phrase',
      title: 'Restored by you',
      body: 'Your phrase brings Shippie back on another device; Shippie cannot see it or reset it.',
    },
  ];

  const guides = [
    {
      title: 'Use apps',
      body: 'Browse, open, save, and run recent apps from your Shippie home. Saving an app makes it available offline where the app supports it.',
      href: '/apps',
      cta: 'Browse apps',
    },
    {
      title: 'Ship apps',
      body: 'Deployment now goes through Ship: a simple path for files, zips, builds, CLI, and MCP-powered maker flows.',
      href: '/ship?type=app',
      cta: 'Ship an app',
    },
    {
      title: 'Build with us',
      body: 'Use the SDK for local records, files, intents, offline state, and honest app metadata.',
      href: '/docs/cli',
      cta: 'CLI and MCP',
    },
  ];

  const faqs = [
    {
      q: 'Does Shippie see my app data?',
      a: 'No. Shippie does not track or see the data inside your apps. Data stays on this device unless you choose export, a clearly disclosed service, or phrase-based backup and sync.',
    },
    {
      q: 'Do I need to sign in?',
      a: 'No. You can use Shippie on this device. Set up a phrase when you want saved apps and app data to come back on another device.',
    },
    {
      q: 'What is the vault?',
      a: 'The vault is the phrase-backed place for important Shippie state: saved apps, recovery, exports, and sync. It is designed for portability without giving Shippie the contents.',
    },
    {
      q: 'Can apps use AI?',
      a: 'Yes, but through Shippie tasks. The app declares the job, Shippie routes the model, and the feature should show provenance when facts or user data are involved.',
    },
    {
      q: 'How do I deploy now?',
      a: 'Use Ship for all releases. It accepts the simple web flow today and keeps the same shape for CLI and MCP deployment.',
    },
    {
      q: 'Is Shippie open source?',
      a: 'The platform is AGPL-3.0, and the SDK, CLI, shared types, and templates are MIT. The goal is inspectable infrastructure, not a black-box app store.',
    },
  ];
</script>

<svelte:head>
  <title>Docs · Shippie</title>
  <meta
    name="description"
  content="Shippie docs, help, FAQs, privacy model, AI task model, phrase backup and sync, Ship deployment, SDK, CLI, and MCP guidance."
  />
</svelte:head>

<main class="docs-page">
  <header class="hero">
    <p class="eyebrow">
      <img src="/__shippie-pwa/icon.svg" alt="" width="14" height="14" />
      Docs · Help · FAQs
    </p>
    <h1>Private apps, phrase sync, open rails.</h1>
    <div class="whitepaper" aria-label="Three-sentence white paper">
      <p class="whitepaper-kicker">Three-sentence white paper</p>
      {#each whitepaper as sentence}
        <p>{sentence}</p>
      {/each}
    </div>
  </header>

  <section class="system-band" aria-labelledby="system-title">
    <div class="system-copy">
      <p class="eyebrow">How it works</p>
      <h2 id="system-title">The model is simple: this device first, AI by request, phrase sync by choice.</h2>
      <p>
        Shippie is not trying to own the user's life. It gives apps a clean place to run, a declared route to models when a feature genuinely needs one, and a phrase-backed recovery path when the user wants resilience across devices.
      </p>
    </div>
    <div class="system-graphic" aria-label="Local app to AI task to private vault">
      {#each modelSteps as step, i}
        <div class="model-node">
          <span>{step.label}</span>
          <strong>{step.title}</strong>
          <p>{step.body}</p>
        </div>
        {#if i < modelSteps.length - 1}
          <span class="model-rail" aria-hidden="true"></span>
        {/if}
      {/each}
    </div>
  </section>

  <section class="section" aria-labelledby="guides-title">
    <div class="section-head">
      <p class="eyebrow">Start here</p>
      <h2 id="guides-title">One place for users and makers.</h2>
    </div>
    <div class="guide-list">
      {#each guides as guide}
        <article class="guide-row">
          <div>
            <h3>{guide.title}</h3>
            <p>{guide.body}</p>
          </div>
          <a href={guide.href}>{guide.cta}</a>
        </article>
      {/each}
    </div>
  </section>

  <section class="section promise" aria-labelledby="promise-title">
    <div class="section-head">
      <p class="eyebrow">Privacy promise</p>
      <h2 id="promise-title">Shippie never tracks or sees the data inside your apps.</h2>
    </div>
    <p>
      Apps can be powerful without becoming surveillance. Shippie should make privacy feel ordinary: clear app checks, obvious data movement, offline access where possible, and no hidden analytics path into personal app state.
    </p>
  </section>

  <section class="section" aria-labelledby="faq-title">
    <div class="section-head">
      <p class="eyebrow">FAQs</p>
      <h2 id="faq-title">Short answers, plain English.</h2>
    </div>
    <div class="faq-list">
      {#each faqs as item}
        <details class="faq-row">
          <summary>{item.q}</summary>
          <p>{item.a}</p>
        </details>
      {/each}
    </div>
  </section>

  <section class="contact-band" aria-labelledby="contact-title">
    <div>
      <p class="eyebrow">Open work</p>
      <h2 id="contact-title">Private, portable, and inspectable by design.</h2>
      <p>
        Read the source, ship a small app, or send a note when something feels unclear. The platform should become easier to trust the closer you look.
      </p>
      <div class="source-links">
        <a href="https://github.com/shippie-app/shippie">Source</a>
        <a href="https://github.com/shippie-app/shippie/blob/main/CONTRIBUTING.md">Contribute</a>
        <a href="/docs/privacy">Privacy</a>
        <a href="/docs/security">Security</a>
        <a href="/docs/terms">Terms</a>
      </div>
    </div>
    <button type="button" class="contact-button" onclick={() => (contactOpen = true)}>
      Contact Shippie
    </button>
  </section>
</main>

<FeedbackSheet open={contactOpen} onClose={() => (contactOpen = false)} initialType="help" />

<style>
  .docs-page {
    max-width: 980px;
    margin: 0 auto;
    padding: var(--space-2xl) clamp(1.25rem, 4vw, 3.5rem) var(--space-3xl);
    color: var(--text);
  }

  .hero {
    display: grid;
    gap: var(--space-md);
    margin-bottom: var(--space-2xl);
  }

  .eyebrow {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    margin: 0;
    font-family: var(--font-mono, var(--lumen-mono));
    font-size: var(--text-caption);
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--sunset, var(--lumen-sunset));
  }

  .eyebrow img { display: block; }

  h1,
  h2,
  h3 {
    margin: 0;
    font-family: var(--font-heading, var(--lumen-serif));
    letter-spacing: 0;
  }

  h1 {
    max-width: 760px;
    font-size: clamp(3rem, 8vw, 5.7rem);
    line-height: 0.95;
  }

  h2 {
    font-size: clamp(1.8rem, 4vw, 3rem);
    line-height: 1.02;
    max-width: 760px;
  }

  h3 {
    font-size: var(--text-lede);
    line-height: 1.15;
  }

  p {
    margin: 0;
    color: var(--text-secondary);
    line-height: 1.65;
  }

  .whitepaper {
    display: grid;
    gap: 0.7rem;
    max-width: 760px;
    padding-top: var(--space-md);
    border-top: 1px solid var(--border-light, var(--lumen-rule));
  }

  .whitepaper-kicker {
    font-family: var(--font-mono, var(--lumen-mono));
    font-size: var(--text-caption);
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--text);
  }

  .system-band {
    display: grid;
    grid-template-columns: minmax(0, 0.9fr) minmax(340px, 1.1fr);
    gap: clamp(1.5rem, 4vw, 3rem);
    align-items: center;
    padding: var(--space-xl) 0;
    border-top: 1px solid var(--border-light, var(--lumen-rule));
    border-bottom: 1px solid var(--border-light, var(--lumen-rule));
  }

  .system-copy {
    display: grid;
    gap: var(--space-md);
  }

  .system-graphic {
    display: grid;
    grid-template-columns: 1fr auto 1fr auto 1fr;
    align-items: stretch;
    gap: 10px;
  }

  .model-node {
    min-height: 190px;
    display: grid;
    align-content: start;
    gap: 9px;
    padding: 16px;
    border: 1px solid var(--border-light, var(--lumen-rule));
    border-radius: 18px;
    background: color-mix(in srgb, var(--surface) 88%, white);
  }

  .model-node span {
    font-family: var(--font-mono, var(--lumen-mono));
    font-size: var(--text-caption);
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--sunset, var(--lumen-sunset));
  }

  .model-node strong {
    font-family: var(--font-heading, var(--lumen-serif));
    font-size: var(--text-heading);
    line-height: 1;
  }

  .model-node p {
    font-size: var(--text-small);
    line-height: 1.5;
  }

  .model-rail {
    align-self: center;
    width: 34px;
    height: 1px;
    background: var(--sunset, var(--lumen-sunset));
    opacity: 0.65;
  }

  .section {
    padding: var(--space-2xl) 0 0;
  }

  .section-head {
    display: grid;
    gap: 0.55rem;
    margin-bottom: var(--space-lg);
  }

  .guide-list,
  .faq-list {
    border-top: 1px solid var(--border-light, var(--lumen-rule));
  }

  .guide-row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: var(--space-lg);
    align-items: center;
    padding: var(--space-lg) 0;
    border-bottom: 1px solid var(--border-light, var(--lumen-rule));
  }

  .guide-row div {
    display: grid;
    gap: 0.35rem;
  }

  .guide-row a,
  .contact-button,
  .source-links a {
    min-height: var(--touch-min, 44px);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border: 1px solid var(--border-light, var(--lumen-rule));
    border-radius: var(--lumen-r-pill, 999px);
    background: transparent;
    color: var(--text);
    font: inherit;
    font-size: var(--text-small);
    font-weight: 700;
    text-decoration: none;
    cursor: pointer;
  }

  .guide-row a {
    padding: 0 1rem;
    white-space: nowrap;
  }

  .guide-row a:hover,
  .guide-row a:focus-visible,
  .contact-button:hover,
  .contact-button:focus-visible,
  .source-links a:hover,
  .source-links a:focus-visible {
    border-color: var(--sunset, var(--lumen-sunset));
    outline: none;
  }

  .promise {
    max-width: 820px;
  }

  .faq-row {
    border-bottom: 1px solid var(--border-light, var(--lumen-rule));
    padding: 0;
  }

  .faq-row summary {
    min-height: 58px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-md);
    cursor: pointer;
    font-family: var(--font-heading, var(--lumen-serif));
    font-size: var(--text-lede);
    list-style: none;
  }

  .faq-row summary::-webkit-details-marker { display: none; }

  .faq-row summary::after {
    content: "+";
    width: 28px;
    height: 28px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border: 1px solid var(--border-light, var(--lumen-rule));
    border-radius: 999px;
    font-family: var(--font-mono, var(--lumen-mono));
    font-size: 16px;
    color: var(--sunset, var(--lumen-sunset));
    flex: 0 0 auto;
  }

  .faq-row[open] summary::after { content: "-"; }

  .faq-row p {
    max-width: 720px;
    padding: 0 0 var(--space-md);
  }

  .contact-band {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: var(--space-lg);
    align-items: end;
    margin-top: var(--space-2xl);
    padding: var(--space-xl) 0 0;
    border-top: 1px solid var(--border-light, var(--lumen-rule));
  }

  .contact-band > div {
    display: grid;
    gap: var(--space-md);
  }

  .contact-button {
    padding: 0 1.1rem;
    background: var(--text);
    border-color: var(--text);
    color: var(--bg);
  }

  .source-links {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .source-links a {
    min-height: 38px;
    padding: 0 0.85rem;
  }

  @media (max-width: 820px) {
    .system-band,
    .contact-band,
    .guide-row {
      grid-template-columns: 1fr;
    }

    .system-graphic {
      grid-template-columns: 1fr;
    }

    .model-rail {
      width: 1px;
      height: 22px;
      justify-self: center;
    }

    .guide-row a,
    .contact-button {
      justify-self: start;
    }
  }

  @media (max-width: 640px) {
    .docs-page {
      padding-left: calc(1rem + var(--safe-left));
      padding-right: calc(1rem + var(--safe-right));
    }

    h1 {
      font-size: clamp(2.7rem, 16vw, 4rem);
    }

    .model-node {
      min-height: auto;
    }
  }
</style>
