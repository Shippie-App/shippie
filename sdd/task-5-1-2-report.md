# Task 5.1.2 — Maker Media Permissions Fix

**Status:** DONE — all changes committed, health green.

**Commits:** `bf42d6ad` (RED tests), `dd9c0f37` (GREEN impl) on `review/full-audit-2026-06-17`.

**Maker default:** `packagePermissionsFromManifest` (pipeline.ts) now sets `capabilities.media = {camera, microphone, geolocation}` when no `permissions.media` is declared — non-regressive blanket matching prior behaviour.

**Declaration path:** When maker's shippie.json includes `permissions.media: ["camera"]`, only `camera` is granted. `ShippieJsonLite.permissions.media?: string[]` added; `parsePermissions()` validates tokens. `manifestToContainerApp` (app-registry.ts) passes the blanket to `localPermissions()` for the imported-manifest path.

**Predicate fix:** `isFirstPartyRuntimeUrl` catch block flipped `return true → return false` (fail-closed). Malformed absolute URLs are now not-first-party → sandbox applied.

**Tests:** (a) `packagePermissionsFromManifest — no media → blanket` ✓ (b) `media ["camera"] → camera-only` ✓ (c) `malformed absolute URL → not first-party` ✓ + 12 more `isFirstPartyRuntimeUrl` coverage tests. 278/278 test files, 2059/2059 tests pass.

**Health:** `bun run typecheck` exit 0 · `bun run test` 278/278 · `bun run build` ✓

**Concerns:** None. TODO(5.1.3) markers left in pipeline.ts and app-registry.ts for the eventual least-privilege-only migration.
