/**
 * Shared layout for every universal Drop viewer.
 *
 * One clean Shippie family: content-first, quiet spatial glass chrome. The
 * artefact is the hero — the shell is just a title, Copy/Share, an explicit
 * Download action, and a small Shippie wordmark footer.
 *
 * Pure: no I/O, no globals. Returns a complete, self-contained, CSP-safe HTML
 * document string. The asset is ALWAYS referenced by URL — never base64-inlined.
 */

/** Escape text for safe interpolation into HTML element content / attributes. */
export function escapeHtml(value: string): string {
	return String(value)
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&#39;');
}

export interface ShellOptions {
	/** Plain-text title (escaped for you). */
	title: string;
	/** Trusted HTML for the main stage. Caller is responsible for its safety. */
	bodyHtml: string;
	/** URL the download affordance points at (the raw asset). */
	downloadUrl: string;
	/** Suggested download file name (also shown as the quiet title). */
	fileName: string;
	/** Optional <base href> so relative URLs inside bodyHtml resolve. */
	baseHref?: string;
	/** Optional extra <head> markup (e.g. og/twitter meta tags). Trusted. */
	headExtra?: string;
	/**
	 * Optional trusted HTML appended INSIDE the Shippie footer chrome (above the
	 * wordmark). Used for the collect-on-content CTA. Never rendered inside the
	 * user artefact — this is Shippie-owned shell only.
	 */
	footerHtml?: string;
}

export interface LiveShellOptions {
	/** Plain-text page/site title (escaped for you). */
	title: string;
	/** The raw entry URL loaded inside the live sandbox iframe. */
	rawUrl: string;
	/** Suggested source download filename. */
	fileName: string;
	/** Drop id for the report endpoint. */
	dropId: string;
	/** Apex Shippie origin, e.g. https://shippie.app. */
	apexOrigin: string;
}

/** Brand dark palette — kept inline so the shell is fully self-contained. */
const TOKENS = {
	bg: '#0b0807',
	surface: 'rgba(32, 28, 23, 0.58)',
	text: '#EDE4D3',
	accent: '#E8603C',
	border: 'rgba(247, 239, 226, 0.14)'
};

