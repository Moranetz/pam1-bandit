// Loads index.html in headless Chromium the way GitHub Pages serves it and fails on
// any console error, uncaught exception or failed request. Then it drives the controls.
//   npm ci && npx playwright install chromium && npm run test:page
//   node scripts/page-smoke.mjs --screenshot docs/screenshot.png   (uses the real web fonts)
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const model = createRequire(import.meta.url)('../model.js');
const shotAt = process.argv.indexOf('--screenshot');
const shotPath = shotAt > 0 ? process.argv[shotAt + 1] : null;

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8' };
const server = createServer(async (req, res) => {
  const name = req.url === '/' ? 'index.html' : path.basename(new URL(req.url, 'http://x').pathname);
  if (!['index.html', 'model.js'].includes(name)) { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'content-type': TYPES[path.extname(name)] }).end(await readFile(path.join(root, name)));
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const url = `http://127.0.0.1:${server.address().port}/`;

const browser = await chromium.launch();
const problems = [];
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
  page.on('console', msg => { if (msg.type() === 'error') problems.push(`console: ${msg.text()}`); });
  page.on('pageerror', err => problems.push(`uncaught: ${err.message}`));
  page.on('requestfailed', req => problems.push(`request failed: ${req.url()}`));
  page.on('response', res => { if (res.status() >= 400) problems.push(`${res.status()}: ${res.url()}`); });
  // The fonts are the page's only outside request. Stub them so the check runs offline.
  if (!shotPath) await page.route(/fonts\.(googleapis|gstatic)\.com/, route => route.fulfill({ contentType: 'text/css', body: '' }));

  await page.goto(url, { waitUntil: 'load' });
  const text = id => page.locator(`#${id}`).innerText();

  // boot: a warmed-up fly and a finished sweep
  assert.equal(await text('st-trial'), '150');
  assert.match(await text('v0'), /^\+0\.\d\d$/);
  const cells = await page.locator('#sweep-body tr').evaluateAll(trs =>
    trs.map(tr => [...tr.querySelectorAll('td.num')].map(td => td.textContent.trim())));
  const pct = x => Math.round(x * 100) + '%';
  const expected = model.runSweep(model.BASE.food).map(r => [pct(r.share), pct(r.shareK), pct(r.dead), r.consol.toFixed(2)]);
  assert.deepEqual(cells, expected, 'the table on the page should be the sweep model.js computes in Node');
  assert.equal(await page.locator('#sweep-body tr.top').count(), 1);
  assert.match(await page.locator('#verdict').innerText(), /Most addictive: /i);
  for (const id of ['cv-dan', 'cv-val']) {
    const inked = await page.locator(`#${id}`).evaluate(cv =>
      cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data.some(v => v !== 0));
    assert.ok(inked, `${id} should have something drawn on it`);
  }

  if (shotPath) {
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: path.resolve(root, shotPath) });
  }

  // each lever is one trial
  for (const arm of [0, 1, 2]) {
    await page.click(`#lever-${arm}`);
    assert.equal(await text('st-trial'), String(151 + arm));
    assert.equal(await page.locator('.lever.chosen').getAttribute('data-arm'), String(arm));
  }
  assert.equal(await page.locator('.reel .cell').count(), 3 * 14);

  // sliders reach the live fly: a certain 2.0 payout on a new fly fires PAM at 2.00
  await page.click('#btn-reset');
  assert.equal(await text('st-trial'), '0');
  assert.equal(await text('st-state'), 'naive');
  await page.locator('#c-sp').fill('1');
  await page.locator('#c-sm').fill('2');
  assert.equal(await text('o-sp'), '100%');
  await page.click('#lever-0');
  assert.equal(await text('dan-read'), 'PAM 2.00 · PPL1 0.00');
  assert.match(await text('outcome'), /^Sucrose\. PAM fires 2\.00\.$/);

  // stopping payouts: the same lever now pays nothing and PPL1 fires instead
  await page.click('#btn-ext');
  await page.click('#lever-0');
  assert.match(await text('dan-read'), /^PAM 0\.00 · PPL1 0\.\d\d$/);
  await page.click('#btn-ext');

  // the fly plays on its own
  await page.click('#btn-fast');
  await page.click('#btn-auto');
  await page.waitForFunction(() => +document.getElementById('st-trial').textContent > 200);
  await page.click('#btn-auto');
  assert.equal(await page.locator('#btn-auto').getAttribute('aria-pressed'), 'false');

  // re-running the sweep uses the food slider
  await page.locator('#c-food').fill('0');
  await page.click('#btn-sweep');
  await page.waitForFunction(() => document.getElementById('btn-sweep').textContent === 'Re-run sweep');
  const noFood = await page.locator('#sweep-body tr td.num:nth-child(2)').allInnerTexts();
  const expectedNoFood = model.runSweep(0).map(r => pct(r.share));
  assert.deepEqual(noFood.map(s => s.trim()), expectedNoFood);

  // phone width: nothing wider than the screen except the table, which scrolls in its own box
  await page.setViewportSize({ width: 390, height: 800 });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(overflow <= 0, `page scrolls sideways by ${overflow}px at 390px wide`);

  assert.deepEqual(problems, []);
  console.log(`page smoke passed: ${url} loaded with no console errors, sweep table matches model.js`);
} finally {
  await browser.close();
  server.close();
}
