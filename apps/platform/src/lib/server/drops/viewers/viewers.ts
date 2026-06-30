/**
 * Pure render functions for the universal Drop viewers.
 *
 * Each takes a ViewerCtx and returns a complete HTML document (via renderShell).
 * The asset is ALWAYS referenced by URL (rawUrl) — never base64-inlined. No
 * external fetches except a viewer fetching its OWN rawUrl client-side.
 *
 * MVP set: image, audio, markdown, html, fallback, svg.
 */
import { escapeHtml, renderShell, TOKENS } from './viewer-shell';

export interface ViewerCtx {
	/** URL to the asset for display contexts (may carry inline disposition). */
	assetUrl: string;
	/** URL to the raw bytes (what <img>/<audio>/fetch use, and download). */
	rawUrl: string;
	fileName: string;
	sizeBytes: number;
	/** Base href so relative links inside rendered content resolve. */
	baseHref: string;
	/**
	 * Optional trusted footer chrome (the collect-on-content CTA), rendered inside
	 * the Shippie shell footer — never inside the artefact. Set by serveDrop only
	 * when the drop is bound to a feedback collection.
	 */
	footerHtml?: string;
}

/** Human-readable byte size, e.g. 2048 → "2 KB". */
export function humanSize(bytes: number): string {
	if (!Number.isFinite(bytes) || bytes < 0) return '—';
	if (bytes < 1024) return `${bytes} B`;
	const units = ['KB', 'MB', 'GB', 'TB'];
	let value = bytes / 1024;
	let i = 0;
	while (value >= 1024 && i < units.length - 1) {
		value /= 1024;
		i++;
	}
	const rounded = value >= 10 || value % 1 === 0 ? Math.round(value) : Math.round(value * 10) / 10;
	return `${rounded} ${units[i]}`;
}

function extOf(fileName: string): string {
	const i = fileName.lastIndexOf('.');
	return i >= 0 ? fileName.slice(i + 1).toLowerCase() : '';
}

function appendQuery(url: string, query: string): string {
	return `${url}${url.includes('?') ? '&' : '?'}${query}`;
}

/* ---------------------------------------------------------------- image --- */

export function renderImageViewer(ctx: ViewerCtx): string {
	const src = escapeHtml(ctx.rawUrl);
	const alt = escapeHtml(ctx.fileName);
	const caption = `${escapeHtml(extOf(ctx.fileName).toUpperCase())} · ${escapeHtml(humanSize(ctx.sizeBytes))}`;
	const bodyHtml = `
  <img src="${src}" alt="${alt}" style="max-width:100%;max-height:78vh;height:auto;display:block;object-fit:contain">
  <p style="margin:1rem 0 0;font-size:0.74rem;opacity:0.6">${caption}</p>`;
	return renderShell({
		title: ctx.fileName,
		bodyHtml,
		downloadUrl: ctx.rawUrl,
		fileName: ctx.fileName,
		baseHref: ctx.baseHref,
		footerHtml: ctx.footerHtml
	});
}

/* ------------------------------------------------------------------ svg --- */

export function renderSvgViewer(ctx: ViewerCtx): string {
	const src = escapeHtml(ctx.rawUrl);
	const alt = escapeHtml(ctx.fileName);
	const caption = `SVG · ${escapeHtml(humanSize(ctx.sizeBytes))}`;
	// Render the SVG via <img> so the viewer shell's shareableDropCsp applies.
	// An <img> sandbox is stricter than <object>/<embed> — scripts inside the
	// SVG are inert, and no cross-origin frames are opened. This is intentional:
	// the SVG is user-uploaded content; we want to display it, not execute it.
	const bodyHtml = `
  <img src="${src}" alt="${alt}" style="max-width:100%;max-height:78vh;height:auto;display:block;object-fit:contain">
  <p style="margin:1rem 0 0;font-size:0.74rem;opacity:0.6">${caption}</p>`;
	return renderShell({
		title: ctx.fileName,
		bodyHtml,
		downloadUrl: ctx.rawUrl,
		fileName: ctx.fileName,
		baseHref: ctx.baseHref,
		footerHtml: ctx.footerHtml
	});
}

/* ----------------------------------------------------------------- html --- */

export function renderHtmlViewer(ctx: ViewerCtx): string {
	const src = escapeHtml(appendQuery(ctx.rawUrl, 'preview=1'));
	const caption = `HTML · ${escapeHtml(humanSize(ctx.sizeBytes))}`;
	// HTML previews are shown in an iframe sandbox with scripts disabled by the
	// attribute. The raw artefact can still be downloaded explicitly from chrome.
	const bodyHtml = `
  <iframe src="${src}" sandbox="" referrerpolicy="no-referrer"
    style="width:100%;height:min(78vh,900px);border:1px solid ${TOKENS.border};background:#fff;border-radius:22px"></iframe>
  <p style="margin:1rem 0 0;font-size:0.74rem;opacity:0.6">${caption}</p>`;
	return renderShell({
		title: ctx.fileName,
		bodyHtml,
		downloadUrl: ctx.rawUrl,
		fileName: ctx.fileName,
		baseHref: ctx.baseHref,
		footerHtml: ctx.footerHtml
	});
}

