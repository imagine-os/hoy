// H-8 website rows on the PRODUCTION build (browser, external requests blocked; built here unless QA_PROD_DIST is set):
//  the review tools are hidden (no version picker, ?version=archive ignored, no testing-hub or version-history link, no
//  concept-imagery note), the root shows Coming Soon by default (SW-08) and a visitor's localStorage cannot flip go-live,
//  the manual and the docs do not exist for a visitor, a planted publicDocuments list opens nothing, and the public site
//  links to no internal document (SW-06, H-2), and no sign-in prompt replaces the timetable (lane F: signed out, the site
//  reads the live timetable; test-website-signed-out-live.mjs proves it behind the real Hoy server).
// The rows on the review build (SW-02 to SW-08 with the browser-local mock) are not tested here (owner 2026-12-01: CI
// tests the production build only).
// Run: npm run build:production && QA_PROD_DIST=dist node scripts/test-launch-website-ui.mjs
import { execFileSync } from 'node:child_process';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { serveDist, launchBrowser, newContext, reporter } from './lib/launch-qa.mjs';
import { routeOf } from './lib/site-route.mjs';

const { check, done } = reporter('website launch rows');
const browser = await launchBrowser();
const errors = [];
const route = (page) => routeOf(page.url(), { decode: false });

try {
  // ── production build: no review tools. Builds `VITE_HOY_BUILD=production` into a temp dir unless QA_PROD_DIST names one.
  {
    let prodDir = process.env.QA_PROD_DIST;
    if (!prodDir) {
      prodDir = await mkdtemp(join(tmpdir(), 'hoy-prod-dist-'));
      execFileSync('npx', ['vite', 'build', '--outDir', prodDir, '--emptyOutDir', '--logLevel', 'error'], { env: { ...process.env, VITE_HOY_BUILD: 'production' }, stdio: 'inherit' });
    }
    const prod = await serveDist(5325, prodDir);
    const pctx = await newContext(browser, {});
    const p = await pctx.newPage();
    p.on('pageerror', (e) => errors.push(`prod: ${e.message}`));
    await p.goto(`${prod.base}/#/site/about?version=archive`); await p.locator('.site-main').waitFor(); await p.waitForTimeout(800);
    check('production: no version picker on the public site', (await p.locator('.site-actions select, .site-nav-tools select').count()) === 0);
    check('production: ?version=archive is ignored (Latest only)', (await p.locator('.site').getAttribute('data-site-version')) === 'latest');
    check('production: no testing-hub or version-history link in the footer', (await p.locator('.site-foot a[href*="#/hub"], .site-foot a[href*="github.com"]').count()) === 0);
    check('production: no concept-imagery demo note', (await p.locator('.site-concept-note').count()) === 0);
    await p.goto(`${prod.base}/`); await p.locator('.coming-soon').waitFor();
    check('production: the root shows Coming Soon by default (SW-08)', true);
    // Lane F: signed out, the timetable is read live (here there is no server, so it stays empty); no sign-in prompt.
    await p.goto(`${prod.base}/#/site/schedule`); await p.locator('.site-main').waitFor(); await p.waitForTimeout(800);
    const promptText = 'Inicia sesión para ver los horarios y reservar';
    check('production: the signed-out schedule has no sign-in prompt in place of the timetable', (await p.getByText(promptText).count()) === 0);
    // The home is the root path now (D11): the root shows Coming Soon until the launch setting is on, so read it live.
    const hctx = await newContext(browser, { launch: { siteLive: true } });
    // Production reads the go-live setting from the tenant's config (app-config.json), not from the visitor's storage.
    await hctx.route('**/app-config.json', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ apiBase: '/api/cos', tenant: 'hoy', launch: { siteLive: true } }) }));
    const hp = await hctx.newPage();
    await hp.goto(`${prod.base}/#/site`); await hp.locator('.site-main').waitFor(); await hp.waitForTimeout(800);
    const agenda = await hp.locator('.sanctuary-agenda').innerText();
    check('production: the signed-out home agenda has no sign-in prompt', !agenda.includes(promptText), agenda);
    // SW-06 (owner 2026-12-01: checked on the review build only until now). Hash routes and the site's real paths both.
    const internal = await hp.locator('a[href*="#/manual"], a[href*="#/docs"], a[href^="/manual"], a[href^="/docs"]').count();
    check('production: SW-06 the public website links to no internal document', internal === 0, `${internal} links`);
    await hctx.close(); await pctx.close();
    const tctx = await newContext(browser, { launch: { siteLive: true, publicDocuments: ['/manual'] } });
    const tp = await tctx.newPage();
    await tp.goto(`${prod.base}/`); await tp.locator('.coming-soon').waitFor();
    check('production: a visitor\'s own localStorage cannot flip go-live', (new URL(tp.url()).pathname === '/' && !new URL(tp.url()).hash) /* the address stays at the root (routeOf reads / as the site home since D11) */ && (await tp.locator('.site-main').count()) === 0);
    // H-2: the production build has no manual or docs at all (not in the bundle, no route), so nothing can open them.
    await tp.goto(`${prod.base}/#/manual`); await tp.waitForTimeout(1500);
    check('production: the manual does not exist, whatever a visitor\'s localStorage says', !route(tp).startsWith('/manual'), route(tp));
    await tctx.close();
    // SW-06: a signed-out visitor opening a manual chapter or the docs meets what /manual meets (no such page), and a
    // planted publicDocuments list (retired, owner 2026-11-01) opens nothing.
    for (const [path, planted] of [['/manual/decisions', null], ['/docs/changelog', null], ['/docs', ['/manual/decisions', '/manual', '/docs']]]) {
      const dctx = await newContext(browser, planted ? { launch: { publicDocuments: planted } } : {});
      const dp = await dctx.newPage();
      dp.on('pageerror', (e) => errors.push(`prod ${path}: ${e.message}`));
      await dp.goto(`${prod.base}/#${path}`); await dp.waitForTimeout(1500);
      const top = `/${path.split('/')[1]}`;
      check(`production: SW-06 ${planted ? 'a planted publicDocuments list does not open' : 'a visitor cannot open'} ${path}`, !route(dp).startsWith(top), route(dp));
      // …and no manual or docs viewer is on the page (ManualPage, DecisionsPage, SourcesPage: .manual-main; DocsBrowser:
      // .docs-main, .docs-side).
      const viewer = await dp.locator('.manual-main, .docs-main, .docs-side').count();
      check(`production: SW-06 no manual or docs viewer renders for ${path}`, viewer === 0, `${viewer} element(s)`);
      await dctx.close();
    }
    await prod.close();
  }
} finally {
  check('no page threw while testing the website rows', errors.length === 0, errors.join(' | '));
  await browser.close();
}
done();
