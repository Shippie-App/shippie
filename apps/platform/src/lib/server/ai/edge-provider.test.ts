import { describe, expect, it, vi } from 'vitest';
import {
  EDGE_AI_MODEL,
  httpProvider,
  resolveEdgeAiProvider,
  workersAiProvider,
  type WorkersAi,
} from './edge-provider';

describe('resolveEdgeAiProvider precedence', () => {
  it('prefers the HTTP provider when URL + token are set', async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(JSON.stringify({ output: 'via-http', source: 'edge' }), { status: 200 }),
    ) as unknown as typeof fetch;
    const ai: WorkersAi = { run: vi.fn(async () => ({ response: 'via-ai' })) };
    const provider = resolveEdgeAiProvider(
      { SHIPPIE_AI_URL: 'https://shim.example/ai', SHIPPIE_AI_TOKEN: 't', AI: ai },
      fetchImpl,
    );
    const out = await provider.run({ task: 'generate', input: 'hi' });
    expect(out.output).toBe('via-http');
    expect(ai.run).not.toHaveBeenCalled();
  });

  it('uses the Workers-AI binding when no HTTP gateway is set', async () => {
    const ai: WorkersAi = { run: vi.fn(async () => ({ response: 'via-ai' })) };
    const provider = resolveEdgeAiProvider({ AI: ai });
    const out = await provider.run({ task: 'summarise', input: 'long text' });
    expect(out.source).toBe('edge');
    expect(out.output).toBe('via-ai');
  });

  it('falls back to unavailable when nothing is configured', async () => {
    const provider = resolveEdgeAiProvider({});
    const out = await provider.run({ task: 'generate', input: 'hi' });
    expect(out).toEqual({ task: 'generate', output: null, source: 'unavailable' });
  });
});

describe('workersAiProvider', () => {
  it('returns an edge result and calls the configured model with chat messages', async () => {
    const run = vi.fn(async () => ({ response: 'a summary' }));
    const out = await workersAiProvider({ run }).run({ task: 'summarise', input: 'text' });
    expect(out).toEqual({ task: 'summarise', output: 'a summary', source: 'edge' });
    expect(run).toHaveBeenCalledWith(EDGE_AI_MODEL, {
      messages: [
        { role: 'system', content: expect.any(String) },
        { role: 'user', content: 'text' },
      ],
    });
  });

  it('threads the translate target language from options into the prompt', async () => {
    const run = vi.fn(async (_model: string, _inputs: Record<string, unknown>) => ({ response: 'bonjour' }));
    await workersAiProvider({ run }).run({ task: 'translate', input: 'hello', options: { to: 'French' } });
    const inputs = run.mock.calls[0]![1] as { messages: { content: string }[] };
    expect(inputs.messages[0]!.content).toContain('French');
  });

  it('fails closed (unavailable) when the model throws', async () => {
    const run = vi.fn(async () => {
      throw new Error('AI down');
    });
    const out = await workersAiProvider({ run }).run({ task: 'generate', input: 'x' });
    expect(out.source).toBe('unavailable');
  });

  it('fails closed when the model returns no usable text', async () => {
    const run = vi.fn(async () => ({ nonsense: true }));
    const out = await workersAiProvider({ run }).run({ task: 'generate', input: 'x' });
    expect(out.source).toBe('unavailable');
  });

  it('rejects non-generative (local) tasks as unavailable', async () => {
    const run = vi.fn(async () => ({ response: 'should not run' }));
    // 'embed' is a valid AiTask but a *local* one — the provider must refuse it.
    const out = await workersAiProvider({ run }).run({ task: 'embed', input: 'x' });
    expect(out.source).toBe('unavailable');
    expect(run).not.toHaveBeenCalled();
  });
});

describe('httpProvider', () => {
  it('returns the parsed result on a 200', async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(JSON.stringify({ output: 'shim result', source: 'edge' }), { status: 200 }),
    ) as unknown as typeof fetch;
    const out = await httpProvider('https://shim/ai', 'tok', fetchImpl).run({ task: 'generate', input: 'x' });
    expect(out).toEqual({ task: 'generate', output: 'shim result', source: 'edge' });
  });

  it('fails closed on a non-OK response', async () => {
    const fetchImpl = vi.fn(async () => new Response('nope', { status: 502 })) as unknown as typeof fetch;
    const out = await httpProvider('https://shim/ai', 'tok', fetchImpl).run({ task: 'generate', input: 'x' });
    expect(out.source).toBe('unavailable');
  });

  it('fails closed when fetch throws', async () => {
    const fetchImpl = vi.fn(async () => {
      throw new Error('network');
    }) as unknown as typeof fetch;
    const out = await httpProvider('https://shim/ai', 'tok', fetchImpl).run({ task: 'translate', input: 'x' });
    expect(out.source).toBe('unavailable');
  });
});
