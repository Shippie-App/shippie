/**
 * Resolve a bundled `public/` asset path against the app's runtime base.
 *
 * In the Shippie hosted container the app is served under
 * `/__shippie-run/palate/`, so `prepare-showcases.mjs` builds it with
 * `vite build --base=/__shippie-run/palate/` and `import.meta.env.BASE_URL`
 * becomes that prefix. Standalone / dev it is `/`.
 *
 * Vite's `--base` rewrites root-relative paths in the static HTML and in
 * bundled imports, but a hardcoded `src="/brand/x.png"` string literal in JSX
 * is set by React at runtime and is NOT rewritten — so it resolves against the
 * host origin root (`https://shippie.app/brand/x.png`) and 404s inside the
 * container. Prefixing `BASE_URL` makes the URL correct in both contexts.
 */
export function assetUrl(path: string): string {
  const base = import.meta.env.BASE_URL ?? '/';
  // base always ends with '/'; strip any leading slash from path to avoid '//'.
  return `${base}${path.replace(/^\/+/, '')}`;
}
