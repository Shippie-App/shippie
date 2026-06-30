/** Resolve which Ship create tab to open from a URL query string.
 * `?type=app` and the legacy `?new=app` open the "Ship an app" tab; anything
 * else defaults to the normal file/page tab. Pure + unit-testable. */
export function initialDropTab(search: string): 'drop' | 'app' {
  const params = new URLSearchParams(search);
  return params.get('type') === 'app' || params.get('new') === 'app' ? 'app' : 'drop';
}