/* ---------------------------------------------------------------- audio --- */

/** Static decorative bar motif — NOT a waveform. We never decode the audio. */
function decorativeBars(): string {
	const heights = [22, 48, 34, 64, 40, 80, 30, 56, 44, 72, 26, 60, 38, 50, 28];
	const bars = heights
		.map(
			(h) =>
				`<span style="display:inline-block;width:5px;height:${h}px;background:${TOKENS.accent};opacity:0.65"></span>`
		)
		.join('');
	return `<div aria-hidden="true" style="display:flex;align-items:flex-end;gap:4px;height:80px;margin-bottom:1.4rem">${bars}</div>`;
}

export function renderAudioViewer(ctx: ViewerCtx): string {
	const src = escapeHtml(ctx.rawUrl);
	const caption = `${escapeHtml(extOf(ctx.fileName).toUpperCase())} · ${escapeHtml(humanSize(ctx.sizeBytes))}`;
	const bodyHtml = `
  <div style="width:100%;max-width:560px;text-align:center">
    ${decorativeBars()}
    <p style="margin:0 0 1rem;font-size:0.9rem;word-break:break-all">${escapeHtml(ctx.fileName)}</p>
    <audio controls src="${src}" style="width:100%"></audio>
    <p style="margin:0.9rem 0 0;font-size:0.74rem;opacity:0.6">${caption}</p>
  </div>`;
	return renderShell({
		title: ctx.fileName,
		bodyHtml,
		downloadUrl: ctx.rawUrl,
		fileName: ctx.fileName,
		baseHref: ctx.baseHref,
		footerHtml: ctx.footerHtml
	});
}

/* ------------------------------------------------------------- markdown --- */

/**
 * Tiny, dependency-free Markdown → HTML renderer.
 *
 * Supports: headings, bold, italic, inline code, fenced code blocks, links,
 * unordered + ordered lists, paragraphs. ALL raw text is HTML-escaped FIRST,
 * so embedded <script> (or any tag) is rendered inert. Inline emphasis is then
 * applied to the already-escaped text.
 *
 * Kept ~100 lines and intentionally minimal — this is a preview, not a spec
 * implementation. Shipped to the client as a string and run in the viewer tab.
 */
export const MD_RENDER_FN = `function renderMarkdown(src){
  function esc(s){return s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');}
  function inline(t){
    // t is already HTML-escaped. Apply emphasis on the escaped text.
    t=t.replace(/\`([^\`]+)\`/g,function(_,c){return '<code>'+c+'</code>';});
    t=t.replace(/\\[([^\\]]+)\\]\\(([^)\\s]+)\\)/g,function(_,txt,href){
      if(!/^(https?:|mailto:|\\/|\\.\\/|\\.\\.\\/|[^:]*$)/.test(href))return txt;
      return '<a href="'+href+'" rel="noopener noreferrer">'+txt+'</a>';
    });
    t=t.replace(/\\*\\*([^*]+)\\*\\*/g,'<strong>$1</strong>');
    t=t.replace(/(^|[^*])\\*([^*]+)\\*/g,'$1<em>$2</em>');
    t=t.replace(/_([^_]+)_/g,'<em>$1</em>');
    return t;
  }
  var lines=src.replace(/\\r\\n/g,'\\n').split('\\n');
  var out=[],i=0,inCode=false,codeBuf=[];
  function flushList(items,ordered){
    if(!items.length)return;
    var tag=ordered?'ol':'ul';
    out.push('<'+tag+'>'+items.map(function(x){return '<li>'+inline(esc(x))+'</li>';}).join('')+'</'+tag+'>');
  }
  while(i<lines.length){
    var line=lines[i];
    if(/^\`\`\`/.test(line)){
      if(!inCode){inCode=true;codeBuf=[];}
      else{inCode=false;out.push('<pre><code>'+esc(codeBuf.join('\\n'))+'</code></pre>');}
      i++;continue;
    }
    if(inCode){codeBuf.push(line);i++;continue;}
    var h=/^(#{1,6})\\s+(.*)$/.exec(line);
    if(h){var lvl=h[1].length;out.push('<h'+lvl+'>'+inline(esc(h[2]))+'</h'+lvl+'>');i++;continue;}
    if(/^\\s*[-*+]\\s+/.test(line)){
      var items=[];
      while(i<lines.length&&/^\\s*[-*+]\\s+/.test(lines[i])){items.push(lines[i].replace(/^\\s*[-*+]\\s+/,''));i++;}
      flushList(items,false);continue;
    }
    if(/^\\s*\\d+\\.\\s+/.test(line)){
      var oitems=[];
      while(i<lines.length&&/^\\s*\\d+\\.\\s+/.test(lines[i])){oitems.push(lines[i].replace(/^\\s*\\d+\\.\\s+/,''));i++;}
      flushList(oitems,true);continue;
    }
    if(/^\\s*$/.test(line)){i++;continue;}
    var para=[line];i++;
    while(i<lines.length&&!/^\\s*$/.test(lines[i])&&!/^(#{1,6}\\s|\\s*[-*+]\\s|\\s*\\d+\\.\\s|\`\`\`)/.test(lines[i])){para.push(lines[i]);i++;}
    out.push('<p>'+inline(esc(para.join(' ')))+'</p>');
  }
  if(inCode&&codeBuf.length)out.push('<pre><code>'+esc(codeBuf.join('\\n'))+'</code></pre>');
  return out.join('\\n');
}`;

