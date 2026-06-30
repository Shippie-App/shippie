/**
 * Vault abuse controls. Rate-limit keys are salted + daily-rotating (the
 * analytics/visit-record.ts pattern) — never raw IPs. Degrades OPEN when no
 * AUTH_SECRET is present (like visit-record), so a missing secret can't lock
 * everyone out.
 */
import type { VaultKv } from './auth';
import { sha256Hex } from './crypto';

/** A salted, daily-rotating rate-limit key. Returns null when no secret is set. */
export async function rateKey(purpose: string, ip: string, authSecret: string | undefined): Promise<string | null> {
  if (!authSecret) return null;
  const day = new Date().toISOString().slice(0, 10);
  const salt = await sha256Hex(`${authSecret}:vault-salt:${day}`);
  const id = await sha256Hex(`${salt}:${purpose}:${ip}`);
  return `vault:rl:${purpose}:${id}`;
}

/** Increment + check a fixed-window counter. Allows when key is null (degrade open). */
export async function checkVaultRateLimit(
  kv: VaultKv,
  key: string | null,
  limit: number,
  windowS: number,
): Promise<boolean> {
  if (!key) return true;
  const current = parseInt((await kv.get(key)) ?? '0', 10);
  if (current >= limit) return false;
  await kv.put(key, String(current + 1), { expirationTtl: windowS });
  return true;
}
