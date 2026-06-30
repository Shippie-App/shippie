import { describe, expect, it } from 'vitest';
import { parseFeed, stripHtml, decodeEntities } from './rss';

const RSS_SAMPLE = `<?xml version="1.0"?>
<rss version="2.0"><channel>
  <title>BBC Sport - Arsenal</title>
  <item>
    <title>Arsenal sign midfielder on five-year deal</title>
    <link>https://www.bbc.co.uk/sport/football/123</link>
    <description><![CDATA[<p>Arsenal have completed the signing of a midfielder.</p>]]></description>
    <pubDate>Wed, 10 Jun 2026 09:00:00 GMT</pubDate>
    <guid>https://www.bbc.co.uk/sport/football/123</guid>
  </item>
  <item>
    <title>Arteta praises squad depth</title>
    <link>https://www.bbc.co.uk/sport/football/124</link>
    <description>The manager spoke ahead of the weekend.</description>
    <pubDate>Wed, 10 Jun 2026 11:00:00 GMT</pubDate>
  </item>
</channel></rss>`;

const ATOM_SAMPLE = `<?xml version="1.0"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>Guardian Arsenal</title>
  <entry>
    <title>Arsenal complete midfielder signing</title>
    <link rel="alternate" href="https://www.theguardian.com/football/arsenal/1"/>
    <summary>The Gunners have added to their midfield.</summary>
    <published>2026-06-10T10:30:00Z</published>
    <id>tag:guardian,2026:1</id>
  </entry>
</feed>`;

describe('parseFeed', () => {
  it('parses RSS 2.0 items with CDATA bodies and stable guids', () => {
    const items = parseFeed(RSS_SAMPLE);
    expect(items).toHaveLength(2);
    expect(items[0].title).toBe('Arsenal sign midfielder on five-year deal');
    expect(items[0].link).toBe('https://www.bbc.co.uk/sport/football/123');
    expect(items[0].description).toBe('Arsenal have completed the signing of a midfielder.');
    expect(items[0].pubDate).toBe('2026-06-10T09:00:00.000Z'); // normalised to ISO
    expect(items[0].guid).toBe('https://www.bbc.co.uk/sport/football/123');
  });

  it('parses Atom entries (href link attr, summary, published)', () => {
    const items = parseFeed(ATOM_SAMPLE);
    expect(items).toHaveLength(1);
    expect(items[0].title).toBe('Arsenal complete midfielder signing');
    expect(items[0].link).toBe('https://www.theguardian.com/football/arsenal/1');
    expect(items[0].description).toBe('The Gunners have added to their midfield.');
    expect(items[0].pubDate).toBe('2026-06-10T10:30:00.000Z');
  });

  it('returns [] for junk / non-feed input rather than throwing', () => {
    expect(parseFeed('<html><body>not a feed</body></html>')).toEqual([]);
    expect(parseFeed('')).toEqual([]);
    expect(parseFeed('garbage')).toEqual([]);
  });

  it('skips empty items (no title and no body)', () => {
    const xml = '<rss><channel><item></item><item><title>Real</title></item></channel></rss>';
    expect(parseFeed(xml)).toHaveLength(1);
  });
});

describe('html/entity helpers', () => {
  it('strips tags and decodes entities, amp last', () => {
    expect(stripHtml('<p>Tom &amp; Jerry &lt;3</p>')).toBe('Tom & Jerry <3');
    expect(decodeEntities('Saka&#39;s goal')).toBe("Saka's goal");
  });
});
