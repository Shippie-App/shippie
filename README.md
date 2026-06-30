# Shippie

Shippie is a marketplace and runtime for local tools — PWAs that run on the user's device, store data locally, work offline, and get a real URL in under a minute.

No app store. No review queue. No 30% cut.

---

## Quick start

**Deploy from the CLI:**
```bash
npx @shippieapp/cli deploy ./dist
```

**Drop a zip:** [shippie.app/new](https://shippie.app/new)

Live at `https://shippie.app/your-app` in under a minute. New apps default to unlisted so you can test before public discovery.

Apps you build on Shippie are yours — private and proprietary unless you choose to publish them. The **platform** is open source; the **apps** running on it are not.

---

## Repo structure

```
apps/
  platform/          # SvelteKit + Cloudflare Workers — the main platform
  shippie-ai/        # AI iframe (Vite + Workbox, ai.shippie.app)
  showcase-*/        # Showcase apps (Vite + React)
packages/
  sdk/               # @shippie/sdk — tool authoring API
  cli/               # @shippieapp/cli — deploy, init
  mcp-server/        # MCP server for AI-native deploys
  iframe-sdk/        # Bridge for tools running in the Shippie shell
  local-db/          # Local-first storage primitives
  showcase-kit-v2/   # Shared showcase UI primitives (logic-only, no CSS)
  ...
services/
  hub/               # Hub venue device service (Bun + Docker)
docs/                # Architecture, contracts, self-hosting, SDK reference
templates/           # Starter templates for new tools
```

---

## Dev setup

Requires [Bun](https://bun.sh) and [Wrangler](https://developers.cloudflare.com/workers/wrangler/).

```bash
bun install

# Run the platform locally
cd apps/platform
bun run db:migrate:local   # required on first run — /apps 500s without it
bun run dev                # starts on port 4101 (wrangler dev)

# Health check (typecheck + test + build)
bun run health
```

The platform runs on Cloudflare Workers + D1 + R2 + KV + Durable Objects. Local dev uses `wrangler dev --local`.

---

## How it works

1. **Build any PWA** — plain HTML/JS, React, Svelte, whatever builds to a `dist/`.
2. **Deploy in 60 seconds** — CLI or zip upload; Shippie gives it a short `/slug` URL.
3. **Users install it** — PWA install prompt, offline after first load, data stays on device.
4. **Makers improve it** — push updates; users get them on next open, local data intact.

Apps are private and owned by their makers. Publishing an app to the marketplace makes it discoverable and runnable — it does not make its source open or copyable.

---

## Why Shippie

| | Shippie | App Store | Generic hosting |
|---|---|---|---|
| Time to live | 60s | 14 days | 60s |
| Revenue share | 0% | 30% | 0% |
| Installable on phones | yes (PWA) | yes (native) | DIY |
| User data stays local | yes | no | yes |
| Open source | yes (AGPL) | no | no |

---

## Docs

- [Getting started](docs/getting-started.md)
- [Convert an existing app](docs/makers/convert-to-shippie.md)
- [What to build on Shippie](docs/makers/what-to-build.md)
- [SDK reference](docs/sdk-reference.md)
- [Architecture](docs/architecture.md)
- [Self-hosting](docs/self-hosting.md)
- [What's open source](docs/open-core.md) — the core/internal/publishable boundary
- [Contracts](docs/contracts/) — manifest, intents, permissions, provenance & lineage
- [Contributing](CONTRIBUTING.md)
- [Security](SECURITY.md)

---

## License

Platform: [AGPL-3.0](LICENSE). SDK / CLI / MCP / templates: [MIT](LICENSE-MIT).
