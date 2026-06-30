import { describe, expect, it, vi } from 'vitest';
import {
  aiGateway,
  fetchCandidates,
  resolveNewsGateway,
  CANNON_AI_MODEL,
  type WorkersAi,
} from './gateway';

const RSS = (items: string) => `<rss version="2.0"><channel>${items}</channel></rss>`;
const ITEM = (title: string, link: string, date: string, desc = 'body text here for the story') =>
  `<item><title>${title}</title><link>${link}</link><description>${desc}</description><pubDate>${date}</pubDate></item>`;

const NOW = Date.parse('2026-06-10T12:00:00Z');
const RECENT = 'Wed, 10 Jun 2026 09:00:00 GMT';
const OLD = 'Wed, 01 Jan 2025 09:00:00 GMT';

describe('fetchCandidates', () => {
  it('fetches + parses a sample RSS feed into normalised candidates', async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(RSS(ITEM('Arsenal sign midfielder', 'https://bbc.co.uk/sport/1', RECENT)), { status: 200 }),
    ) as unknown as typeof fetch;

    const cands = await fetchCandidates(
      { CANNON_NEWS_SOURCES: 'BBC|major|https://bbc.co.uk/feed.xml' },
      { fetchImpl, nowMs: NOW },
    );
    expect(cands).toHaveLength(1);
    expect(cands[0]).toMatchObject({
      sourceName: 'BBC',
      url: 'https://bbc.co.uk/sport/1',
      title: 'Arsenal sign midfielder',
    });
    expect(cands[0].text).toBe('body text here for the story');
    expect(cands[0].publishedAt).toBe('2026-06-10T09:00:00.000Z');
    expect(cands[0].id).toMatch(/^cnn-/);
  });

  it('windows out items older than ~72h', async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(
        RSS(
          ITEM('Fresh story', 'https://x.com/1', RECENT) + ITEM('Ancient story', 'https://x.com/2', OLD),
        ),
        { status: 200 },
      ),
    ) as unknown as typeof fetch;
    const cands = await fetchCandidates(
      { CANNON_NEWS_SOURCES: 'https://x.com/feed.xml' },
      { fetchImpl, nowMs: NOW },
    );
    expect(cands.map((c) => c.title)).toEqual(['Fresh story']);
  });

  it('survives a dead feed — one failure does not fail the whole run', async () => {
    const fetchImpl = vi.fn(async (url: string) => {
      if (url.includes('dead')) throw new Error('ECONNRESET');
      if (url.includes('404')) return new Response('nope', { status: 404 });
      return new Response(RSS(ITEM('Live story', 'https://good.com/1', RECENT)), { status: 200 });
    }) as unknown as typeof fetch;

    const cands = await fetchCandidates(
      {
        CANNON_NEWS_SOURCES:
          'https://dead.com/feed.xml,https://404.com/feed.xml,https://good.com/feed.xml',
      },
      { fetchImpl, nowMs: NOW },
    );
    expect(cands).toHaveLength(1);
    expect(cands[0].title).toBe('Live story');
  });

  it('dedupes identical items surfaced twice', async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(
        RSS(ITEM('Same', 'https://x.com/dup', RECENT) + ITEM('Same', 'https://x.com/dup', RECENT)),
        { status: 200 },
      ),
    ) as unknown as typeof fetch;
    const cands = await fetchCandidates(
      { CANNON_NEWS_SOURCES: 'https://x.com/feed.xml' },
      { fetchImpl, nowMs: NOW },
    );
    expect(cands).toHaveLength(1);
  });

  it('filters broad football feeds down to Arsenal-relevant items', async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(
        RSS(
          ITEM('England name squad', 'https://bbc.co.uk/sport/2', RECENT, 'General tournament update') +
            ITEM('Saka fitness update', 'https://bbc.co.uk/sport/3', RECENT, 'Arsenal winger in report'),
        ),
        { status: 200 },
      ),
    ) as unknown as typeof fetch;

    const cands = await fetchCandidates(
      { CANNON_NEWS_SOURCES: 'BBC Football|major|https://bbc.co.uk/sport/football/rss.xml' },
      { fetchImpl, nowMs: NOW },
    );
    expect(cands.map((c) => c.title)).toEqual(['Saka fitness update']);
  });

  it('also filters the broad Sky Sports feed before it reaches the AI gate', async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(
        RSS(
          ITEM('Golf latest from Birkdale', 'https://skysports.com/golf/1', RECENT, 'General golf update') +
            ITEM('Havertz starts for Germany', 'https://skysports.com/football/2', RECENT, 'Arsenal forward in World Cup report'),
        ),
        { status: 200 },
      ),
    ) as unknown as typeof fetch;

    const cands = await fetchCandidates(
      { CANNON_NEWS_SOURCES: 'Sky Sports|major|https://skysports.com/rss/12040' },
      { fetchImpl, nowMs: NOW },
    );
    expect(cands.map((c) => c.title)).toEqual(['Havertz starts for Germany']);
  });

  it('treats the Sky RSS URL as broad even when the source name is inferred', async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(
        RSS(
          ITEM('Golf latest from Birkdale', 'https://skysports.com/golf/1', RECENT, 'General golf update') +
            ITEM('Havertz starts for Germany', 'https://skysports.com/football/2', RECENT, 'Arsenal forward in World Cup report'),
        ),
        { status: 200 },
      ),
    ) as unknown as typeof fetch;

    const cands = await fetchCandidates(
      { CANNON_NEWS_SOURCES: 'https://www.skysports.com/rss/12040' },
      { fetchImpl, nowMs: NOW },
    );
    expect(cands.map((c) => c.title)).toEqual(['Havertz starts for Germany']);
  });
});

