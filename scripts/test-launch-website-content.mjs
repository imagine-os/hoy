// SW-01 — "Home, philosophy, methods, today's classes, teachers, plans and contact load without errors and match
// Content", on the PRODUCTION build (built here unless QA_PROD_DIST is set; external requests blocked, no Company OS
// behind it). Loads each public page in Spanish and English: no page error, no console error other than a failed network
// request, no missing string key (⟨…⟩). In Spanish,
// the approved copy from reference/uploads/WEBSITE_MODIF.md (Lorena Medina, 2026-10-01) that does not depend on live
// data: hero, philosophy, the seven classes with their keywords, the contact data (tenant.ts). The teachers, the prices
// and the timetable come live from Company OS in production, so this script does not check them. Then: no sign-in
// prompt replaces the timetable (lane F reads it live; test-website-signed-out-live.mjs), and no public page states a
// private-class price (J4) or promises an online payment gateway.
// The review build (the browser-local mock) is not tested here (owner 2026-12-01: CI tests the production build only).
// Run: npm run build:production && QA_PROD_DIST=dist node scripts/test-launch-website-content.mjs
import { execFileSync } from 'node:child_process';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { serveDist, launchBrowser, newContext, reporter } from './lib/launch-qa.mjs';

const { check, done } = reporter('SW-01');
const fold = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ');

const CLASSES = [
  ['Ligereza', ['liberación', 'apertura', 'fluidez', 'movimiento consciente']],
  ['Híbrido', ['fusión', 'completitud', 'balance']],
  ['Fuego', ['encendimiento', 'despertar', 'energía vital']],
  ['Sólido', ['enraizamiento', 'solidez', 'construcción']],
  ['Centro', ['presencia', 'anclaje', 'silencio']],
  ['Alineación', ['movimiento inteligente', 'funcionalidad']],
  ['Pulso', ['sensibilidad', 'micro-movimientos', 'inteligencia muscular']],
];
const PAGES = {
  home: { path: '/site', must: ['Muévete. Respira. Vive el presente.', 'No venimos a entrenar cuerpos.', 'Venimos a despertar presencia.', 'Siete metodologías que combinan Pilates, Yoga, Barre, movilidad, fuerza, cardio y respiración', '¿Cómo te quieres mover hoy?', ...CLASSES.flatMap(([n, k]) => [n, ...k])] },
  philosophy: { path: '/site/about', must: ['Nuestra filosofía', 'Creamos experiencias que transformen el bienestar en una forma de vivir', 'Nuestro propósito', 'Hacer del movimiento y la respiración un camino para volver a nosotros mismos', '¿cómo vuelvo a mí?', 'tu presencia es tu poder'] },
  methods: { path: '/site/classes', must: ['Nuestras clases', 'es un espacio donde el movimiento es la puerta para volver a tu presencia', 'Tenemos siete clases, y cada una es un camino distinto', 'Nuestras clases son retadoras y se hacen con la alineación correcta', 'Elige tu camino. Tu presencia es tu poder.', ...CLASSES.map(([n]) => n)] },
  // Live data in production (Company OS): the timetable, the teachers and their classes, the prices.
  today: { path: '/site/schedule', must: [] },
  teachers: { path: '/site/teachers', must: [] },
  plans: { path: '/site/plans', must: [] },
  contact: { path: '/site/contact', must: ['+57 312 776 5000', 'info@hoyhumanclub.com', 'Cl. 7B Sur # 29C-100', '@hoyhumanclub'] },
};

