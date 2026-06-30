import { describe, expect, it } from 'vitest';
import {
	humanSize,
	renderAudioViewer,
	renderFallbackCard,
	renderHtmlViewer,
	renderImageViewer,
	renderMarkdownViewer,
	renderSvgViewer,
	MD_RENDER_FN,
	type ViewerCtx
} from './viewers';
import { kindForFile, ogMetaFor, viewerForFile } from './registry';
import { renderShell } from './viewer-shell';

function ctx(overrides: Partial<ViewerCtx> = {}): ViewerCtx {
	return {
		assetUrl: 'https://cdn.example/d/abc/photo.png',
		rawUrl: 'https://cdn.example/d/abc/raw/photo.png',
		fileName: 'photo.png',
		sizeBytes: 2048,
		baseHref: 'https://cdn.example/d/abc/',
		...overrides
	};
}

/** A tiny in-Node executor for the client-side markdown function string. */
function runMarkdown(src: string): string {
	// eslint-disable-next-line @typescript-eslint/no-implied-eval
	const factory = new Function(`${MD_RENDER_FN}\nreturn renderMarkdown;`);
	const fn = factory() as (s: string) => string;
	return fn(src);
}

describe('viewer-shell', () => {
	const html = renderShell({
		title: 'Hi',
		bodyHtml: '<p>body</p>',
		downloadUrl: 'https://x/raw',
		fileName: 'a.png',
		baseHref: 'https://x/'
	});

	it('produces a full HTML document with viewport', () => {
		expect(html).toContain('<!DOCTYPE html>');
		expect(html).toContain('name="viewport"');
		expect(html).toContain('<base href="https://x/">');
	});

	it('shows the Shippie wordmark, copy/share chrome and an explicit download link', () => {
		expect(html).toContain('Shippie');
		expect(html).toContain('Copy link');
		expect(html).toContain('Share');
		expect(html).toContain('href="https://x/raw"');
		expect(html).toContain('download="a.png"');
	});

	it('escapes the title and file name', () => {
		const evil = renderShell({
			title: '<script>x</script>',
			bodyHtml: '',
			downloadUrl: '#',
			fileName: '<b>n</b>'
		});
		expect(evil).toContain('&lt;script&gt;');
		expect(evil).not.toContain('<script>x</script>');
		expect(evil).toContain('&lt;b&gt;n&lt;/b&gt;');
	});
});

describe('humanSize', () => {
	it('formats bytes/KB/MB', () => {
		expect(humanSize(512)).toBe('512 B');
		expect(humanSize(2048)).toBe('2 KB');
		expect(humanSize(1024 * 1024 * 3)).toBe('3 MB');
	});
});

describe('renderImageViewer', () => {
	const html = renderImageViewer(ctx());
	it('references the raw url via <img> and offers download', () => {
		expect(html).toContain('<img src="https://cdn.example/d/abc/raw/photo.png"');
		expect(html).toContain('download="photo.png"');
	});
	it('shows a dimensions/size caption and uses only the Shippie shell script', () => {
		expect(html).toContain('2 KB');
		expect(html).toContain('data-copy');
		expect(html).not.toContain('<script>alert');
	});
});

describe('renderAudioViewer', () => {
	const html = renderAudioViewer(ctx({ fileName: 'song.mp3', rawUrl: 'https://cdn/raw/song.mp3' }));
	it('uses <audio controls> pointing at the raw url', () => {
		expect(html).toContain('<audio controls src="https://cdn/raw/song.mp3"');
		expect(html).toContain('download="song.mp3"');
	});
	it('renders a static decorative bar motif, not a real waveform', () => {
		expect(html).toContain('aria-hidden="true"');
		// purely decorative <span> bars, no audio decoding APIs
		expect(html).not.toContain('AudioContext');
		expect(html).not.toContain('decodeAudioData');
	});
});

describe('renderHtmlViewer', () => {
	const html = renderHtmlViewer(ctx({ fileName: 'index.html', rawUrl: 'https://cdn/raw/index.html?raw=1' }));
	it('uses a sandboxed iframe and explicit download action', () => {
		expect(html).toContain('<iframe');
		expect(html).toContain('sandbox=""');
		expect(html).toContain('src="https://cdn/raw/index.html?raw=1&amp;preview=1"');
		expect(html).toContain('download="index.html"');
	});

	it('does not inline the HTML artefact', () => {
		expect(html).not.toContain('<h1>');
		expect(html).not.toContain('<script>alert');
	});
});

describe('renderMarkdownViewer', () => {
	const html = renderMarkdownViewer(ctx({ fileName: 'doc.md', rawUrl: 'https://cdn/raw/doc.md' }));
	it('fetches its own raw url client-side and sets base href', () => {
		expect(html).toContain('fetch("https://cdn/raw/doc.md")');
		expect(html).toContain('<base href="https://cdn.example/d/abc/">');
		expect(html).toContain('download="doc.md"');
	});

	it('markdown fn renders headings, links, emphasis and code', () => {
		const out = runMarkdown('# Title\n\nHello **bold** and *em* and `code`.\n\n[link](https://e.com)');
		expect(out).toContain('<h1>Title</h1>');
		expect(out).toContain('<strong>bold</strong>');
		expect(out).toContain('<em>em</em>');
		expect(out).toContain('<code>code</code>');
		expect(out).toContain('<a href="https://e.com"');
	});

	it('markdown fn renders lists and fenced code blocks', () => {
		const out = runMarkdown('- one\n- two\n\n```\ncode here\n```');
		expect(out).toContain('<ul><li>one</li><li>two</li></ul>');
		expect(out).toContain('<pre><code>code here</code></pre>');
	});

	it('ESCAPES injected <script> in the markdown source', () => {
		const out = runMarkdown('Hello <script>alert(1)</script> world');
		expect(out).not.toContain('<script>alert(1)</script>');
		expect(out).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
	});

	it('escapes html inside fenced code blocks too', () => {
		const out = runMarkdown('```\n<script>evil()</script>\n```');
		expect(out).not.toContain('<script>evil()</script>');
		expect(out).toContain('&lt;script&gt;evil()&lt;/script&gt;');
	});

	it('rejects javascript: link hrefs', () => {
		const out = runMarkdown('[x](javascript:alert(1))');
		expect(out).not.toContain('javascript:');
	});
});

