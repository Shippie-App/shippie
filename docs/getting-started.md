# Getting Started with Shippie

Deploy your first local app in under 5 minutes.

## Pick your app type

Every Shippie project is a local app: no external login, no hidden data egress, local storage by default. The `type` field tells the launcher how to present it.

| Type | What it is | Best for |
|---|---|---|
| **app** | Phone-first PWA. Installable. Offline-first. | AI micro-apps, habit trackers, capture apps |
| **web_app** | Local workflow with more room. Tabs, URLs, desktop-friendly. | Internal apps, dashboards, authoring apps |
| **website** | Static public surface with Shippie listing. | Docs, landing pages, portfolios |

## Option 1: CLI (recommended)

```bash
npx @shippieapp/cli init
npx @shippieapp/cli deploy ./dist
```

`shippie init` scaffolds a phone-first local notes app using `shippie.local.db.save()` / `shippie.local.db.list()`, with a `data_passport`, safe-area CSS, and 16px inputs. Your app goes live at `https://shippie.app/your-app`.

New apps default to **unlisted** unless you pass `--public`. Share the short URL with testers, gather feedback, then promote when the app is ready for discovery.

For a no-build zip fixture, use `templates/local-notes/` or `templates/shippie-starter/` — single-file versions of the same pattern for browser upload and smoke tests.

## Option 2: Web upload

1. Go to [shippie.app/new](https://shippie.app/new)
2. Drag your `dist/`, `build/`, or `out/` folder as a zip (or zip `templates/local-notes/` for the no-build starter)
3. Pick a name, slug, and type
4. Keep visibility on Unlisted for first testers, then click "Ship it"

## Option 3: From Claude Code or Cursor (MCP)

Once the MCP server is wired up, say:

```
deploy this to Shippie as recipe-saver
```

## Option 4: GitHub (auto-deploy)

1. Install the Shippie GitHub App on your repo
2. Push to `main`
3. Shippie auto-builds and deploys

## Convert an existing app

For a Supabase, Vercel/Next, iOS, Android, or AI-built prototype, start with the fit check:

```bash
npx @shippieapp/cli classify .
npx @shippieapp/cli localize-plan .
npx @shippieapp/cli data doctor .
```

Move core user data to `shippie.local.db`, attachments to `shippie.local.files`, and account-dependent flows to local identity, invites, or private spaces. Server routes, Supabase RPC/realtime/edge functions, native-only APIs, and secret-backed integrations need a deliberate redesign before deploy.

See `docs/makers/convert-to-shippie.md` for the full conversion guide and `docs/makers/what-to-build.md` for app shapes that fit Shippie well.

## Store data locally

The public marketplace accepts only local apps: no external login, no third-party user-data storage, no trackers, no ads, no silent data egress.

```ts
import { shippie } from '@shippie/sdk'

await shippie.local.db.save('notes', { id: 'abc', title: 'Hello' })
const notes = await shippie.local.db.list('notes')
await shippie.local.files.write('photo.jpg', photoBlob)
```

For user continuity, use Shippie secure backup. Backup stores sealed copies Shippie cannot open — it is not a login system.

## App ownership

Apps you deploy to Shippie are yours. Publishing an app to the marketplace makes it discoverable and runnable; it does not make its source open or copyable. Shippie is an open-source *platform* — the apps running on it stay private and proprietary unless their maker explicitly opens them.

## Layout checklist

Your app runs in an iframe inside the Shippie PWA shell. Follow this baseline so it feels native across installed-PWA, mobile-web, and desktop-web contexts:

| Concern | Use | Avoid |
|---|---|---|
| Full-height layout | `100dvh` (with `100svh` fallback) | `100vh` |
| Fixed positioning | `padding: env(safe-area-inset-*, 0)` | bare `position: fixed` |
| Touch targets | `min-height: 44px` / `48dp` | under 40px |
| Input font size | `16px` minimum | under 16px on iOS |
| Touch action | `touch-action: manipulation` on tappables | default |
| Pull-to-refresh | `overscroll-behavior-y: contain` on `body` | unset |

The deploy pipeline re-injects most of this idempotently.

### SDK helpers

```ts
import { useKeyboard, useSafeArea, useViewport, matchesStandalone } from '@shippie/sdk'

useKeyboard()           // tells the shell when the iOS keyboard is up
const insets = useSafeArea()     // { top, right, bottom, left } in px
const viewport = useViewport()   // { width, height, dvh, lvh, svh, mode }
const installed = matchesStandalone()  // true inside an installed PWA
```

`shippie init` wires all four helpers in the generated starter.

## What Shippie provides

- Static hosting with a short public URL: `https://shippie.app/{slug}`
- PWA generation (manifest, service worker, icons)
- Marketplace listing with search and discovery
- Feedback system (comments, bugs, ratings)
- Local App policy scanning on every deploy path

## What the scanner blocks

- Hosted user databases / storage clients
- External auth required for core use
- Third-party analytics, tracking pixels, ad SDKs
- Silent external AI calls carrying user content

Full rule: `docs/strategy/local-apps-policy.md`.
