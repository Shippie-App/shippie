import { describe, expect, it, vi } from 'vitest';
import { createHttpEdgeFallback } from './edge-ai-client';

describe('createHttpEdgeFallback', () => {
  it('POSTs the request to the default endpoint and returns the parsed result', async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(JSON.stringify({ task: 'generate', output: 'hello world', source: 'edge' }), { status: 200 }),
    ) as unknown as typeof fetch;
    const fallback = createHttpEdgeFallback({ fetchImpl });

    const out = await fallback({ task: 'generate', input: 'say hi' });

    expect(out).toEqual({ task: 'generate', output: 'hello world', source: 'edge' });
    const [url, init] = (fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls[0]!;
    expect(url).toBe('/__shippie/ai');
    expect((init as RequestInit).method).toBe('POST');
    expect(JSON.parse(String((init as RequestInit).body))).toEqual({ task: 'generate', input: 'say hi' });
  });

  it('honours a custom endpoint', async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(JSON.stringify({ output: 'x', source: 'edge' }), { status: 200 }),
    ) as unknown as typeof fetch;
    await createHttpEdgeFallback({ fetchImpl, endpoint: '/custom/ai' })({ task: 'summarise', input: 'x' });
    expect((fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls[0]![0]).toBe('/custom/ai');
  });

  it('resolves unavailable (never throws) on a non-OK response', async () => {
    const fetchImpl = vi.fn(async () => new Response('err', { status: 500 })) as unknown as typeof fetch;
    const out = await createHttpEdgeFallback({ fetchImpl })({ task: 'generate', input: 'x' });
    expect(out).toEqual({ task: 'generate', output: null, source: 'unavailable' });
  });

  it('resolves unavailable when fetch throws', async () => {
    const fetchImpl = vi.fn(async () => {
      throw new Error('offline');
    }) as unknown as typeof fetch;
    const out = await createHttpEdgeFallback({ fetchImpl })({ task: 'translate', input: 'x' });
    expect(out.source).toBe('unavailable');
  });

  it('resolves unavailable on a malformed body', async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ nope: 1 }), { status: 200 })) as unknown as typeof fetch;
    const out = await createHttpEdgeFallback({ fetchImpl })({ task: 'generate', input: 'x' });
    expect(out.source).toBe('unavailable');
  });
});
