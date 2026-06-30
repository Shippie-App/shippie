import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
// Single source of truth for "what you can ship" — see accepted-types.ts. The
// Ship UI, the server validator, and this doc all read from here so the three
// can never drift. Do NOT re-type extension lists below; derive them.
import { ACCEPTED_FILE_GROUPS, ACCEPTED_SUMMARY } from '$lib/drops/accepted-types';

type DocsPage = {
  title: string;
  eyebrow: string;
  description: string;
  updated: string;
  sections: Array<{
    title: string;
    body: string[];
    bullets?: string[];
  }>;
  links?: Array<{ href: string; label: string }>;
};

const updated = 'June 11, 2026';

const pages: Record<string, DocsPage> = {
  privacy: {
    title: 'Privacy',
    eyebrow: 'For users',
    description: 'How Shippie treats your apps, app data, accounts, and local device storage.',
    updated,
    sections: [
      {
        title: 'The short version',
        body: [
          'Shippie is built around apps that work on your device first. Primary app data is created and stored inside your browser or home-screen app by default. Shippie does not need that content to list or launch apps.',
          'We collect the platform data needed to run Shippie: account identity if you sign in, app/deploy metadata for makers, operational logs, security events, product telemetry such as launches or home-screen guide interactions, and optional encrypted backup, sync, relay, or private-space payloads when those features are enabled.',
        ],
      },
      {
        title: 'Controller and contact',
        body: [
          'For launch, Shippie is the controller for platform account, marketplace, deploy, analytics, support, and operational data it decides to collect. Makers may be responsible for their own app content, external services, and private workflows.',
          'Contact hello@shippie.app for privacy questions, access, correction, export, deletion, or objection requests about data Shippie servers hold.',
        ],
      },
      {
        // claim:device-data verified-by:prove-local-data-contract
        title: 'What stays on your device',
        body: [
          'App content such as recipes, trip notes, journals, counters, drawings, and local files belongs to the app and the device where you created it unless the app clearly asks to connect, share, export, sync, relay, or back up.',
        ],
        bullets: [
          'Local storage, IndexedDB, Cache Storage, OPFS, and service-worker caches are controlled by your browser.',
          'The Your Data panel helps you inspect, export, move, or clear Shippie-managed local storage on that device.',
          'Deleting local browser data can remove local-only app data. Export first when the data matters.',
        ],
      },
      {
        title: 'What Shippie servers may receive',
        body: [
          'The platform receives requests needed to serve shippie.app, app listings, app packages, public pages, invite links, auth flows, and maker dashboards.',
        ],
        bullets: [
          'Account information when you sign in, such as email, display name, avatar, and provider identifiers.',
          'Maker app metadata, package hashes, scan results, deploy status, visibility settings, and public listing content.',
          'Operational logs, abuse-prevention signals, rate-limit events, and aggregate usage signals needed to keep the service reliable.',
          'Capability proof events when an app or wrapper reports that a feature worked, such as home-screen launch, offline load, or local data export.',
          // claim:sealed-backup verified-by:prove-sealed-cloud
          'Encrypted backup, sealed document, relay, or private-space payloads and their technical metadata when you choose features that need Shippie to store or relay sealed data.',
        ],
      },
      {
        title: 'Your controls',
        body: [
          'You can use local apps without signing in. When an app exposes Your Data, use that panel to inspect local storage, disclosed connections, available export or restore options, and device-only wipe controls.',
          'For account deletion, access, correction, export, or privacy questions about data Shippie servers hold, contact hello@shippie.app from the email tied to the account.',
        ],
      },
      {
        title: 'Children',
        body: [
          'Shippie is not directed to children under 13. If you believe a child under 13 has provided account information to Shippie, contact hello@shippie.app so we can review and remove it where required.',
        ],
      },
      {
        title: 'Third-party apps',
        body: [
          'A public Shippie listing must pass the Local App policy scanner before it publishes. That scanner blocks common cloud databases, third-party auth, trackers, ads, insecure connections, and bundled secrets.',
          'Static scanning is still not perfect proof. Check an app detail page or Your Data for capability badges, disclosed connection domains, and proof status before relying on it with sensitive data.',
        ],
      },
      {
        title: 'Ship',
        body: [
          // claim:sealed-zk verified-by:prove-sealed-drop
          'A sealed shipped item is encrypted in your browser with AES-256-GCM. The key lives only in the URL fragment, which browsers never send to the server, so Shippie stores and serves only ciphertext and cannot read it. The honest caveat: anyone who has the full link has the key and can read it, so treat a sealed link like a password.',
          // claim:shareable-public
          'A shareable shipped item is a public web page that Shippie serves and can read, because it is public by design. Shareable items are scanned for secrets and phishing patterns on upload. All shipped items are ephemeral and expire automatically (24 hours anonymous, up to 7 days signed in).',
        ],
        bullets: [
          'Report a public shipped item with the report control or via /api/drops/[id]/report.',
          'For abuse, copyright, or takedown, contact hello@shippie.app.',
        ],
      },
      {
        title: 'Contact',
        body: [
          'For privacy questions, data requests, or concerns about a listed app, contact hello@shippie.app.',
        ],
      },
    ],
    links: [
      { href: '/docs/security', label: 'Security model' },
      { href: '/docs/drops', label: 'How Ship works' },
      { href: '/apps?section=data', label: 'Open Your Data' },
    ],
  },
  terms: {
    title: 'Terms',
    eyebrow: 'For everyone',
    description: 'The practical rules for using, launching, and sharing apps on Shippie.',
    updated,
    sections: [
      {
        title: 'Using Shippie',
        body: [
          'You can browse and run many Shippie apps on this device. Add a phrase when you want backup, restore, and sync; use maker access when you want to ship apps, manage private access, publish listings, or use dashboard features.',
          'Do not use Shippie to harm people, distribute malware, exfiltrate data, spam users, violate law, or bypass platform security boundaries.',
          'Shippie is not directed to children under 13. Do not create an account or deploy apps if you are not old enough to do so under the laws that apply to you.',
        ],
      },
      {
        title: 'Shipping apps',
        body: [
          'Makers keep ownership of their code and content. By deploying to Shippie, you give Shippie permission to host, scan, wrap, package, cache, display, and serve your app so users can open it.',
          'You are responsible for the rights to your app, its dependencies, its content, and any services it contacts.',
        ],
        bullets: [
          'Public listings must be honest about what the app does.',
          'Private apps must not rely on obscurity as their only security model.',
          'Apps that attempt to steal data, hide network behavior, or attack the Apps runtime may be removed.',
        ],
      },
      {
        title: 'Ship',
        body: [
          // claim:sealed-zk verified-by:prove-sealed-drop
          'Ship lets you publish a single digital artefact as a short-lived link. Sealed shipped items are encrypted in your browser and Shippie cannot read them; shareable items are public pages Shippie can read and scans for secrets and phishing. All shipped items expire automatically.',
          'You are responsible for the content you ship and for who you share a sealed link with. Because a sealed link contains the decryption key, anyone you give the link to can read the shipped item.',
        ],
      },
      {
        title: 'Acceptable use',
        body: [
          'Do not use Shippie — including apps, listings, shipped items, and shared links — for phishing, credential harvesting, malware distribution, or any illegal content or activity.',
          'Shippie removes violating shipped items and apps and may suspend or terminate accounts that break these rules. A suspended shipped item stops serving immediately.',
        ],
      },
      {
        title: 'Copyright and abuse',
        body: [
          'To report content that infringes your copyright (DMCA or equivalent), or to report phishing, malware, or other abuse, contact hello@shippie.app with the URL and a description of the issue. Shippie will review and may remove or suspend the content.',
        ],
      },
      {
        title: 'Local data and backups',
        body: [
          'Shippie provides on-device platform features, but local data can still be lost if a device is cleared, a browser profile is deleted, storage is evicted, or a user removes the home-screen app.',
          // claim:sealed-backup verified-by:prove-sealed-cloud
          'Use export, transfer, or backup flows for important data. Backup, sync, relay, and private spaces are optional features that may store or move sealed data plus technical metadata.',
        ],
      },
      {
        title: 'Paid plans during launch',
        body: [
          'Paid professional and team plans are handled manually during launch. Prices, scope, support levels, and billing cadence must be confirmed in writing before work starts.',
          'If something is wrong with a paid launch engagement, contact hello@shippie.app. We will review refund or credit requests case by case unless a written order form says otherwise.',
        ],
      },
      {
        title: 'Availability',
        body: [
          'Shippie is offered as-is during launch. We work to keep the platform available and safe, but we may change, limit, suspend, or remove features and listings to protect users and the service.',
        ],
      },
      {
        title: 'Contact',
        body: [
          'For terms questions, contact hello@shippie.app. For abuse, phishing, malware, or copyright takedown, contact hello@shippie.app.',
        ],
      },
    ],
    links: [
      { href: '/docs/privacy', label: 'Privacy' },
      { href: '/docs/security', label: 'Security' },
      { href: '/docs/drops', label: 'How Ship works' },
    ],
  },
  security: {
    title: 'Security',
    eyebrow: 'Trust model',
    description: 'How Shippie isolates apps, verifies packages, and handles vulnerability reports.',
    updated,
    sections: [
      {
        title: 'Security model',
        body: [
          'Shippie treats each app as untrusted until the platform can verify how it should run. The Apps shell uses iframe boundaries, package receipts, app metadata, and explicit bridge APIs so apps ask for capabilities instead of reaching across the shell.',
        ],
      },
      {
        title: 'What we check',
        body: [
          'The platform scans deploys and generated packages for device support, external domains, local-data signals, security posture, and Apps compatibility. Runtime proof badges are earned only after Shippie observes a capability working on real devices.',
        ],
        bullets: [
          'Package hashes and package metadata help users identify the version they opened.',
          'External domains and declared permissions are surfaced on app detail pages where available.',
          'Private-space invites and app grants are scoped rather than global account permissions.',
        ],
      },
      {
        title: 'Responsible disclosure',
        body: [
          'Please report suspected vulnerabilities to hello@shippie.app. Include affected URLs, reproduction steps, expected impact, and whether you accessed any data that was not yours.',
          'Do not run destructive tests, exfiltrate user data, interrupt service, or publicly disclose an issue before we have had a reasonable chance to investigate and fix it.',
        ],
      },
      {
        title: 'Ship security model',
        body: [
          // claim:sealed-zk verified-by:prove-sealed-drop
          'Sealed shipped items are end-to-end in the sense that the content is encrypted in the browser with AES-256-GCM and Shippie cannot read the ciphertext — the key lives only in the URL fragment and is never sent to the server. The ciphertext is bound to a client sealId via AES-GCM additional authenticated data, so it cannot be transplanted under another seal. Decrypted content renders in a sandbox="allow-scripts" iframe with connect-src none, so it cannot phone home. The caveat is that the key is in the link: anyone with the link can read the item, so a sealed link should be treated like a password.',
          // claim:shareable-public
          'Shareable shipped items are public pages Shippie can read by design. They are served from an isolated per-item origin with a hardened CSP (connect-src self, form-action none, a sandbox directive, report-uri) and scanned on upload for secrets and phishing — a risk signal, not a guarantee.',
        ],
        bullets: [
          'Abuse handling: user reporting via /api/drops/[id]/report, an admin kill switch that suspends an item to a 451 on the next request, and automatic expiry.',
          'Takedown and abuse contact: hello@shippie.app.',
        ],
      },
      {
        title: 'Current launch posture',
        body: [
          'Shippie is a web app platform. Browser isolation, Cloudflare Workers, package metadata, local storage boundaries, and user-visible capability surfaces are the core protections. Native app-store review is not part of the launch model.',
          'No platform can guarantee absolute security. Shippie reduces default cloud exposure, makes data movement visible, and treats vulnerability reports as launch-critical.',
        ],
      },
    ],
    links: [
      { href: '/docs/what-is-local', label: 'What local means' },
      { href: '/docs/drops', label: 'How Ship works' },
      { href: '/docs/privacy', label: 'Privacy' },
    ],
  },
  install: {
    title: 'Add Shippie to your home screen',
    eyebrow: 'For users',
    description: 'Optional home-screen setup for iPhone, Android, and desktop.',
    updated,
    sections: [
      {
        title: 'iPhone and iPad',
        body: [
          'Open shippie.app in Safari. Tap the Share button in the browser toolbar, scroll to Add to Home Screen, then confirm Add.',
          'iOS does not let websites open this prompt directly, so Shippie keeps the guide here instead of interrupting your first visit.',
        ],
        bullets: [
          'Use Safari, not an in-app browser, for the most reliable home-screen setup.',
          'After adding it, open Shippie from the home-screen icon for standalone Apps.',
          'If the icon opens Safari instead of standalone mode, remove it and add it again from Safari.',
        ],
      },
      {
        title: 'Android',
        body: [
          'Open shippie.app in Chrome or another app-capable browser. If Chrome offers a prompt, accept it. If no prompt appears, open the browser menu and choose Add to Home screen or Install app.',
        ],
      },
      {
        title: 'Desktop',
        body: [
          'Open shippie.app in Chrome, Edge, or another desktop browser that supports app windows. Use the address-bar icon or browser menu to add Shippie.',
        ],
      },
      {
        title: 'After setup',
        body: [
          'The home-screen app starts at Apps. Your saved apps, recent apps, and local device data stay tied to the browser profile or app storage on that device.',
        ],
      },
    ],
    links: [
      { href: '/apps', label: 'Open Apps' },
      { href: '/docs/what-is-local', label: 'What local means' },
    ],
  },
  'what-is-local': {
    title: 'What local means',
    eyebrow: 'For users',
    description: 'The Local App promise, capabilities, and reference-data rule on Shippie.',
    updated,
    sections: [
      {
        title: 'Local App',
        body: [
          'A Shippie app keeps its primary working data on your device. It may still download the app package, icons, fonts, or updates from Shippie, but the meaningful content you create stays in browser-managed storage unless you export, back up, or share it.',
        ],
      },
      {
        title: 'Capabilities',
        body: [
          'Capabilities are facts about a local app: works offline, secure backup, reference data used, local AI, private relay via Shippie, shares with my apps, local database, and local files.',
        ],
      },
      {
        title: 'Reference data',
        body: [
          'Reference data may come in. User data does not go out. Weather, exchange rates, and public scores are fine when personal context is not sent to the external service.',
        ],
      },
      {
        title: 'How to read a listing',
        body: [
          'Look at the app detail page for capability badges, proof status, disclosed connection domains, and any review warnings. Quiet apps are not labelled as local-only; Shippie only raises a signal when something extra is connected.',
        ],
      },
    ],
    links: [
      { href: '/docs/privacy', label: 'Privacy' },
      { href: '/docs/security', label: 'Security' },
    ],
  },
  build: {
    title: 'Build with Shippie',
    eyebrow: 'For makers',
    description: 'The launch path for uploading or shipping a local app.',
    updated,
    sections: [
      {
        title: 'Fast path',
        body: [
          'Start at Ship. Upload a built local app, deploy with CLI, or use MCP from your editor. New apps start unlisted by default so you can test with real users before asking for public discovery.',
        ],
      },
      {
        title: 'What Shippie adds',
        body: [
          'Shippie turns a web app into a phone-ready local app with package metadata, short share URLs, app detail pages, local-data surfaces, feedback, deploy history, and launch telemetry.',
          'The link you share is short: shippie.app/your-slug. The internal runtime may still use technical paths or a private runtime origin, but those are plumbing, not maker copy.',
        ],
      },
    ],
    links: [
      { href: '/ship?type=app', label: 'Ship an app' },
      { href: '/docs/convert-to-shippie', label: 'Convert an existing app' },
      { href: '/docs/what-to-build', label: 'What to build' },
      { href: '/docs/cli', label: 'CLI and MCP' },
      { href: '/docs', label: 'Docs home' },
    ],
  },
  'convert-to-shippie': {
    title: 'Convert an existing app to Shippie',
    eyebrow: 'For makers',
    description: 'A practical route from Supabase, Vercel, iOS, Android, or AI-built prototypes to a testable Shippie app.',
    updated,
    sections: [
      {
        title: 'The promise',
        body: [
          'If your app already runs in a browser, Shippie should be a fast conversion path: classify it, replace hosted user-data paths with local primitives, build a static bundle, deploy unlisted, then gather feedback from real users immediately.',
          'If your app is native-only, do not upload an IPA or APK. Extract the product loop into a mobile web/PWA shell first, then use Shippie for the testable web app. Native store packaging can come later.',
        ],
      },
      {
        title: 'Fit check',
        body: [
          'Run the classifier before rewriting. It tells you whether the project is a Local App candidate, a connected app that needs disclosures, or a cloud app that should stay on Supabase/Vercel until its data model changes.',
        ],
        bullets: [
          'npx @shippie/cli classify .',
          'npx @shippie/cli localize-plan .',
          'npx @shippie/cli data doctor .',
        ],
      },
      {
        title: 'Supabase apps',
        body: [
          'Keep Supabase only for reference data or explicit connected features. For core user content, move tables to shippie.local.db, storage uploads to shippie.local.files, and auth-dependent owner rows to local identity or private-space membership.',
          'The localize plan can suggest patches for basic Supabase queries, storage calls, and common auth patterns. RPC, realtime, edge functions, admin clients, RLS-heavy workflows, and server-only secrets need a manual redesign before deploy.',
        ],
      },
      {
        title: 'Vercel and Next apps',
        body: [
          'Export the interactive app as static web output where possible. Client-side React, Svelte, Vue, Astro, and plain HTML bundles are natural fits. Server actions, API routes, middleware, cron jobs, and secret-backed integrations must become local SDK calls, disclosed reference-data calls, or separate services outside the Shippie Local App promise.',
          'Typical command path: build or export to dist, build, or out; zip that folder; deploy unlisted; then review the App Flight Recorder before sharing widely.',
        ],
      },
      {
        title: 'iOS and Android apps',
        body: [
          'For a native app, identify the smallest loop users can test in a browser: onboarding, creation, saving, sharing, feedback, or a single game/workflow. Build that loop as a PWA-style web app and deploy it to Shippie first.',
          'Use browser equivalents for camera, files, haptics, clipboard, share, local storage, offline cache, and install. Be honest about platform gaps such as iOS background work, Web Bluetooth, and long-running offline AI.',
        ],
      },
      {
        title: 'AI-assisted conversion loop',
        body: [
          'Ask your coding agent to run the classifier, produce the localize plan, apply only safe patches, and leave hard cloud features as explicit decisions. Then build, deploy unlisted, open the short URL on a phone, and collect feedback from the first testers.',
        ],
        bullets: [
          'npx @shippie/cli deploy ./dist --slug your-app --unlisted --watch',
          'npx @shippie/cli logs your-app',
          'Share https://shippie.app/your-app with testers, not the runtime or maker dashboard URL.',
        ],
      },
      {
        title: 'Ready for public',
        body: [
          'Promote only after the app works on a real phone, has useful app-specific share metadata, has no hidden data exits, and has at least one round of tester feedback. Public is a launch decision, not the default deployment state.',
        ],
      },
    ],
    links: [
      { href: '/ship?type=app', label: 'Ship an app' },
      { href: '/docs/what-to-build', label: 'What works well' },
      { href: '/docs/cli', label: 'CLI and MCP' },
    ],
  },
  'what-to-build': {
    title: 'What to build on Shippie',
    eyebrow: 'For makers',
    description: 'App ideas and product shapes that fit Shippie before launch.',
    updated,
    sections: [
      {
        title: 'Best fit',
        body: [
          'Shippie is strongest for apps that are personal, situational, shareable, and useful before they have a backend team. Think small apps people can open instantly, keep on their phone, and trust with meaningful data.',
        ],
        bullets: [
          'Personal utilities: trackers, planners, calculators, journals, checklists, workouts, recipes, budgets, decision apps.',
          'Event and group apps: sweepstakes, match-day games, classroom apps, wedding/weekend planners, venue apps, private-room utilities.',
          'Creative and AI apps: image sorting, writing helpers, local transcription, moodboards, prompt toys, lightweight editors.',
          'Games: daily puzzles, party games, async challenges, local scoreboards, offline-first game loops with optional sync.',
        ],
      },
      {
        title: 'Use the Shippie advantage',
        body: [
          'Build things that get better because they are local, private, fast to share, and easy to remix. A good Shippie app should have a clear first action in ten seconds and a reason to send a link to one specific person.',
        ],
        bullets: [
          'Offline mode for the core loop.',
          'A share card or invite link that carries the app result, not generic Shippie copy.',
          'A local database or files model the user can inspect/export.',
          'Feedback built into the first tester loop.',
        ],
      },
      {
        title: 'Usually not a fit',
        body: [
          'Do not force every app into Shippie. If the product is mostly server-side collaboration, payments, account-based SaaS, enterprise admin, or a social network whose value is the central database, it may need a cloud platform first.',
          'You can still use Shippie for a companion, prototype, offline mode, or feedback build of that product.',
        ],
      },
      {
        title: 'Launch process',
        body: [
          'The default maker process is: classify, localize, build, deploy unlisted, test on phone, gather feedback, fix, then promote. The short URL is the user path; Maker and Flight Recorder are the maker path.',
        ],
      },
    ],
    links: [
      { href: '/docs/convert-to-shippie', label: 'Convert an existing app' },
      { href: '/docs/build', label: 'Build guide' },
      { href: '/ship?type=app', label: 'Ship an app' },
    ],
  },
  cli: {
    title: 'CLI and MCP',
    eyebrow: 'For makers',
    description: 'Ship from your terminal, editor, or agent without leaving your build loop.',
    updated,
    sections: [
      {
        title: 'What it is',
        body: [
          'CLI and MCP use the same deploy path as the browser upload. You build a static bundle, Shippie scans it, uploads the package, and makes the app available from its live URL and Apps listing.',
          'Use the browser form when you want the simplest path. Use CLI or MCP when you are already working from a repo, editor, or automated agent.',
        ],
      },
      {
        title: 'Fast path',
        body: [
          'Build your app to dist, build, out, or another static output folder. Then run shippie deploy with the output path and slug you want to claim.',
        ],
        bullets: [
          'Example: shippie deploy ./dist --slug my-app.',
          'Private trials can be claimed later from Maker.',
          'Remixes should include the remix source so lineage stays visible.',
        ],
      },
      {
        title: 'What gets blocked',
        body: [
          'Shippie hosts static local apps. Server routes, bundled secrets, hidden trackers, ad code, unsafe network calls, and undisclosed user-data exits are blocked or flagged before publish.',
          'External reference data is allowed when it is disclosed cleanly and does not send personal app content out by surprise.',
        ],
      },
      {
        title: 'After deploy',
        body: [
          'Open the live URL to test the app, save it to Apps when you want it close, and use Maker for deploy history, visibility, feedback, access, and updates.',
        ],
      },
    ],
    links: [
      { href: '/ship?type=app', label: 'Ship an app' },
      { href: '/maker/apps', label: 'Maker apps' },
      { href: '/docs/build', label: 'Build guide' },
    ],
  },
  remix: {
    title: 'Remix apps',
    eyebrow: 'For makers',
    description: 'How makers opt into remixing, and how remixers preserve source lineage.',
    updated,
    sections: [
      {
        title: 'Maker opt-in',
        body: [
          'A maker must explicitly mark an app as remixable before Shippie exposes remix handoff commands. The app must be public, have a source repository URL, have a license, and set remix_allowed to true.',
          'For zip, upload, CLI, and MCP deploys, put source_repo, license, and remix_allowed in shippie.json.',
        ],
        bullets: [
          'source_repo should be an HTTPS repository URL that users can read.',
          'license should be a short SPDX-style identifier such as MIT, Apache-2.0, or AGPL-3.0.',
          'remix_allowed is false by default. A remix is not automatically remixable unless its maker opts in again.',
        ],
      },
      {
        title: 'Remixer flow',
        body: [
          'Start with the remix handoff. It returns the source repo, license, fork URL when available, and exact deploy arguments needed to preserve lineage.',
          'After editing and rebuilding, deploy with --remix or remix_from. Shippie validates the original app is still remixable, records the parent app/version, and keeps the new maker as the owner of the new slug.',
        ],
        bullets: [
          'CLI: shippie remix recipe-saver, then shippie deploy ./dist --slug recipe-saver-remix --remix recipe-saver.',
          'MCP: call remix_info first, then deploy with remix_from.',
          'Workspaces: set remixFrom on each app entry that descends from an existing app.',
        ],
      },
      {
        title: 'Deploy paths',
        body: [
          'Zip upload, trial deploys, GitHub deploys, workspaces, and MCP deploys all preserve remix lineage when a remix source is supplied.',
          'Trial deploys are useful for quick experiments, but claiming the slug is still required for long-lived ownership.',
        ],
      },
    ],
    links: [
      { href: '/docs', label: 'Docs home' },
      { href: '/ship?type=app', label: 'Ship an app' },
    ],
  },
  why: {
    title: 'Why Shippie',
    eyebrow: 'For teams',
    description: 'Why small apps should be launchable, phone-ready, and clear about data by default.',
    updated,
    sections: [
      {
        title: 'The thesis',
        body: [
          'Teams and individuals need small software that behaves like an app without waiting for an app store, a procurement cycle, or a cloud platform redesign.',
          'Shippie packages local apps into phone-ready experiences, keeps local data visible, and gives builders a path from one-off utility to trusted product.',
        ],
      },
      {
        title: 'The launch promise',
        body: [
          'Open Apps, run the app, add it to your phone later if it earns the spot, and understand where your data lives before you trust it.',
        ],
      },
    ],
    links: [
      { href: '/docs', label: 'Read the white paper' },
      { href: '/docs/install', label: 'Home-screen guide' },
    ],
  },
  pro: {
    title: 'Shippie Pro',
    eyebrow: 'For teams',
    description: 'Apps for sensitive work, with explicit backup, sync, relay, and service boundaries.',
    updated,
    sections: [
      {
        title: 'Launch posture',
        body: [
          'Pro is handled manually during launch. If your team needs private deployment support, regulated workflow review, or a custom rollout, contact hello@shippie.app.',
          'The promise is not magic compliance. It is a reviewable data-flow story: primary app data starts on the device, and any backup, sync, relay, external AI, or hosted service use should be visible before a team relies on it.',
        ],
      },
      {
        title: 'What teams can review',
        body: [
          // claim:sealed-backup verified-by:prove-sealed-cloud
          'App runtime assets, declared capabilities, connection badges, storage behavior, sealed backup and sync posture, and export/delete paths.',
          'Where a workflow is regulated, Shippie materials are review inputs, not legal advice or a substitute for your own compliance assessment.',
        ],
      },
    ],
    links: [
      { href: '/ship?type=app', label: 'Ship an app' },
      { href: '/docs/security', label: 'Security' },
      { href: '/docs/privacy', label: 'Privacy' },
    ],
  },
  drops: {
    title: 'How Ship works',
    eyebrow: 'For everyone',
    // claim:sealed-zk verified-by:prove-sealed-drop
    description:
      'Publish a single digital artefact — a page, an SVG, a one-file app — as a short-lived link, sealed or shareable.',
    updated,
    sections: [
      {
        title: 'What a shipped item is',
        body: [
          'A shipped item is the rawest unit on Shippie: a single lightweight artefact — a web page, an image, a PDF, an audio or video clip, a document, a data file, or a one-file app — published as a short link without packaging it, listing it in Apps, or signing anyone up.',
          'Ship is for handing one thing to one person quickly. Shipped items are not apps, they are not listed, and they expire on their own.',
          'Ship is a lightweight publisher, not file storage. Almost anything web-renderable works and gets a beautiful link with a built-in viewer. Apps and installers (.exe, .dmg, .apk and the like) are refused — we publish, we don’t store.',
        ],
      },
      {
        title: 'Create a shipped item',
        body: [
          'Open Ship, choose your file or paste your content, pick a privacy mode, and you get a short link to share. Most shipped items publish in well under a minute.',
          'You can also ship without the UI, straight from a script or agent, via the Ship API — see the Ship API reference linked below.',
        ],
      },
      {
        title: 'What you can ship',
        // NOTE: this list is derived from ACCEPTED_FILE_GROUPS in
        // src/lib/drops/accepted-types.ts (the single source of truth shared by
        // the UI picker, the server validator, and this doc). Don't hand-edit
        // the extensions here — change accepted-types.ts and they update.
        body: [ACCEPTED_SUMMARY],
        bullets: ACCEPTED_FILE_GROUPS.map(
          (group) => `${group.label}: ${group.note} (${group.extensions.join(', ')})`,
        ),
      },
      {
        title: 'How a shipped item looks at its link',
        body: [
          'Open the share link and the artefact renders right there. Images open in a clean viewer. PDFs, text, audio, and video open inline when the browser supports them. HTML opens in a sandboxed preview. Unknown files show one clear Download button.',
          'The main link is always a Shippie viewer URL. Download is explicit, inside the viewer, after the browser has opened the shipped item.',
        ],
      },
      {
        title: 'Sealed vs shareable',
        body: [
          // claim:sealed-zk verified-by:prove-sealed-drop
          'Sealed shipped items are encrypted in your browser with AES-256-GCM. The key is generated on your device and lives only in the URL fragment (the part after #key=), which browsers never send to the server. Shippie stores and serves only ciphertext and cannot read the item. The decrypted content is rendered in a locked-down sandbox iframe with no network access, so it cannot phone home.',
          // claim:shareable-public
          'Shareable shipped items are public web pages that Shippie serves and can read, because they are public by design. They are served from an isolated per-item origin with a hardened Content-Security-Policy and are scanned on upload for secrets and for phishing and credential-harvesting patterns — a risk signal, not a guarantee.',
        ],
        // claim:sealed-zk verified-by:prove-sealed-drop
        bullets: [
          'Honest caveat: a sealed link contains the key, so anyone with the link can read the shipped item. The full URL can be saved in browser history or tab-sync. Treat a sealed link like a password.',
          'A sealed link grants access to all current and future versions of that shipped item. To revoke access, delete it and ship a new one.',
          // claim:sealed-zk verified-by:prove-sealed-drop
          'Choose sealed when the content is private; choose shareable when you want a public, scannable page.',
        ],
      },
      {
        title: 'Expiry',
        body: [
          'Shipped items are ephemeral by default. An anonymous shipped item lives for 24 hours. A signed-in shipped item can be kept for up to 7 days. After that it expires automatically and stops serving.',
        ],
      },
      {
        title: 'Versioning and rollback',
        body: [
          'You can publish a new version of a shipped item at the same link. Previous versions are kept so you can roll back to an earlier one.',
          // claim:sealed-zk verified-by:prove-sealed-drop
          'For sealed items, the link grants access to whichever version is active — including future versions — so deleting and re-shipping is the way to cut off an old recipient.',
        ],
      },
      {
        title: 'Reporting and takedown',
        body: [
          'Anyone can report a public shipped item. Reports go to Shippie via the report control on the item and the /api/drops/[id]/report endpoint.',
          'Admins can suspend a shipped item with a kill switch: a suspended item returns a 451 on the very next request, and the serving cache is purged so there is no stale window. For abuse, copyright, or takedown requests, contact hello@shippie.app.',
        ],
      },
    ],
    links: [
      { href: '/ship', label: 'Open Ship' },
      { href: '/docs/drops-api', label: 'Ship API reference' },
      { href: '/docs/privacy', label: 'Privacy' },
      { href: '/docs/security', label: 'Security' },
    ],
  },
  'drops-api': {
    title: 'Ship API',
    eyebrow: 'For makers',
    description:
      'Create, version, roll back, delete, and report shipped items over HTTP — from a script, a CI step, or an agent.',
    updated,
    sections: [
      {
        title: 'Base URL and auth',
        body: [
          'All endpoints currently live under https://shippie.app/api/drops for compatibility. Creating a shipped item works with no auth at all (anonymous items, lower limits and a 24-hour cap). Sign requests with a Bearer API token to own the item, raise the limits, and keep it for up to 7 days: send the header Authorization: Bearer <token>. A browser session cookie is accepted too and takes precedence over a Bearer token.',
          'Anonymous create still returns a delete_token in the response — that token is how an unauthenticated caller later deletes, versions, or rolls back the item. Store it; it is shown once.',
          'Set an optional X-Shippie-Source header (api, mcp, cli, or web) to tag where the item came from. It defaults to api.',
        ],
      },
      {
        title: 'POST /api/drops — create',
        body: [
          // claim:sealed-zk verified-by:prove-sealed-drop
          'Create a shipped item and get a live link back. Accepts either multipart/form-data (best for real files) or application/json (best for inline content). Privacy defaults to shareable; pass privacy=sealed for an encrypted item (a sealed item must be a single HTML or SVG file — seal it client-side first). ttl_hours sets expiry and is clamped to the caller’s max (24h anonymous, 168h signed in).',
          'Multipart fields: file (a single file), files (repeatable, for multiple), zip (a bundle that is safely extracted), html_content or svg_content (inline strings), plus title, privacy, ttl_hours, source.',
          'JSON body: { "html_content": "<!doctype html>…" } or { "svg_content": "<svg…>" } or { "files": { "index.html": "…", "style.css": "…" } }, plus optional title, privacy, ttl_hours, source.',
          'Success is 201 with: { "success": true, "id": "drp-…", "url": "https://shippie.app/d/drp-…", "status": "live", "expires_at": "ISO-8601", "delete_token": "…", "files": <count>, "total_bytes": <number> }.',
        ],
        bullets: [
          '201 — created. Body carries id, url, delete_token, expires_at, files, total_bytes.',
          // claim:sealed-zk verified-by:prove-sealed-drop
          '400 — invalid_json / invalid_form / invalid_files / invalid_sealed_drop (e.g. a sealed item that is not one HTML/SVG), or a scan rejection (secrets or phishing in a shareable item) with a scan summary.',
          '413 — too_many_files or drop_too_large (over the per-item file count or byte budget).',
          '429 — rate_limited (per-hour burst or live-footprint cap). A Retry-After header is included; the body has reason and retry_after_ms.',
        ],
      },
      {
        title: 'GET /api/drops — list your shipped items',
        body: [
          'Returns the shipped items owned by the authenticated caller plus the current limits for that identity. With no auth it returns an empty list and the anonymous limits, so it doubles as a "what are my limits" probe.',
          'Success is 200 with { "success": true, "identity": "account" | "local", "drops": [...], "limits": { "mode", "hour", "day", "max_ttl_hours" } }. Each drop carries id, title, privacy, source, state, url, entry_path, total_bytes, file_count, scan_status, expires_at, created_at, updated_at, version_count, latest_version, active_version.',
        ],
      },
      {
        title: 'DELETE /api/drops/{id} — delete',
        body: [
          'Permanently retire a shipped item. Authorize as the owner (session or Bearer token) OR present the delete token from create: send it as X-Shippie-Drop-Delete-Token: <token>, or as Authorization: DropDelete <token>.',
          // claim:sealed-zk verified-by:prove-sealed-drop
          'Returns 200 { "success": true, "status": "deleted" } (already-deleted items return 204). Deleting frees a live-footprint slot immediately. To cut off a recipient of a sealed link, delete and ship a fresh item — the old link cannot be re-pointed.',
        ],
        bullets: [
          '200 — deleted now.',
          '204 — was already deleted.',
          '403 — not the owner and no valid delete token.',
          '404 — no such item.',
        ],
      },
      {
        title: 'POST /api/drops/{id}/versions — publish a new version',
        body: [
          'Publish new content at the same link. Same request shapes and auth as create (owner session/Bearer, or the delete token via X-Shippie-Drop-Delete-Token / Authorization: DropDelete). The link stays the same; the new version becomes active. Previous versions are kept for rollback.',
          'Success is 201 with { "success": true, "id", "url", "status": "live", "expires_at", "files", "total_bytes", "version": <number>, "entry_path" }.',
        ],
        bullets: [
          '201 — new version is live.',
          '400 / 413 / 429 — same validation, size, and rate-limit rules as create.',
          '410 — drop_expired or drop_deleted (the item is gone).',
          '451 — drop_suspended (an admin kill switch has taken the item down).',
        ],
      },
      {
        title: 'GET / PATCH /api/drops/{id}/versions — history and rollback',
        body: [
          'GET lists every version (id, version_number, url, entry_path, total_bytes, file_count, created_at, active) for an owned item. Same auth as the other write paths.',
          'PATCH rolls back to an earlier version: send JSON { "version_number": <n> }. The chosen version becomes active again at the same link. Success returns { "success": true, "id", "url", "status": "live", "expires_at", "files", "total_bytes", "version", "entry_path" }.',
        ],
      },
      {
        title: 'POST /api/drops/{id}/report — report abuse',
        body: [
          'Anyone can report a public shipped item, no auth required. Send JSON or form data with reason (one of phishing, malware, illegal, spam, other) and an optional detail string (up to 2000 chars).',
          'Returns 201 { "success": true } when the report is filed. 400 invalid_reason for a missing or unknown reason, 404 drop_not_found if the item does not exist, and 429 rate_limited after 5 reports from the same client in an hour. Reports route to Shippie review; for takedown or copyright, also email hello@shippie.app.',
        ],
      },
      {
        title: 'Curl examples',
        body: [
          'Create a shareable page from inline HTML, anonymously: curl -X POST https://shippie.app/api/drops -H "content-type: application/json" -d \'{"html_content":"<!doctype html><h1>hi</h1>","title":"hello"}\'',
          'Ship a real file with an API token (owned, longer expiry): curl -X POST https://shippie.app/api/drops -H "authorization: Bearer $SHIPPIE_TOKEN" -F "file=@poster.png" -F "ttl_hours=168"',
          'Publish a new version of an existing item using the delete token: curl -X POST https://shippie.app/api/drops/drp-abc123def456/versions -H "x-shippie-drop-delete-token: $DELETE_TOKEN" -F "file=@poster-v2.png"',
          'Delete a shipped item with the delete token from create: curl -X DELETE https://shippie.app/api/drops/drp-abc123def456 -H "x-shippie-drop-delete-token: $DELETE_TOKEN"',
          'Report a shipped item for phishing: curl -X POST https://shippie.app/api/drops/drp-abc123def456/report -H "content-type: application/json" -d \'{"reason":"phishing","detail":"fake login page"}\'',
        ],
      },
    ],
    links: [
      { href: '/docs/drops', label: 'How Ship works' },
      { href: '/ship', label: 'Open Ship' },
      { href: '/docs/cli', label: 'CLI and MCP' },
      { href: '/docs/security', label: 'Security' },
    ],
  },
  labs: {
    title: 'Labs',
    eyebrow: 'Reference',
    description: 'Experimental surfaces and maker-facing prototypes.',
    updated,
    sections: [
      {
        title: 'What belongs here',
        body: [
          'Labs is where experimental Shippie surfaces can be documented without taking a top-level nav slot. Production-ready apps should live and launch from Apps.',
        ],
      },
    ],
    links: [
      { href: '/', label: 'Browse apps' },
      { href: '/docs', label: 'Docs home' },
    ],
  },
};

export const load: PageServerLoad = ({ params, setHeaders }) => {
  const page = pages[params.slug];
  if (!page) throw error(404, 'Docs page not found');
  setHeaders({ 'cache-control': 'public, max-age=300, stale-while-revalidate=3600' });
  return { slug: params.slug, page };
};
