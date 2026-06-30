/**
 * Resolve a bundled `public/` asset path against the app's runtime base.
 *
 * Hosted, chiwit is served under `/__shippie-run/chiwit/`, so it's built with
 * `vite build --base=/__shippie-run/chiwit/` and `import.meta.env.BASE_URL` is
 * that prefix; standalone/dev it is `/`. A hardcoded JSX `src="/brand/x.png"`
 * is set by React at runtime and is NOT rewritten by Vite's `--base`, so it
 * 404s in the container. Prefixing `BASE_URL` fixes both contexts.
 */
export function assetUrl(path: string): string {
  const base = import.meta.env.BASE_URL ?? '/';
  return `${base}${path.replace(/^\/+/, '')}`;
}
