# Showcase runtime mobile-overflow report

_Generated 2026-06-13T10:01:19.826Z_

Runtime audit: each showcase’s built `dist/` served statically and rendered in Playwright (chromium + webkit) at widths 360 / 390 / 430px (iPhone-class viewports, isMobile + touch).

WebKit is the engine iOS Safari ships; date/time inputs have a wide intrinsic min-width on WebKit that Chromium does not reproduce. Findings note which engine they came from.

Overflow = `documentElement.scrollWidth > innerWidth + 1`. Offenders = deepest elements whose `getBoundingClientRect().right` exceeds the viewport. Spill = `position:fixed`/`absolute` boxes past the viewport edge.

## Summary

- Audited: 7 showcases
- P0 (content clipped / overlap risk): 0
- P1 (horizontal scroll, readable): 0
- P2 (minor, <=2px / small spill): 3
- Clean: 4
- Load-failed: 0

## P0 — content clipped / overlap risk

_None._

## P1 — horizontal scroll, readable

_None._

## P2 — minor

### showcase-coffee

Worst overflow: **0px**.

Per engine/width: chromium/360:ok  chromium/390:ok  chromium/430:ok  webkit/360:ok  webkit/390:ok  webkit/430:ok

Fixed/absolute spill (@ chromium 360px):
- `svg.coffee-splash.coffee-splash-large` right=389 w=173 pos=fixed bottom=873
- `svg.coffee-splash.coffee-splash-small` right=72 w=86 pos=fixed bottom=72

### showcase-corporate-demo

Worst overflow: **0px**.

Per engine/width: chromium/360:ok  chromium/390:ok  chromium/430:ok  webkit/360:ok  webkit/390:ok  webkit/430:ok

Fixed/absolute spill (@ chromium 360px):
- `span.day-arc-seg` right=329 w=93 pos=absolute bottom=992
- `span.day-arc-fill` right=104 w=73 pos=absolute bottom=1001
- `span.day-arc-seg` right=115 w=28 pos=absolute bottom=992
- `span.day-arc-seg` right=143 w=28 pos=absolute bottom=992

### showcase-docklands

Worst overflow: **0px**.

Per engine/width: chromium/360:ok  chromium/390:ok  chromium/430:ok  webkit/360:ok  webkit/390:ok  webkit/430:ok

Fixed/absolute spill (@ chromium 360px):
- `div#sheet.sheet` right=360 w=360 pos=fixed — "Build✕" bottom=954

## Clean showcases

showcase-bulwark, showcase-five-letter, showcase-golazo, showcase-story-studio

## Load-failed showcases

_None — all showcases rendered._