describe('resolveNewsGateway precedence', () => {
  it('returns null in manual mode (no AI url, no env.AI)', () => {
    expect(resolveNewsGateway({})).toBeNull();
  });

  it('uses the Workers-AI binding when env.AI is present', () => {
    const ai: WorkersAi = { run: async () => ({ response: '{}' }) };
    expect(resolveNewsGateway({ AI: ai })).not.toBeNull();
  });

  it('prefers an explicit HTTP gateway over env.AI', () => {
    const ai: WorkersAi = { run: async () => ({ response: '{}' }) };
    const gw = resolveNewsGateway(
      { AI: ai, CANNON_NEWS_AI_URL: 'https://wrap.example', CANNON_NEWS_AI_TOKEN: 't' },
      (async () => new Response('{}', { status: 200 })) as unknown as typeof fetch,
    );
    expect(gw).not.toBeNull();
  });
});

describe('aiGateway — Workers AI calls + fail-closed', () => {
  it('calls env.AI.run with the configured model and parses JSON out of prose', async () => {
    const run = vi.fn(async () => ({
      response: 'Sure! Here is the JSON: {"faithful":true,"corroboratingSources":["BBC"],"confidence":0.9}',
    }));
    const gw = aiGateway({ run } as WorkersAi);
    const verdict = await gw.verify(
      { title: 't', body: 'b' },
      [{ id: '1', sourceName: 'BBC', title: 't', text: 'b', publishedAt: '2026-06-10T09:00:00Z' }],
    );
    expect(run).toHaveBeenCalledWith(CANNON_AI_MODEL, expect.objectContaining({ messages: expect.any(Array) }));
    expect(verdict).toEqual({ faithful: true, corroboratingSources: ['BBC'], confidence: 0.9 });
  });

  it('fails closed (non-faithful) when the model throws', async () => {
    const gw = aiGateway({ run: async () => { throw new Error('AI down'); } } as WorkersAi);
    const verdict = await gw.verify({ title: 't', body: 'b' }, []);
    expect(verdict).toEqual({ faithful: false, corroboratingSources: [], confidence: 0 });
  });

  it('summarise returns an empty body on an unparseable response (cannot publish)', async () => {
    const gw = aiGateway({ run: async () => ({ response: 'no json here' }) } as WorkersAi);
    const out = await gw.summarise({ id: '1', sourceName: 'BBC', title: 'Title', text: 'x', publishedAt: '2026-06-10T09:00:00Z' });
    expect(out.body).toBe('');
    expect(out.title).toBe('Title');
  });
});
