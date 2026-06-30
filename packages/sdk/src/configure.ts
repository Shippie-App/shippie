/**
 * Legacy SDK configuration — stores the active backend adapter.
 *
 * Older embedded apps can call shippie.configure() once at app startup.
 * After that, shippie.auth/db/files delegate to the adapter.
 *
 * Public Shippie marketplace apps should use shippie.local.db/files/ai
 * instead; the deploy scanner blocks third-party storage/auth in public
 * bundles. This surface remains for compatibility and localize tooling.
 */
import type { BackendAdapter } from './backends/types.ts';
import { createSupabaseAdapter } from './backends/supabase.ts';

let adapter: BackendAdapter | null = null;

export interface ConfigureOptions {
  backend: 'supabase' | 'firebase';
  /** An already-initialized backend client (e.g., SupabaseClient). */
  client: unknown;
}

/**
 * Configure the legacy Shippie SDK backend adapter.
 *
 * @example
 * import { createClient } from '@supabase/supabase-js'
 * import { shippie } from '@shippie/sdk'
 *
 * const supabase = createClient(url, anonKey)
 * shippie.configure({ backend: 'supabase', client: supabase })
 */
export function configure(opts: ConfigureOptions): void {
  switch (opts.backend) {
    case 'supabase':
      adapter = createSupabaseAdapter(opts.client);
      break;
    case 'firebase':
      throw new Error(
        'Firebase adapter ships in a future release. Use Supabase for now, or contribute at github.com/shippie-app/shippie.',
      );
    default:
      throw new Error(`Unknown backend: ${opts.backend}. Supported: supabase, firebase.`);
  }
}

/**
 * Returns the active adapter. Throws if configure() hasn't been called.
 * Used internally by auth.ts, db.ts, files.ts.
 */
export function getAdapter(): BackendAdapter {
  if (!adapter) {
    throw new Error(
      'shippie.configure() has not been called. ' +
        'Use shippie.local.db/files for Local App storage, or call shippie.configure() for legacy backend adapters.',
    );
  }
  return adapter;
}

/**
 * Check whether a backend is configured (for conditional UI).
 */
export function isConfigured(): boolean {
  return adapter !== null;
}

/**
 * Auto-configure from window.__shippie_meta if present (script-tag path).
 * The worker injects this metadata; the maker must still provide a client.
 * This function is called automatically on SDK load in a browser.
 */
export function getBackendMeta(): { backend_type: string | null; backend_url: string | null } {
  if (typeof window === 'undefined') return { backend_type: null, backend_url: null };
  const meta = (window as unknown as { __shippie_meta?: { backend_type?: string; backend_url?: string } }).__shippie_meta;
  return {
    backend_type: meta?.backend_type ?? null,
    backend_url: meta?.backend_url ?? null,
  };
}
