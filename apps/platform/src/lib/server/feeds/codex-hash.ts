/** Canonical content hash for a codex entry (mirrors showcase-cannon/src/lib/codex-checks.ts). */
export function codexContentHash(entry: Record<string, unknown>): string {
  const { verification, ...authored } = entry as Record<string, unknown> & { verification?: unknown };
  void verification;
  const str = JSON.stringify(sortDeep(authored));
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `fnv1a:${(h >>> 0).toString(16).padStart(8, '0')}`;
}
function sortDeep(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(sortDeep);
  if (v && typeof v === 'object') {
    const o: Record<string, unknown> = {};
    for (const k of Object.keys(v as Record<string, unknown>).sort()) o[k] = sortDeep((v as Record<string, unknown>)[k]);
    return o;
  }
  return v;
}