export function renderShell(opts: ShellOptions): string {
	const { title, bodyHtml, downloadUrl, fileName, baseHref, headExtra, footerHtml } = opts;
	const baseTag = baseHref ? `<base href="${escapeHtml(baseHref)}">` : '';
	const safeTitle = escapeHtml(title);
	const safeFile = escapeHtml(fileName);
	const safeDownload = escapeHtml(downloadUrl);
	const safeFileJson = JSON.stringify(fileName).replace(/</g, '\\u003c');

	return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
${baseTag}
<title>${safeTitle}</title>
${headExtra ?? ''}
<style>
  *,*::before,*::after{box-sizing:border-box}
  html,body{margin:0;padding:0}
  body{
    background:${TOKENS.bg};color:${TOKENS.text};
    font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;
    line-height:1.55;min-height:100vh;display:flex;flex-direction:column;overflow-x:clip;
  }
  body::before{content:"";position:fixed;inset:0;pointer-events:none;background:radial-gradient(circle at 50% 12%,rgba(232,96,60,.14),transparent 34rem),linear-gradient(rgba(247,239,226,.024) 1px,transparent 1px),linear-gradient(90deg,rgba(247,239,226,.022) 1px,transparent 1px);background-size:auto,44px 44px,44px 44px;opacity:.7}
  a{color:${TOKENS.accent};text-decoration:none}
  a:hover{text-decoration:underline}
  button{font:inherit}
  .v-head{
    position:relative;z-index:1;display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:1rem;
    width:min(1180px,calc(100% - 28px));margin:calc(18px + env(safe-area-inset-top)) auto 0;
    padding:.75rem .85rem;border:1px solid ${TOKENS.border};border-radius:22px;
    background:rgba(247,239,226,.035);font-size:.82rem;
  }
  .v-title{font-weight:500;color:${TOKENS.text};word-break:break-all}
  .v-actions{display:flex;align-items:center;justify-content:flex-end;gap:.45rem;flex-wrap:wrap}
  .v-btn{
    min-height:40px;display:inline-flex;align-items:center;justify-content:center;
    padding:0 .9rem;border:1px solid ${TOKENS.border};border-radius:999px;
    background:rgba(247,239,226,.035);color:${TOKENS.text};white-space:nowrap;
    font-size:.82rem;cursor:pointer;text-decoration:none;
  }
  .v-btn:hover{text-decoration:none;border-color:rgba(247,239,226,.28)}
  .v-dl{border-color:rgba(232,96,60,.58);background:rgba(232,96,60,.16);color:#ff8667}
  .v-stage{position:relative;z-index:1;flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:1.2rem;min-width:0}
  .v-foot{
    position:relative;z-index:1;padding:0.8rem 1.2rem;
    font-size:0.72rem;color:${TOKENS.border};display:flex;align-items:center;
    justify-content:space-between;gap:0.8rem;flex-wrap:wrap;
  }
  .v-mark{color:${TOKENS.text};opacity:0.55;letter-spacing:0.04em}
  .v-collect{font-size:0.82rem}
  .v-collect a{
    display:inline-block;padding:0.45rem 0.95rem;background:${TOKENS.accent};
    color:${TOKENS.bg};font-weight:500;
  }
  .v-collect a:hover{text-decoration:none;opacity:0.92}
  .v-collect .v-prompt{display:block;margin:0 0 0.4rem;color:${TOKENS.text};opacity:0.8}
  @media (max-width:680px){
    .v-head{grid-template-columns:minmax(0,1fr);border-radius:18px}
    .v-actions{justify-content:flex-start}
    .v-btn{flex:1 1 auto}
  }
</style>
</head>
<body>
<header class="v-head">
  <span class="v-title">${safeFile}</span>
  <span class="v-actions">
    <button class="v-btn" type="button" data-copy>Copy link</button>
    <button class="v-btn" type="button" data-share>Share</button>
    <a class="v-btn v-dl" href="${safeDownload}" download="${safeFile}">Download</a>
  </span>
</header>
<main class="v-stage">
${bodyHtml}
</main>
<footer class="v-foot">
  <span class="v-mark">Shippie</span>
  ${footerHtml ?? ''}
</footer>
<script>
(function(){
  var copy=document.querySelector('[data-copy]');
  var share=document.querySelector('[data-share]');
  var link=location.href;
  function copied(){
    if(!copy)return;
    var old=copy.textContent;
    copy.textContent='Copied';
    setTimeout(function(){copy.textContent=old;},1400);
  }
  function copyLink(){
    if(!navigator.clipboard)return;
    navigator.clipboard.writeText(link).then(copied).catch(function(){});
  }
  if(copy)copy.addEventListener('click',copyLink);
  if(share)share.addEventListener('click',function(){
    if(navigator.share){navigator.share({title:${safeFileJson},url:link}).catch(function(){});return;}
    copyLink();
  });
})();
</script>
</body>
</html>`;
}

export function renderLiveDropShell(opts: LiveShellOptions): string {
	const safeTitle = escapeHtml(opts.title);
	const safeRaw = escapeHtml(opts.rawUrl);
	const safeFile = escapeHtml(opts.fileName);
	const safeTitleJson = JSON.stringify(opts.title).replace(/</g, '\\u003c');
	const safeReportUrlJson = JSON.stringify(`${opts.apexOrigin.replace(/\/$/, '')}/api/drops/${encodeURIComponent(opts.dropId)}/report`).replace(/</g, '\\u003c');

	return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${safeTitle}</title>
<meta name="robots" content="noindex">
<style>
  *,*::before,*::after{box-sizing:border-box}
  html,body{margin:0;padding:0;width:100%;height:100%;overflow:hidden}
  body{
    background:${TOKENS.bg};color:${TOKENS.text};
    font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;
  }
  body::before{content:"";position:fixed;inset:0;pointer-events:none;background:radial-gradient(circle at 50% 0%,rgba(232,96,60,.14),transparent 34rem),linear-gradient(rgba(247,239,226,.024) 1px,transparent 1px),linear-gradient(90deg,rgba(247,239,226,.02) 1px,transparent 1px);background-size:auto,44px 44px,44px 44px;opacity:.68}
  .live-shell{position:relative;width:100%;height:100%;display:grid;grid-template-rows:auto minmax(0,1fr);padding:calc(12px + env(safe-area-inset-top)) 12px calc(12px + env(safe-area-inset-bottom));gap:10px}
  .live-bar{
    position:relative;z-index:2;display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:.8rem;
    width:min(1180px,100%);margin:0 auto;padding:.62rem .68rem;
    border:1px solid ${TOKENS.border};border-radius:999px;background:rgba(18,14,11,.58);
    box-shadow:0 14px 50px rgba(0,0,0,.34);
  }
  .live-title{min-width:0;display:flex;align-items:center;gap:.55rem;font-size:.86rem;color:${TOKENS.text};white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .live-chip{flex:none;display:inline-flex;align-items:center;gap:.32rem;padding:.25rem .55rem;border:1px solid rgba(174,210,142,.32);border-radius:999px;color:#aed28e;font-size:.68rem;letter-spacing:.08em;text-transform:uppercase}
  .live-chip::before{content:"";width:.38rem;height:.38rem;border-radius:50%;background:#aed28e;box-shadow:0 0 16px rgba(174,210,142,.7)}
  .live-actions{display:flex;align-items:center;gap:.35rem}
  button,a{font:inherit}
  .live-btn{
    min-height:36px;display:inline-flex;align-items:center;justify-content:center;padding:0 .78rem;
    border:1px solid ${TOKENS.border};border-radius:999px;background:rgba(247,239,226,.035);
    color:${TOKENS.text};font-size:.78rem;text-decoration:none;white-space:nowrap;cursor:pointer;
  }
  .live-btn:hover{border-color:rgba(247,239,226,.28)}
  .live-dl{border-color:rgba(232,96,60,.5);color:#ff8667;background:rgba(232,96,60,.13)}
  .live-stage{position:relative;z-index:1;min-width:0;min-height:0;width:min(1180px,100%);margin:0 auto;border:1px solid ${TOKENS.border};border-radius:24px;overflow:hidden;background:#fff}
  .live-frame{width:100%;height:100%;border:0;background:#fff;display:block}
  @media (max-width:680px){
    .live-shell{padding:calc(10px + env(safe-area-inset-top)) 8px calc(10px + env(safe-area-inset-bottom));gap:8px}
    .live-bar{grid-template-columns:1fr;border-radius:18px}
    .live-actions{overflow-x:auto;padding-bottom:1px}
    .live-stage{border-radius:18px}
  }
</style>
</head>
<body>
<main class="live-shell">
  <header class="live-bar">
    <span class="live-title"><span class="live-chip">Live</span>${safeTitle}</span>
    <span class="live-actions">
      <button class="live-btn" type="button" data-copy>Copy</button>
      <button class="live-btn" type="button" data-share>Share</button>
      <a class="live-btn live-dl" href="${safeRaw}" download="${safeFile}">Download source</a>
      <button class="live-btn" type="button" data-report>Report</button>
    </span>
  </header>
  <section class="live-stage" aria-label="${safeTitle}">
    <iframe class="live-frame" src="${safeRaw}" sandbox="allow-scripts" referrerpolicy="no-referrer"></iframe>
  </section>
</main>
<script>
(function(){
  var copy=document.querySelector('[data-copy]');
  var share=document.querySelector('[data-share]');
  var report=document.querySelector('[data-report]');
  var link=location.href;
  function flash(el,text){
    if(!el)return;
    var old=el.textContent;
    el.textContent=text;
    setTimeout(function(){el.textContent=old;},1400);
  }
  function copyLink(){
    if(!navigator.clipboard)return;
    navigator.clipboard.writeText(link).then(function(){flash(copy,'Copied');}).catch(function(){});
  }
  if(copy)copy.addEventListener('click',copyLink);
  if(share)share.addEventListener('click',function(){
    if(navigator.share){navigator.share({title:${safeTitleJson},url:link}).catch(function(){});return;}
    copyLink();
  });
  if(report)report.addEventListener('click',function(){
    try{
      var body=new FormData();
      body.append('reason','other');
      body.append('detail','Reported from Live Drop shell: '+location.href);
      navigator.sendBeacon(${safeReportUrlJson},body);
      flash(report,'Reported');
    }catch(_){flash(report,'Report sent');}
  });
})();
</script>
</body>
</html>`;
}

export { TOKENS };
