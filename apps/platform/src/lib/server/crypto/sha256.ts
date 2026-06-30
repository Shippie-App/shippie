/**
 * Shared SHA-256 helper for apps/platform server code.
 *
 * Consolidates the ~5 inline copies that previously lived in:
 *   - lib/server/auth/api-token.ts
 *   - lib/server/drops/service.ts
 *   - lib/server/collections/service.ts
 *   - routes/api/deploy/trial/+server.ts
 *   - routes/api/c/+server.ts
 *
 * Packages (packages/intelligence, packages/offline-capsule, packages/local-db,
 * packages/app-package-builder) each keep their own copy intentionally — they
 * are independently versioned and must not take a runtime dependency on the
 * platform layer.
 */

const _textEncoder = new TextEncoder();

/**
 * Compute the SHA-256 digest of `input` and return it as a lowercase hex string.
 *
 * @param input - A UTF-8 string, a Uint8Array, or an ArrayBuffer.
 * @returns 64-character lowercase hex digest.
 */
export async function sha256Hex(input: string | Uint8Array | ArrayBuffer): Promise<string> {
  let buf: ArrayBuffer;
  if (typeof input === 'string') {
    const encoded = _textEncoder.encode(input);
    buf = encoded.buffer.slice(encoded.byteOffset, encoded.byteOffset + encoded.byteLength) as ArrayBuffer;
  } else if (input instanceof Uint8Array) {
    buf = input.buffer.slice(input.byteOffset, input.byteOffset + input.byteLength) as ArrayBuffer;
  } else {
    buf = input;
  }
  const digest = await crypto.subtle.digest('SHA-256', buf);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}
