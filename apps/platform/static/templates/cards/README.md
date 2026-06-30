# Shippie Cards — showcase artefact templates

Seven self-contained, offline-capable HTML artefacts that demonstrate the breadth of
the Shippie **sealed-collection + Drops** primitive. Each is a single `index.html`
(inline CSS + JS, dependency-free) using `{{TOKEN}}` placeholders that the setup flow
fills in. Templates that gather replies also ship a `dashboard.html` the organiser opens
with their read token.

Shippie is the open-source infrastructure (hosting + the sealed collection). Acme is a
partner whose attribution appears in the footer of each card.

## The collection contract (built by a separate track — target exactly)

- **Submit (anonymous):** `POST /api/collections/{id}` with body `{ "blob": "<text>" }`
  where the blob is `JSON.stringify(payload)`. Success returns `{ ok, receiptId }`.
  `410` = window closed / full; other non-retryable `4xx` = rejected; `5xx`/`429`
  retried with exponential backoff.
- **Read (organiser only):** `GET /api/collections/{id}` with header
  `x-collection-read-token: <token>`. Returns `{ submissions: [{ id, blob, createdAt }] }`.
  `401`/`403` = bad token.

Each `index.html` inlines the submit-with-retry logic; each `dashboard.html` inlines the
read + summarise + client-side CSV export, and handles every state
(loading / empty / error / 401-403).

## The seven templates

| # | Dir | Collects? | Purpose |
|---|-----|-----------|---------|
| 1 | `wedding/` | ✅ RSVP | Wedding RSVP + dietary + note. Multi-reader case (couple + planner share the read token). QR-friendly. |
| 2 | `save-the-date/` | ❌ announce-only | Names + date + "more to follow" + an **Add to calendar** `.ics` data link. No form. |
| 3 | `baby-shower/` | ✅ RSVP | RSVP + dietary + registry link + an "advice for the parents" open submission. |
| 4 | `birthday-milestone/` | ✅ RSVP | RSVP + a "share a memory" open submission → host memory wall in the dashboard. |
| 5 | `retirement-tribute/` | ✅ tributes | Sealed tribute messages, **private to the organiser** (surprise). No public RSVP. Dashboard shows tributes. |
| 6 | `christening/` | ✅ RSVP | RSVP + an order-of-service section. Emphasises working offline in the church. |
| 7 | `memorial/` | ✅ memories | Condolence / memory submissions to the family (multi-reader = family). Calm, dignified; can be kept (persistent). Dashboard = collected memories. |

## Token sets per template

Every collecting template uses `{{COLLECTION_ID}}` (submit + read target). Common
optional tokens degrade gracefully when left unfilled (the JS hides anything still
containing `{{`).

### 1. wedding (`index.html` + `dashboard.html`)
`{{COUPLE_A}}` `{{COUPLE_B}}` `{{DATE}}` `{{TIME}}` `{{VENUE}}` `{{COLLECTION_ID}}` `{{GUIDE_URL}}`

### 2. save-the-date (`index.html` only — announce-only)
`{{COUPLE_A}}` `{{COUPLE_B}}` `{{DATE}}` `{{LOCATION}}` `{{ICS_START}}` `{{ICS_END}}` `{{ICS_TITLE}}`
(`{{ICS_START}}`/`{{ICS_END}}` are UTC stamps `YYYYMMDDTHHMMSSZ`; if unfilled the calendar link is hidden.)

### 3. baby-shower (`index.html` + `dashboard.html`)
`{{PARENTS}}` `{{DATE}}` `{{TIME}}` `{{VENUE}}` `{{COLLECTION_ID}}` `{{REGISTRY_URL}}`

### 4. birthday-milestone (`index.html` + `dashboard.html`)
`{{NAME}}` `{{AGE}}` `{{DATE}}` `{{TIME}}` `{{VENUE}}` `{{COLLECTION_ID}}`

### 5. retirement-tribute (`index.html` + `dashboard.html`)
`{{HONOUREE}}` `{{ROLE}}` `{{ORGANISER}}` `{{REVEAL_DATE}}` `{{COLLECTION_ID}}`

### 6. christening (`index.html` + `dashboard.html`)
`{{CHILD}}` `{{DATE}}` `{{TIME}}` `{{CHURCH}}` `{{ORDER_OF_SERVICE}}` `{{COLLECTION_ID}}`
(`{{ORDER_OF_SERVICE}}` is a newline-separated list of service moments.)

### 7. memorial (`index.html` + `dashboard.html`)
`{{NAME}}` `{{LIFESPAN}}` `{{DATE}}` `{{TIME}}` `{{VENUE}}` `{{COLLECTION_ID}}`

## Payload shapes (blob = JSON.stringify of)

- **wedding / christening:** `{ name, attending, dietary, message }` (`attending` ∈ `accept|decline`)
- **baby-shower:** `{ name, attending, dietary, advice }`
- **birthday-milestone:** `{ name, attending, memory }`
- **retirement-tribute:** `{ name, tribute }`
- **memorial:** `{ name, relationship, memory }`

## Conventions

- Dependency-free: inline `<style>` + `<script>`, no build step, works offline once loaded.
- Footer two-cell attribution block: **Acme — made this · Shippie — hosted here**.
- Placeholder tokens use `{{UPPER_SNAKE}}`. JS guards on `indexOf('{{') === -1` so an
  un-filled token never renders a broken link or label.
- A "Works offline" badge appears after first paint and on the `offline` event.
- All HTML is validated for tag balance and the inline JS is parsed by Node at build time.
