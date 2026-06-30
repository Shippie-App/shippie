# Send To Drops — CLI & MCP

Use this when an app has just been made — in a chat, an agent, or your terminal —
and the next step is simply: **make it live**.

A drop returns an **unlisted link**. Anyone with the link can open it. Trial drops
stay live for 24 hours unless you **claim** them to keep them. Saved data stays on
the device that opened the app.

- npm CLI: [`@shippieapp/cli`](https://www.npmjs.com/package/@shippieapp/cli)
- npm MCP server: [`@shippieapp/mcp`](https://www.npmjs.com/package/@shippieapp/mcp)

---

## CLI quickstart

Run it without installing anything:

```sh
npx @shippieapp/cli drop ./my-app --title "My App"
```

…or install the `shippie` command globally:

```sh
npm install -g @shippieapp/cli
shippie --version          # 0.1.x
shippie drop ./my-app --title "My App"
```

Drops are **anonymous** — no sign-in needed to go live. Run `shippie login` later
only when you want to claim a drop or manage apps under an account.

### Three ways to drop

```sh
# 1. A folder, .zip, or .html file on disk
shippie drop ./my-app --title "My App"

# 2. A single generated HTML document
shippie drop --title "Tiny Counter" \
  --html '<!doctype html><button id=b>+1</button><output id=n>0</output><script>let x=+(localStorage.x||0);n.textContent=x;b.onclick=()=>{localStorage.x=++x;n.textContent=x}</script>'

# 3. A generated files map (JSON: path → text)
shippie drop --title "Inventory Board" \
  --files '{"index.html":"<!doctype html><h1>Inventory</h1><script src=\"app.js\"></script>","app.js":"localStorage.setItem(\"ready\",\"1\")"}'
```

All three print the same shape:

```text
My App
Unlisted link: https://shippie.app/trial-abc123
Live & unlisted — anyone with the link can open it.
Expires: 2026-06-25T12:00:00Z
Claim to keep: https://shippie.app/auth/login?return_to=…

Live for 24h — claim to keep it.
Saved data stays on this device.
```

---

## MCP setup

The MCP server runs over stdio with one line of config — no install step, `npx`
fetches it on first use. The tool a builder reaches for is **`drop_app`**
(go live from generated HTML or files); `deploy_html` and `deploy` are also
available for richer flows.

### Claude Desktop

`claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "shippie": {
      "command": "npx",
      "args": ["-y", "@shippieapp/mcp@latest"]
    }
  }
}
```

### Claude Code

```sh
claude mcp add shippie -- npx -y @shippieapp/mcp@latest
```

…or commit a project-scoped `.mcp.json` so the whole team gets it:

```json
{
  "mcpServers": {
    "shippie": {
      "command": "npx",
      "args": ["-y", "@shippieapp/mcp@latest"]
    }
  }
}
```

### Codex CLI

`~/.codex/config.toml`:

```toml
[mcp_servers.shippie]
command = "npx"
args = ["-y", "@shippieapp/mcp@latest"]
```

### Cursor (and other Cursor-style tools)

`.cursor/mcp.json` (project) or `~/.cursor/mcp.json` (global):

```json
{
  "mcpServers": {
    "shippie": {
      "command": "npx",
      "args": ["-y", "@shippieapp/mcp@latest"]
    }
  }
}
```

Once configured, ask the assistant to *"drop this app and give me the link."*
It calls `drop_app` and returns the unlisted link, expiry, and claim note.

---

## Examples

### Calculator (single HTML)

Call `drop_app` with `html_content` when the app is one complete document:

```json
{
  "title": "Quick Calculator",
  "html_content": "<!doctype html><html><body><input id=a type=number><input id=b type=number><button onclick=\"out.textContent=Number(a.value)+Number(b.value)\">Add</button><output id=out></output></body></html>"
}
```

### Small-business control tower (multi-file)

Call `drop_app` with a `files` map. Include a root `index.html` (or one lone
root `.html` file, which is aliased to `index.html`):

```json
{
  "title": "Shop Control Tower",
  "files": {
    "index.html": "<!doctype html><html><head><title>Shop Control Tower</title><link rel=stylesheet href=style.css></head><body><h1>Today</h1><main id=app></main><script src=app.js></script></body></html>",
    "style.css": "body{font-family:system-ui;margin:2rem}",
    "app.js": "const k='notes';const el=document.getElementById('app');el.innerHTML='<textarea>'+(localStorage.getItem(k)||'')+'</textarea>';el.querySelector('textarea').oninput=e=>localStorage.setItem(k,e.target.value);"
  }
}
```

Persistent data (the notes above) is held in the browser on the device that
opened the link.

### HTML app from the terminal

```sh
shippie drop --title "Landing" --html "$(cat landing.html)"
```

### A built folder

Build with your usual toolchain, then drop the output directory:

```sh
npm run build           # produces ./dist
shippie drop ./dist --title "My Built App"
```

A `.zip` works the same way: `shippie drop ./my-app.zip`.

---

## Limits & honesty

- **Unlisted, not secret** — anyone with the link can open it. Don't drop secrets.
- **24-hour trials** — claim a drop to keep it past 24 hours.
- **On-device storage** — `localStorage` and friends live on the device that opened
  the app. Drops do **not** add a shared backend or cross-device sync.
- **Size** — 50 MB per drop.
- **Rate** — anonymous drops are rate-limited per IP; space them out in scripts.

When something can't go live the tools return a plain-language reason — e.g.
*"You've dropped a few apps recently — try again shortly."*, *"That app is too big
to drop (50 MB max)."*, or *"Your app needs an index.html at the root."*
