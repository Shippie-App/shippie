# `apps/platform/scripts`

One-shot tooling that runs outside the SvelteKit Worker. Build helpers,
deploy helpers, and CI secret rotation reference.

| Script | Purpose |
|---|---|
| `prepare-showcases.mjs` | Incrementally builds `apps/showcase-*` and copies changed dists into `static/__shippie-run/<slug>/`. Wired into the platform `build` script. Use `--slug palate` for a single first-party showcase, `--dry-run` to preview the blast radius, `--generated-only` to refresh typed manifests without rebuilding showcases, and `--all` only for intentional cross-app rebakes. |
| `audit-showcase-storage.mjs` | Audits every hosted showcase runtime and fails the build if persistence is not installed before app code. Warns when a source app uses the local DB contract but is not hosted. |
| `prove-offline-conformance.mjs` | Browser proof for sealed capsules: online first visit, save, close tab, relaunch `/run/<slug>` offline, reload offline, and fail if the generic offline page appears. Use `SLUGS=palate,chiwit` to narrow scope. `ENGINE=webkit` uses WebKit; `ORIGIN_KILLED=1` prints `READY_TO_KILL_ORIGIN`, waits `KILL_WAIT_MS` (default 8000), verifies the dev origin is unreachable from Node, then cold-launches from the saved capsules. |
| `prove-local-data-contract.mjs` | User-style proof for Palate and Chiwit local data: write data, track localStorage keys, encrypted backup/restore drill, reload, and offline reload. |
| `ios-offline-checklist.md` | Real-device iOS Safari checklist for Add to Home Screen, storage pressure, seven-day return, eviction repair, and persistence prompt behavior. |
| `prepare-whitepaper.mjs` | Renders `docs/WHITEPAPER.md` into the static whitepaper page. |
| `new-showcase.mjs` | Scaffolds a new showcase from `templates/showcase-template/`. Invoked via `bun run new:showcase <slug>`. |
| `upload-sdk-bundle.mjs` | Builds + uploads content-addressed `@shippie/sdk` and `@shippie/local-runtime` assets plus runtime channel manifests to PLATFORM_ASSETS R2. |
| `wrap-worker-with-scheduled.mjs` | Wraps the SvelteKit Cloudflare Worker output to expose the cron `scheduled()` handler. |
| `set-secret-from-env.sh` | Reads a key from `.env` and pipes it to `wrangler secret put`. |

## App Update Rule Of Thumb

Maker app updates should go through the deploy API/CLI/MCP path and only touch that app's R2 version prefix plus `apps:<slug>:active`.

First-party showcase updates are platform static assets, so run a targeted bake before the platform deploy:

```bash
bun scripts/prepare-showcases.mjs --slug palate --dry-run
bun scripts/prepare-showcases.mjs --slug palate
```

If the dry run lists more than the intended slug, treat it as a cross-app change and review why before deploying. The full runbook is in [`docs/ops/app-update-process.md`](../../../docs/ops/app-update-process.md).

## GitHub Actions secrets — `shippie-build.yml`

The build workflow (`.github/workflows/shippie-build.yml`) clones a
maker's repo and uploads the artifact to R2. To support **private**
maker repos it mints a short-lived installation token at workflow run
time via `actions/create-github-app-token@v2`. That action needs two
repo secrets to be set on `shippie-app/shippie`:

| Secret | Value |
|---|---|
| `GH_APP_ID` | The Shippie GitHub App's numeric App ID |
| `GH_APP_PRIVATE_KEY` | The Shippie GitHub App's PEM private key (raw multi-line PEM, including `-----BEGIN/END PRIVATE KEY-----` lines) |

These are the **same credentials** as the wrangler secrets
`GITHUB_APP_ID` / `GITHUB_APP_PRIVATE_KEY` that the platform Worker
uses, but they must be set separately in GitHub's secret store —
GitHub Actions cannot read Cloudflare wrangler secrets.

### One-time setup

Make sure `gh` is authenticated as someone with admin rights on the
repo, then:

```bash
# Numeric App ID — single line
gh secret set GH_APP_ID -R shippie-app/shippie --body '123456'

# Private key — multi-line PEM via stdin
cat path/to/shippie-app.private-key.pem \
  | gh secret set GH_APP_PRIVATE_KEY -R shippie-app/shippie
```

`gh secret set` reads from stdin when `--body` is omitted, which is the
correct path for multi-line PEM values. Do not paste the PEM into a
shell argument — newlines inside `--body 'xxx'` get mangled.

### Verifying

```bash
gh secret list -R shippie-app/shippie | grep -E 'GH_APP_(ID|PRIVATE_KEY)'
```

Both names should appear with a recent `Updated` timestamp. The values
themselves are never readable back via the API.

### Why two secret stores?

| Need | Stored as | Consumer |
|---|---|---|
| Worker dispatches the workflow + reads installation metadata | `wrangler secret put GITHUB_APP_ID …` on `shippie-platform` | `apps/platform` Worker |
| Workflow mints clone token at runtime | `gh secret set GH_APP_ID …` on `shippie-app/shippie` | `actions/create-github-app-token@v2` step in `shippie-build.yml` |

Both reference the same GitHub App. Rotating the private key requires
updating it in **both** secret stores.

### Public-repo deploys still work

When the platform dispatches a build for a maker who has not installed
the Shippie GitHub App, the `installation_id` workflow input is
empty. The workflow skips the token-mint step (`if: ${{ inputs.installation_id != '' }}`)
and falls back to an anonymous clone — same behaviour as before this
change.
