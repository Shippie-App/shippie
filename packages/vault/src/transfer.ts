import { b64url, unb64url, randomBytes, toArrayBuffer, utf8 } from './crypto-utils';

export interface TransferEnvelope { v: 1; iv: string; ct: string }

export async function sealTransfer(mnemonic: string): Promise<{ envelope: TransferEnvelope; keyB64: string }> {
  const key = randomBytes(32);
  const iv = randomBytes(12);
  const aad = utf8('shippie-vault-transfer:v1');
  const cryptoKey = await crypto.subtle.importKey('raw', toArrayBuffer(key), { name: 'AES-GCM' }, false, ['encrypt']);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: toArrayBuffer(iv), additionalData: toArrayBuffer(aad) }, cryptoKey, toArrayBuffer(utf8(mnemonic))));
  return { envelope: { v: 1, iv: b64url(iv), ct: b64url(ct) }, keyB64: b64url(key) };
}

export async function openTransfer(envelope: TransferEnvelope, keyB64: string): Promise<string> {
  const keyBytes = unb64url(keyB64);
  const aad = utf8('shippie-vault-transfer:v1');
  const cryptoKey = await crypto.subtle.importKey('raw', toArrayBuffer(keyBytes), { name: 'AES-GCM' }, false, ['decrypt']);
  const plain = new Uint8Array(await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(unb64url(envelope.iv)), additionalData: toArrayBuffer(aad) },
    cryptoKey,
    toArrayBuffer(unb64url(envelope.ct))
  ));
  return new TextDecoder().decode(plain);
}

export async function fetchTransferEnvelope(
  transferId: string,
  opts: { baseUrl?: string; fetchImpl?: typeof fetch }
): Promise<TransferEnvelope | null> {
  const f = opts.fetchImpl ?? globalThis.fetch.bind(globalThis);
  const res = await f(`${opts.baseUrl ?? ''}/__shippie/vault/transfer/${encodeURIComponent(transferId)}`);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error('fetchTransferEnvelope failed: ' + res.status);
  return ((await res.json()) as { envelope: TransferEnvelope }).envelope;
}
