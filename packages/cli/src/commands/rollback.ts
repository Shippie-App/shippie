/**
 * shippie rollback <slug>
 *
 * Point an app at an earlier version. Defaults to "the previous
 * successful deploy"; pass --to <version> to pick a specific one.
 *
 *   shippie rollback my-app
 *   shippie rollback my-app --to 7
 *
 * The server restores the target deploy's DB pointer, KV active key, CSP,
 * and stored app meta snapshot when available.
 */
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { homedir } from 'node:os';
import { ROLLBACK_COPY, SHIPPIE_API_ROUTES } from '@shippie/core';

interface RollbackSuccess {
  success: true;
  slug: string;
  version?: number;
  from_version?: number | null;
  to_version?: number;
  deploy_id: string;
  csp_stale?: boolean;
  meta_restored?: boolean;
}

interface RollbackFailure {
  error: string;
}

export async function rollbackCommand(
  slug: string,
  opts: { to?: string; api?: string },
) {
  const apiUrl = opts.api ?? 'https://shippie.app';
  const tokenPath = resolve(homedir(), '.shippie', 'token');

  if (!existsSync(tokenPath)) {
    console.error('Not logged in. Run: shippie login');
    process.exit(1);
  }

  const token = readFileSync(tokenPath, 'utf8').trim();

  const body: Record<string, unknown> = { slug };
  if (opts.to != null) {
    const v = Number(opts.to);
    if (!Number.isFinite(v) || v <= 0) {
      console.error(`Invalid --to version: ${opts.to}. Must be a positive integer.`);
      process.exit(1);
    }
    body.to_version = v;
  } else {
    body.to = 'previous';
  }

  const res = await fetch(`${apiUrl}${SHIPPIE_API_ROUTES.deployRollback}`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
  });

  const payload = (await res.json()) as RollbackSuccess | RollbackFailure;

  if (!res.ok || 'error' in payload) {
    const reason = 'error' in payload ? payload.error : `http_${res.status}`;
    console.error(`Rollback failed: ${reason}`);
    process.exit(1);
  }

  console.log('');
  console.log(`Rolled back ${payload.slug}`);
  if ('from_version' in payload) {
    console.log(`  from version: ${payload.from_version ?? '(none)'}`);
  }
  console.log(`  to version:   ${payload.to_version ?? payload.version}`);
  console.log(`  deploy id:    ${payload.deploy_id}`);
  if (payload.csp_stale) {
    console.log('');
    console.log(`  ${ROLLBACK_COPY.legacyCspWarning}`);
  } else if (payload.meta_restored) {
    console.log(`  ${ROLLBACK_COPY.metaRestored}`);
  }
  console.log('');
}