export function renderMarkdownViewer(ctx: ViewerCtx): string {
	const rawJson = JSON.stringify(ctx.rawUrl);
	const mdStyles = `
    .md-doc{width:100%;max-width:760px;align-self:flex-start;font-size:0.95rem}
    .md-doc h1,.md-doc h2,.md-doc h3,.md-doc h4{color:${TOKENS.text};line-height:1.25;margin:1.4em 0 0.5em}
    .md-doc h1{font-size:1.7rem}.md-doc h2{font-size:1.35rem}.md-doc h3{font-size:1.12rem}
    .md-doc p{margin:0.7em 0}
    .md-doc code{background:${TOKENS.surface};padding:0.1em 0.35em;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:0.88em;border:1px solid ${TOKENS.border}}
    .md-doc pre{background:${TOKENS.surface};border:1px solid ${TOKENS.border};padding:0.9rem;overflow:auto}
    .md-doc pre code{background:none;border:0;padding:0}
    .md-doc img{max-width:100%;height:auto}
    .md-doc ul,.md-doc ol{padding-left:1.4em}
    .md-err{color:${TOKENS.accent};font-size:0.85rem}`;
	const bodyHtml = `
  <style>${mdStyles}</style>
  <article class="md-doc" id="md-doc"><p style="opacity:0.6">Loading…</p></article>
  <script>
  ${MD_RENDER_FN}
  (function(){
    var el=document.getElementById('md-doc');
    fetch(${rawJson}).then(function(r){if(!r.ok)throw new Error('HTTP '+r.status);return r.text();})
      .then(function(t){el.innerHTML=renderMarkdown(t);})
      .catch(function(e){el.innerHTML='<p class="md-err">Could not load document. '+String(e.message||e).replace(/[<>&]/g,'')+'</p>';});
  })();
  </script>`;
	return renderShell({
		title: ctx.fileName,
		bodyHtml,
		downloadUrl: ctx.rawUrl,
		fileName: ctx.fileName,
		baseHref: ctx.baseHref,
		footerHtml: ctx.footerHtml
	});
}

/* ------------------------------------------------------------- fallback --- */

export function renderFallbackCard(ctx: ViewerCtx): string {
	const ext = extOf(ctx.fileName);
	const typeLabel = ext ? `${ext.toUpperCase()} file` : 'File';
	const bodyHtml = `
  <div style="width:100%;max-width:420px;text-align:center;border:1px solid ${TOKENS.border};background:${TOKENS.surface};padding:2rem 1.6rem">
    <p style="margin:0 0 0.4rem;font-size:1.05rem;font-weight:500;word-break:break-all">${escapeHtml(ctx.fileName)}</p>
    <p style="margin:0 0 1.6rem;font-size:0.8rem;opacity:0.6">${escapeHtml(typeLabel)} · ${escapeHtml(humanSize(ctx.sizeBytes))}</p>
    <a href="${escapeHtml(ctx.rawUrl)}" download="${escapeHtml(ctx.fileName)}"
       style="display:inline-block;padding:0.7rem 1.6rem;background:${TOKENS.accent};color:${TOKENS.bg};font-size:0.9rem;font-weight:500">Download</a>
  </div>`;
	return renderShell({
		title: ctx.fileName,
		bodyHtml,
		downloadUrl: ctx.rawUrl,
		fileName: ctx.fileName,
		baseHref: ctx.baseHref,
		footerHtml: ctx.footerHtml
	});
}