describe('renderSvgViewer', () => {
	const html = renderSvgViewer({
		assetUrl: 'https://cdn.example/d/abc/graphic.svg?raw=1',
		rawUrl: 'https://cdn.example/d/abc/graphic.svg?raw=1',
		fileName: 'graphic.svg',
		sizeBytes: 512,
		baseHref: 'https://cdn.example/d/abc/'
	});

	it('references the raw url via <img> for safe sandboxed display', () => {
		expect(html).toContain('<img src="https://cdn.example/d/abc/graphic.svg?raw=1"');
		expect(html).toContain('download="graphic.svg"');
	});

	it('shows SVG caption without executing SVG as an object/embed', () => {
		expect(html).toContain('SVG');
		expect(html).toContain('data-copy');
	});

	it('uses <img> (not <object> or <embed>) so SVG scripts are inert', () => {
		expect(html).not.toContain('<object');
		expect(html).not.toContain('<embed');
	});

	it('renders the collect footer when provided', () => {
		const withCta = renderSvgViewer({
			assetUrl: 'https://cdn.example/d/abc/graphic.svg?raw=1',
			rawUrl: 'https://cdn.example/d/abc/graphic.svg?raw=1',
			fileName: 'graphic.svg',
			sizeBytes: 512,
			baseHref: 'https://cdn.example/d/abc/',
			footerHtml: '<span class="v-collect"><a href="https://shippie.app/f/drp-abc">Leave a reaction</a></span>'
		});
		expect(withCta).toContain('v-collect');
		expect(withCta).toContain('/f/drp-abc');
	});
});

describe('renderFallbackCard', () => {
	const html = renderFallbackCard(ctx({ fileName: 'archive.zip', sizeBytes: 1024 * 1024 * 5 }));
	it('shows the file name, human size and a prominent download button', () => {
		expect(html).toContain('archive.zip');
		expect(html).toContain('5 MB');
		expect(html).toContain('download="archive.zip"');
		expect(html).toContain('ZIP file');
	});
	it('does not render the bytes', () => {
		expect(html).not.toContain('<img');
		expect(html).not.toContain('<audio');
	});
});

describe('registry', () => {
	it('dispatches by extension', () => {
		expect(viewerForFile('a.png')).toBe(renderImageViewer);
		expect(viewerForFile('B.JPG')).toBe(renderImageViewer);
		expect(viewerForFile('track.mp3')).toBe(renderAudioViewer);
		expect(viewerForFile('index.html')).toBe(renderHtmlViewer);
		expect(viewerForFile('page.HTM')).toBe(renderHtmlViewer);
		expect(viewerForFile('readme.md')).toBe(renderMarkdownViewer);
		expect(viewerForFile('graphic.svg')).toBe(renderSvgViewer);
		expect(viewerForFile('logo.SVG')).toBe(renderSvgViewer);
		expect(viewerForFile('tool.exe')).toBeNull();
		expect(viewerForFile('noext')).toBeNull();
	});

	it('classifies kinds and handles query/hash suffixes', () => {
		expect(kindForFile('x.webp?v=2')).toBe('image');
		expect(kindForFile('x.ogg#t=1')).toBe('audio');
		expect(kindForFile('x.html')).toBe('html');
		expect(kindForFile('x.svg')).toBe('svg');
		expect(kindForFile('x.bin')).toBeNull();
	});

	it('ogMetaFor sets og:image only for image kind', () => {
		const imgMeta = ogMetaFor(ctx(), 'image');
		expect(imgMeta).toContain('og:image');
		expect(imgMeta).toContain('content="https://cdn.example/d/abc/raw/photo.png"');
		expect(imgMeta).toContain('summary_large_image');

		const audioMeta = ogMetaFor(ctx({ fileName: 's.mp3' }), 'audio');
		expect(audioMeta).not.toContain('og:image');
		expect(audioMeta).toContain('og:type" content="audio"');
	});
});

describe('no base64 inlining of the asset', () => {
	it('viewers reference urls, never data: payloads', () => {
		for (const html of [
			renderImageViewer(ctx()),
			renderAudioViewer(ctx({ fileName: 's.mp3' })),
			renderHtmlViewer(ctx({ fileName: 'index.html' })),
			renderMarkdownViewer(ctx({ fileName: 'd.md' })),
			renderSvgViewer(ctx({ fileName: 'g.svg' })),
			renderFallbackCard(ctx({ fileName: 'f.zip' }))
		]) {
			expect(html).not.toMatch(/data:[^"']*;base64/);
		}
	});
});