const browser = await launchBrowser();
try {
  let prodDir = process.env.QA_PROD_DIST;
  if (!prodDir) {
    prodDir = await mkdtemp(join(tmpdir(), 'hoy-prod-dist-'));
    execFileSync('npx', ['vite', 'build', '--outDir', prodDir, '--emptyOutDir', '--logLevel', 'error'], { env: { ...process.env, VITE_HOY_BUILD: 'production' }, stdio: 'inherit' });
  }
  const prod = await serveDist(5326, prodDir);
  try {
    const PROMPT = { es: 'Inicia sesión para ver los horarios y reservar', en: 'Sign in to see the timetable and book' };
    for (const lang of ['es', 'en']) {
      const ctx = await newContext(browser, { lang });
      // The home is the root path now (D11) and the root shows Coming Soon until go-live: production reads that setting from the tenant's config, so give it.
      await ctx.route('**/app-config.json', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ apiBase: '/api/cos', tenant: 'hoy', launch: { siteLive: true } }) }));
      const page = await ctx.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      // Console errors count too, except network ones (no Company OS behind this build: its reads fail by design).
      const consoleErrors = [];
      page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|ERR_FAILED|net::/.test(m.text())) consoleErrors.push(m.text()); });
      // textContent, not innerText: FAQ answers sit in collapsed sections.
      const read = async (path, all = false) => {
        await page.goto(`${prod.base}/#${path}`); await page.locator('.site-main').waitFor();
        await page.waitForFunction(() => !document.querySelector('[aria-busy="true"]'), null, { timeout: 10000 }).catch(() => {});
        await page.waitForTimeout(800);
        return all ? (await page.locator('.site-main').textContent()) ?? '' : page.locator('.site-main').innerText();
      };
      // Every public page loads without a page error and shows no missing string key; in Spanish, the approved copy
      // that does not depend on live data (prices, teachers and the timetable come from Company OS in production).
      for (const [name, { path, must }] of Object.entries(PAGES)) {
        const before = errors.length, beforeConsole = consoleErrors.length;
        await read(path);
        const text = await page.locator('body').innerText();
        check(`production ${lang} ${name} (${path}) loads without a page error or a console error (network errors aside)`, errors.length === before && consoleErrors.length === beforeConsole, [...errors.slice(before), ...consoleErrors.slice(beforeConsole)].join(' | '));
        check(`production ${lang} ${name}: no missing string keys`, !/⟨[^⟩]+⟩/.test(text), (text.match(/⟨[^⟩]+⟩/g) ?? []).slice(0, 5).join(', '));
        if (lang !== 'es' || must.length === 0) continue;
        const missing = must.filter((m) => !fold(text).includes(fold(m)));
        check(`production es ${name}: matches the approved content (${must.length} items)`, missing.length === 0, `missing: ${missing.join(' / ')}`);
      }
      for (const path of ['/site/schedule', '/site']) {
        const text = await read(path);
        check(`production ${lang} ${path}: signed out, no sign-in prompt replaces the timetable`, !text.includes(PROMPT[lang]), text.slice(0, 200));
      }
      if (lang === 'es') {
        const plans = await read('/site/plans', true);
        check('production /site/plans: no private-class price (J4)', !/250\.000|60\.000/.test(plans));
        // The FAQ opens only the first answer; its search opens every match.
        await read('/site/faq');
        const ask = async (q) => { await page.locator('.faq-search input').fill(q); await page.waitForTimeout(400); return (await page.locator('.faq-groups').textContent()) ?? ''; };
        const priv = await ask('privada');
        check('production /site/faq: the private class has no price and points to the studio (J4)', /privada/i.test(priv) && !/250\.000|60\.000/.test(priv), priv.slice(0, 300));
        const pay = await ask('medios de pago');
        check('production /site/faq: payment is by transfer with the receipt in the app, or at reception', pay.includes('transferencia (con comprobante en la app) o en recepción'), pay.slice(0, 300));
        check('production /site/faq: no online gateway promised', !/Wompi|\bPSE\b|pasarela|en línea/i.test(pay));
        for (const kind of ['privacy', 'terms']) {
          await page.goto(`${prod.base}/#/site/legal/${kind}`); await page.locator('.site-main').waitFor(); await page.waitForTimeout(800);
          const legal = (await page.locator('.site-main').textContent()) ?? '';
          check(`production /site/legal/${kind}: no payment gateway described`, legal.length > 500 && !/Wompi|\bPSE\b|pasarela/i.test(legal), `${legal.length} chars`);
        }
        await read('/site/faq');
        const options = await ask('opciones');
        check('production /site/faq: the options table lists no private class', !/Clase privada|250\.000/.test(options));
      }
      check(`production ${lang}: no page threw`, errors.length === 0, errors.join(' | '));
      await ctx.close();
    }
  } finally { await prod.close(); }
} finally { await browser.close(); }
done();
