# Showcase mobile-overflow report

_Generated 2026-06-21T21:13:54.206Z_

Scanned 78 showcases / 1472 source files.

Findings are review prompts, not automatic failures. Intentional short chips, icon-only controls, print-only tables, and fixed-format canvases may be acceptable.

## Summary

- flex-no-wrap-row: 11
- flex-child-missing-min-width: 0
- nowrap-no-ellipsis: 25
- fixed-width-over-phone: 0
- table-without-overflow-x: 1

## Findings

### flex-no-wrap-row
- `apps/showcase-cannon/src/styles.css:1155` — /* Form going in — two quiet rows of small W/D/L marks, newest last. */ .form-going-in
- `apps/showcase-cannon/src/styles.css:1157` — .form-going-row
- `apps/showcase-cannon/src/styles.css:1165` — .form-marks
- `apps/showcase-cannon/src/styles.css:1166` — .form-mark
- `apps/showcase-cannon/src/styles.css:1302` — .compose
- `apps/showcase-cannon/src/styles.css:1328` — .compose-send
- `apps/showcase-cannon/src/styles.css:1425` — .form-row
- `apps/showcase-cannon/src/styles.css:1426` — .form-cell
- `apps/showcase-cannon/src/styles.css:2298` — .form-strip
- `apps/showcase-cannon/src/styles.css:2299` — .form-pip
- `apps/showcase-cannon/src/styles.css:2307` — .form-pip-res

### nowrap-no-ellipsis
- `apps/showcase-cannon/src/styles.css:183` — .masthead-share-flash
- `apps/showcase-cannon/src/styles.css:281` — .season-chip, .handle-chip, .stale-badge
- `apps/showcase-cannon/src/styles.css:368` — .rule-label
- `apps/showcase-cannon/src/styles.css:426` — .chip
- `apps/showcase-cannon/src/styles.css:684` — .pre-mood-prompt
- `apps/showcase-cannon/src/styles.css:1072` — .detail-crumb
- `apps/showcase-cannon/src/styles.css:1127` — /* Where to watch — a clean broadcaster line near kickoff, not a badge. */ /* WatchChip — broadcaste
- `apps/showcase-cannon/src/styles.css:1314` — .compose-handle
- `apps/showcase-cannon/src/styles.css:1502` — /* Watermark behind the spread */ .app-frame::before
- `apps/showcase-cannon/src/styles.css:1800` — .honour-chip
- `apps/showcase-cannon/src/styles.css:2165` — /* The Vault's total, sitting on the section rule — quiet provenance, not a badge. */ .vault-count
- `apps/showcase-cannon/src/styles.css:2700` — .season-row-year
- `apps/showcase-companion/src/styles.css:237` — .sr-only
- `apps/showcase-companion/src/styles.css:1083` — .during-minimal .during-top > span
- `apps/showcase-golazo/src/styles.css:1610` — .feed-status
- `apps/showcase-golazo/src/styles.css:2148` — .live-where-item
- `apps/showcase-golazo/src/styles.css:3562` — /* ─── Your Lot — reactions, The Receipts, tribe stats (Slice 3) ─────────────── */ /* Rubber-stamp
- `apps/showcase-golazo/src/styles.css:3672` — /* ─── Tips tab — lock countdown, Outside Bet, My Call CTA (Slice 4) ─────────── */ .lock-banner
- `apps/showcase-palate/src/styles.css:121` — .switcher-btn
- `apps/showcase-palate/src/styles.css:452` — .hero-tag
- `apps/showcase-palate/src/styles.css:851` — .egg-pill
- `apps/showcase-restaurant-demo/src/styles.css:993` — .sr-only
- `apps/showcase-restaurant-demo/src/styles.css:1135` — .masthead-table
- `apps/showcase-sudoku/src/styles.css:193` — /* Daily mode: streak badge + mode toggle */ .streak
- `apps/showcase-wedding-demo/src/styles.css:867` — .sr-only

### table-without-overflow-x
- `apps/showcase-cannon/src/screens/SquadScreen.tsx:175` — <table> appears in a file with no overflow-x wrapper
