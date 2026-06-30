/**
 * Viewer registry — dispatch by FILE EXTENSION (not MIME type).
 *
 * Returns the matching pure render function, or null for unknown types (the
 * caller then uses renderFallbackCard, also re-exported here). Also exports
 * ogMetaFor() for open-graph / twitter card meta tags.
 */
import {
	renderAudioViewer,
	renderFallbackCard,
	renderHtmlViewer,
	renderImageViewer,
	renderMarkdownViewer,
	renderSvgViewer,
	type ViewerCtx
} from './viewers';
import { escapeHtml } from './viewer-shell';

export { renderFallbackCard };
export type { ViewerCtx };

export type ViewerKind = 'image' | 'audio' | 'html' | 'markdown' | 'svg' | 'fallback';
export type ViewerFn = (ctx: ViewerCtx) => string;

const IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'webp', 'avif', 'gif', 'bmp']);
const AUDIO_EXTS = new Set(['mp3', 'wav', 'ogg']);
const HTML_EXTS = new Set(['html', 'htm']);
const MARKDOWN_EXTS = new Set(['md']);
const SVG_EXTS = new Set(['svg']);

function extOf(fileName: string): string {
	const base = fileName.split(/[?#]/)[0] ?? fileName;
	const i = base.lastIndexOf('.');
	return i >= 0 ? base.slice(i + 1).toLowerCase() : '';
}

/** Classify a file by extension. Returns null for unknown (→ fallback). */
export function kindForFile(fileName: string): Exclude<ViewerKind, 'fallback'> | null {
	const ext = extOf(fileName);
	if (IMAGE_EXTS.has(ext)) return 'image';
	if (AUDIO_EXTS.has(ext)) return 'audio';
	if (HTML_EXTS.has(ext)) return 'html';
	if (MARKDOWN_EXTS.has(ext)) return 'markdown';
	if (SVG_EXTS.has(ext)) return 'svg';
	return null;
}

/**
 * Resolve the render function for a file by extension, or null if no dedicated
 * viewer exists (caller falls back to renderFallbackCard).
 */
export function viewerForFile(fileName: string): ViewerFn | null {
	switch (kindForFile(fileName)) {
		case 'image':
			return renderImageViewer;
		case 'audio':
			return renderAudioViewer;
		case 'html':
			return renderHtmlViewer;
		case 'markdown':
			return renderMarkdownViewer;
		case 'svg':
			return renderSvgViewer;
		default:
			return null;
	}
}

/**
 * Open-graph / twitter meta tags for a drop viewer. For image kind, sets
 * og:image / twitter:image to the raw asset URL and uses a large image card.
 */
export function ogMetaFor(ctx: ViewerCtx, kind: ViewerKind): string {
	const title = escapeHtml(ctx.fileName);
	const tags = [
		`<meta property="og:title" content="${title}">`,
		`<meta property="og:type" content="${escapeHtml(kind)}">`,
		`<meta name="twitter:title" content="${title}">`
	];
	if (kind === 'image') {
		const img = escapeHtml(ctx.rawUrl);
		tags.push(`<meta property="og:image" content="${img}">`);
		tags.push(`<meta name="twitter:image" content="${img}">`);
		tags.push(`<meta name="twitter:card" content="summary_large_image">`);
	} else {
		tags.push(`<meta name="twitter:card" content="summary">`);
	}
	return tags.join('\n');
}
