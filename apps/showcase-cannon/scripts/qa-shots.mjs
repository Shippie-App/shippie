// QA screenshot harness — drives the dev app at :5267 (platform API at :4101)
// and captures every primary surface at mobile + desktop. Used for UI review
// and visual regression eyeballing; not part of CI.
import { chromium, devices } from 'playwright';
import fs from 'node:fs';

const OUT = process.env.SHOT_DIR ?? '/tmp/cannon-shots';
fs.mkdirSync(OUT, { recursive: true });
const BASE = process.env.APP_URL ?? 'http://localhost:5267';

const browser = await chromium.launch();

async function shoot(name, ctxOpts, fn) {
  const ctx = await browser.newContext(ctxOpts);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log(`[pageerror ${name}]`, e.message));
  const errors = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await fn(page);
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: false });
  if (errors.length) console.log(`[console ${name}]`, errors.slice(0, 3).join(' | '));
  await ctx.close();
}

const mobile = { ...devices['iPhone 13'] };
const desktop = { viewport: { width: 1280, height: 820 } };

for (const [tag, ctxOpts] of [['m', mobile], ['d', desktop]]) {
  await shoot(`${tag}-now`, ctxOpts, async (p) => {
    await p.goto(BASE);
    await p.waitForTimeout(800);
  });
  await shoot(`${tag}-matches`, ctxOpts, async (p) => {
    await p.goto(`${BASE}/?tab=matches`);
    await p.waitForTimeout(600);
  });
  await shoot(`${tag}-match-detail`, ctxOpts, async (p) => {
    await p.goto(`${BASE}/?m=pl-che-2026-08-30`);
    await p.waitForTimeout(600);
  });
  await shoot(`${tag}-terrace`, ctxOpts, async (p) => {
    await p.goto(`${BASE}/?tab=terrace`);
    await p.waitForTimeout(800);
  });
  await shoot(`${tag}-squad`, ctxOpts, async (p) => {
    await p.goto(`${BASE}/?tab=squad`);
    await p.waitForTimeout(600);
  });
  await shoot(`${tag}-player`, ctxOpts, async (p) => {
    await p.goto(`${BASE}/?p=saka`);
    await p.waitForTimeout(600);
  });
  await shoot(`${tag}-club`, ctxOpts, async (p) => {
    await p.goto(`${BASE}/?tab=squad`);
    await p.waitForTimeout(400);
    await p.locator('.chip', { hasText: 'Club' }).first().click();
    await p.waitForTimeout(400);
  });
}

await browser.close();
console.log('shots →', OUT);
