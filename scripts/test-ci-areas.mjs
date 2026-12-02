// CI by area (Company OS tools/ci, playbook E14): scripts/ci/areas.json decides which of Auth checks' suites a change
// runs. This checks that no check was lost when the one long job became "fast steps + the affected areas":
// - every script the old auth-checks.yml ran (fake-clerk job, hardcoded below from main before the split) is either in
//   an area or run unconditionally by the new workflow's fast steps;
// - every area script is a file that exists (runner ["node"]: an area script is a file path, run as `node <file>`);
// - every glob matches at least one tracked file, and the shape is valid (validateConfig, the shared script's own);
// - a few paths land where they should (shared → all, agent files → none, CSS → fast, an area's file → that area);
// - no file in an area is imported from outside it (area-imports, the shared import guard);
// - v2: src/ is classified by its importers (graph in areas.json): graphProblems finds no import the walk cannot see,
//   and pinned files land where they should (a module page → its areas, the app shell → all).
// - v3 (owner 2026-12-01, Auth checks within 8 minutes): the area scripts run in a matrix of parallel jobs
//   (areas.json shards, run-areas.mjs --shard), each planning its share before installing; every job that runs on a
//   pull request has timeout-minutes 8 or less; the budget fits; no job builds the review build (pages.yml does, on
//   push to main); the lints run; other workflows' files plan fast.
// Run: node scripts/test-ci-areas.mjs
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { buildGraph, classify, configProblems, graphProblems, matchGlob, validateConfig } from './ci/affected-areas.mjs';
import { importProblems } from './ci/area-imports.mjs';
import { matrixProblems } from './ci/run-areas.mjs';

let failed = 0;
const check = (label, ok, detail = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}${detail && !ok ? ` — ${detail}` : ''}`); if (!ok) failed++; };

// The fake-clerk job of auth-checks.yml on main before CI by area (b449e7dc). test-auth-real-clerk.mjs is not here: it
// runs only in the by-hand real-clerk and real-signup jobs, which stay as they were.
const OLD = [
  'test-auth-production-ui', 'test-auth-identity', 'test-jas-1nov-customer', 'test-jas-1nov-customer-ui', 'test-view-as',
  'test-hub-production', 'test-view-as-ui', 'test-pay-page-frame', 'test-launch-routes', 'test-launch-config',
  'test-pack-reads', 'test-golive-h3', 'test-payment-paid-at', 'test-companyos-studio-data', 'test-route-connectivity',
  'test-teacher-codes', 'test-h1-connected-flows', 'test-companyos-provider', 'test-jas-1nov-admin',
  'test-staff-walkin-window', 'test-void-payment', 'test-admin-activity', 'test-golive-images', 'test-class-images',
  'test-hoy-server', 'test-real-signup', 'test-move-private-settings', 'test-test-gate', 'test-seo', 'test-hoy-12nov-book',
  'test-hoy-12nov-fix', 'test-hoy-12nov-r1', 'test-hoy-12nov-r2', 'test-any-start-time', 'test-release-wiring',
  'test-website-signed-out-live', 'test-test-gate-ui', 'test-admin-activity-ui', 'test-r1-ui', 'test-void-payment-ui',
  'test-golive-images-ui', 'test-jas-1nov-admin-ui', 'test-golive-h3-ui', 'test-seo-ui', 'test-launch-website-ui',
  'test-launch-website-content', 'test-auth-builds', 'test-launch-roles-ui',
].map((s) => `scripts/${s}.mjs`);
check('the old list has the 48 scripts of the old fake-clerk job', OLD.length === 48 && new Set(OLD).size === 48, String(OLD.length));

const CONFIG = 'scripts/ci/areas.json';
const config = existsSync(CONFIG) ? JSON.parse(readFileSync(CONFIG, 'utf8')) : null;
check('scripts/ci/areas.json exists and has a valid shape', config && configProblems(config).length === 0, config ? configProblems(config).join('; ') : 'missing');
if (!config) { console.log('\nci areas: stopped'); process.exit(1); }

// The workflow's jobs by name (each job's text, from its `  name:` line to the next job).
const wf = readFileSync('.github/workflows/auth-checks.yml', 'utf8');
const jobsOf = (text) => Object.fromEntries(text.slice(text.indexOf('\njobs:\n') + 7).split(/\n(?=  [A-Za-z0-9_-]+:\n)/).map((j) => [/^\s*([A-Za-z0-9_-]+):/.exec(j)?.[1], j]));
const jobs = jobsOf(wf);
const job = jobs['fake-clerk'] ?? '';
const areasJob = jobs.areas ?? '';
// The scripts the workflow runs unconditionally: the fast job's steps (fake-clerk). The area scripts run in the areas
// jobs (a matrix, one job per shards.jobs item: owner 2026-12-01, Auth checks within 8 minutes).
const fastScripts = [...job.matchAll(/^\s+run: node (scripts\/test-[a-z0-9.-]+\.mjs)\s*$/gm)].map((m) => m[1]);
check('the fast job (fake-clerk) has the fast steps', fastScripts.length > 0, String(fastScripts.length));
check('the fast job does not run the area scripts (run-areas.mjs runs in the areas jobs only)', job !== '' && !job.includes('run-areas.mjs'));
check('the by-hand real-clerk and real-signup jobs still run test-auth-real-clerk', /\n  real-clerk:[\s\S]*node scripts\/test-auth-real-clerk\.mjs\n[\s\S]*\n  real-signup:[\s\S]*node scripts\/test-auth-real-clerk\.mjs --real-api/.test(wf));

// ── Auth checks within 8 minutes (owner 2026-12-01) ─────────────────────────────────────────────────────────────────
// The area scripts are split into parallel jobs (areas.json shards, run-areas.mjs --shard); each job repeats the setup.
const shards = config.shards;
const shardJobs = Array.isArray(shards?.jobs) ? shards.jobs : [];
check('areas.json splits the area scripts into parallel jobs (shards)', shardJobs.length > 0, JSON.stringify(shards ?? null));
const matrix = /\n\s+shard: \[([0-9, ]*)\]/.exec(areasJob)?.[1]?.split(',').map((x) => Number(x.trim()));
check('the workflow has an areas job whose matrix is exactly 1..shards.jobs.length', areasJob !== '' && shardJobs.length > 0 && JSON.stringify(matrix) === JSON.stringify(shardJobs.map((_, i) => i + 1)), `${JSON.stringify(matrix)} for ${shardJobs.length} job(s)`);
// The shared script's own check (run-areas.mjs v3): a matrix shorter than shards.jobs, with a gap or a duplicate would
// drop a job's scripts with a green result.
const mp = matrixProblems(config, matrix ?? null);
check('matrixProblems: the areas job\'s matrix.shard list runs every shards job exactly once', areasJob !== '' && mp.length === 0, mp.join('; '));
check('the areas matrix does not stop the other jobs when one fails (fail-fast: false)', /\n\s+fail-fast: false\n/.test(areasJob));
// setup-node's cache step fails a job whose npm cache folder does not exist; an areas job with an empty share installs nothing.
check('the areas jobs do not use the setup-node npm cache, and say so (this setup-node turns it on by itself when package.json names npm as its package manager)', areasJob !== '' && !/\n\s+cache: /.test(areasJob) && /\n\s+package-manager-cache: false\n/.test(areasJob) && !/package-manager-cache: true/.test(areasJob));
check('the areas matrix has no include: or exclude: (they change the job list behind shard)', areasJob !== '' && !/\n\s+(include|exclude):/.test(areasJob));
check('the areas jobs are named areas (<job number>), as the Company OS README and checklist call them', /\n    name: areas \(\$\{\{ matrix\.shard \}\}\)\n/.test(areasJob), /\n    name: ([^\n]*)/.exec(areasJob)?.[1]);
const areaSteps = areasJob.split('\n      - ');
const areaStep = (re) => areaSteps.findIndex((s) => re.test(s));
const planCall = areaStep(/node scripts\/ci\/run-areas\.mjs [^\n]*--plan/);
const firstInstall = areaStep(/npm ci/);
const runCall = areaSteps.findIndex((s) => /run: node scripts\/ci\/run-areas\.mjs [^\n]*--shard "\$SHARD"\s*$/m.test(s) && !/--plan/.test(s));
check('the areas job runs run-areas.mjs with --shard, the job number through env', runCall >= 0 && /SHARD: \$\{\{ matrix\.shard \}\}/.test(areaSteps[runCall] ?? ''), areaSteps[runCall]);
check('the areas job asks run-areas.mjs --plan for its share before any install', planCall >= 0 && firstInstall > planCall && /SHARD: \$\{\{ matrix\.shard \}\}/.test(areaSteps[planCall] ?? ''), `${planCall} ${firstInstall}`);
const planId = /\n\s*id: ([A-Za-z0-9_-]+)\n/.exec(`\n${areaSteps[planCall] ?? ''}\n`)?.[1] ?? /^id: ([A-Za-z0-9_-]+)$/m.exec(areaSteps[planCall] ?? '')?.[1];
check('the areas job skips install, build and run when its share is empty (count != \'0\' of the step that ran --plan)', !!planId && firstInstall >= 0 && areaSteps.slice(firstInstall).filter((s) => /run: /.test(s)).every((s) => s.includes(`if: steps.${planId}.outputs.count != '0'`)), String(planId));
// Drafts run nothing (CI checklist A): pull_request fires on these four types only, and every job that can run on a
// pull request skips a draft. The areas jobs also skip a push to main (mode fast: no area checks). The by-hand jobs
// never run on a pull request and keep their exact if (the timeout exemption below reads it).
const DRAFT = "github.event_name != 'pull_request' || !github.event.pull_request.draft";
const ifOf = (text) => /\n    if: ([^\n]*)\n/.exec(text)?.[1]?.trim();
check('the areas job does not run on a push to main, nor on a draft pull request', ifOf(areasJob) === `github.event_name != 'push' && (${DRAFT})`, ifOf(areasJob));
check('the fast job does not run on a draft pull request', ifOf(job) === DRAFT, ifOf(job));
const onBlock = wf.slice(wf.indexOf('\non:\n'), wf.indexOf('\npermissions:'));
const prBlock = onBlock.slice(onBlock.indexOf('\n  pull_request:\n'), onBlock.indexOf('\n  workflow_dispatch:'));
check('pull_request runs on opened, synchronize, reopened and ready_for_review only (a draft marked ready runs)', /\n    types: \[opened, synchronize, reopened, ready_for_review\]\n/.test(prBlock + '\n'), prBlock.slice(0, 120));
// Concurrency (CI checklist A): only pull request runs share a group and cancel each other; a push to main, a by-hand
// run, gets its own group and is never cancelled.
const conc = /\nconcurrency:\n((?:  .*\n)+)/.exec(wf)?.[1] ?? '';
check('concurrency: pull request runs share one group per pull request and cancel each other; other runs never do',
  conc === "  group: ${{ github.event_name == 'pull_request' && format('ci-pr-{0}', github.event.pull_request.number) || format('ci-run-{0}-{1}', github.run_id, github.workflow) }}\n  cancel-in-progress: ${{ github.event_name == 'pull_request' }}\n", conc);
// The two Plan steps stay the same: the areas jobs must plan exactly what the fast job plans.
const planStepOf = (text) => text.split('\n      - ').find((st) => /affected-areas\.mjs --base/.test(st)) ?? '';
const blockOf = (st, key) => new RegExp(`\\n\\s+${key}:[ |]*\\n((?:\\s{10,}\\S.*\\n?)+)`).exec(`\n${st}`)?.[1]?.trimEnd() ?? null;
const [fp, ap] = [planStepOf(job), planStepOf(areasJob)];
check('the fast job\'s and the areas job\'s Plan steps have the same run: and env:', fp !== '' && ap !== '' && blockOf(fp, 'run') !== null && blockOf(fp, 'run') === blockOf(ap, 'run') && blockOf(fp, 'env') !== null && blockOf(fp, 'env') === blockOf(ap, 'env'), JSON.stringify([blockOf(fp, 'run'), blockOf(ap, 'run')]));
// Auth checks never builds the review build (owner 2026-12-01): pages.yml builds and deploys it on push to main. The
// exact command only: `npm run build:production` is the production build every job needs.
const reviewBuilds = Object.entries(jobs).filter(([, t]) => /npm\s+run(?:-script)?\s+build(?![:\w-])/.test(t)).map(([n]) => n);
check('no job in auth-checks.yml runs npm run build (the review build)', reviewBuilds.length === 0, reviewBuilds.join(', '));
// …nor vite build directly (npx vite build, vite build) without VITE_HOY_BUILD=production on the same command.
const viteReview = wf.split('\n').filter((l) => !/^\s*#/.test(l) && /\bvite\s+build\b/.test(l) && !/VITE_HOY_BUILD=production/.test(l));
check('no job in auth-checks.yml runs vite build for the review build', viteReview.length === 0, viteReview.join(' | '));
// Every job that can run on a pull request (not by hand only) ends within 8 minutes; every job has a limit.
for (const [name, text] of Object.entries(jobs)) {
  const minutes = Number(/\n    timeout-minutes: (\d+)\n/.exec(text)?.[1] ?? NaN);
  // By hand only: the job's if is exactly the dispatch test, or that and real_signup (no ||, no other prefix match).
  const cond = /\n    if: ([^\n]*)\n/.exec(text)?.[1]?.trim();
  const byHand = ["github.event_name == 'workflow_dispatch'", "github.event_name == 'workflow_dispatch' && inputs.real_signup"].includes(cond);
  check(`job ${name}: has timeout-minutes${byHand ? ' (by hand only)' : ' of 8 or less (runs on pull requests)'}`, Number.isInteger(minutes) && (byHand || minutes <= 8), String(minutes));
}
const areasTimeout = Number(/\n    timeout-minutes: (\d+)\n/.exec(areasJob)?.[1] ?? NaN);
check('shards.budgetSeconds plus 120 s of setup fits in the areas job\'s timeout-minutes', Number.isInteger(shards?.budgetSeconds) && Number.isInteger(areasTimeout) && shards.budgetSeconds + 120 <= areasTimeout * 60, `${shards?.budgetSeconds} + 120 vs ${areasTimeout} min`);
const areaScriptNames = [...new Set(Object.values(config.areas).flatMap((a) => a.scripts.map((x) => (typeof x === 'string' ? x : x.name))))];
const inShards = shardJobs.flatMap((j) => Object.keys(j ?? {}));
const onceEach = areaScriptNames.filter((s) => inShards.filter((x) => x === s).length !== 1);
check('every area script is in exactly one shard, and every shard script is an area script', shardJobs.length > 0 && onceEach.length === 0 && inShards.every((s) => areaScriptNames.includes(s)), onceEach.join(', '));
// The lints that ran inside the review build still gate pull requests: the spacing baseline and the manual's rules.
// As inside the build: the spacing lint exits 1 above its baseline; the manual lint reports only (--report exits 0).
for (const cmd of ['node scripts/spacing-lint.mjs --report', 'node scripts/manual-lint.mjs --report']) {
  const step = job.split('\n      - ').find((s) => new RegExp(`run: ${cmd.replace(/[.]/g, '\\.')}$`, 'm').test(s)) ?? '';
  check(`the fast job runs ${cmd} (unless the plan says none)`, /if: steps\.plan\.outputs\.mode != 'none'/.test(step), step);
}
const buildsStep = job.split('\n      - ').find((s) => /run: node scripts\/test-auth-builds\.mjs$/m.test(s)) ?? '';
check('the fast job runs test-auth-builds.mjs on the production build only (QA_PROD_ONLY, QA_PROD_DIST)', /QA_PROD_ONLY: '1'/.test(buildsStep) && /QA_PROD_DIST: \$\{\{ runner\.temp \}\}\/prod$/m.test(buildsStep), buildsStep);

const repoFiles = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' }).split('\0').filter(Boolean);
const read = (f) => readFileSync(f, 'utf8');
const graph = buildGraph({ config, files: repoFiles.filter((f) => existsSync(f)), read });
const scriptFiles = repoFiles.filter((f) => /^scripts\/test-[a-z0-9.-]+\.mjs$/.test(f));
const problems = validateConfig(config, { workflowScripts: OLD.filter((s) => !fastScripts.includes(s)), packageScripts: scriptFiles, repoFiles });
check('validateConfig: no check lost, every area script exists, every glob matches a file', problems.length === 0, problems.join('; '));
check('runner is node (an area script is the test file itself, exactly as the old workflow ran it)', JSON.stringify(config.runner) === '["node"]', JSON.stringify(config.runner));

// Every old test file is the path of at least one area that runs it: changing a test reruns it, never only fast.
const owners = (file) => Object.entries(config.areas).filter(([, a]) => classify([file], { ...config, areas: { x: a } }).mode === 'areas').map(([n]) => n);
for (const s of OLD.filter((x) => !fastScripts.includes(x))) {
  const running = Object.entries(config.areas).filter(([, a]) => a.scripts.includes(s)).map(([n]) => n);
  const r = classify([s], config);
  check(`${s}: a change to it runs it`, r.mode === 'all' || (r.mode === 'areas' && r.areas.some((n) => running.includes(n))), `${r.mode} ${r.areas.join(',')} (runs in ${running.join(',')}; path in ${owners(s).join(',')})`);
}

// Where some paths land. v2: TypeScript under src/ is decided by its importers (the reverse import closure, graph in
// areas.json). Each module index's lazy page imports are seams, so a file only module pages import reaches only those
// modules (entries: modules by the surfaces their routes declare). A module index and what it imports statically
// (strings, specs, route lists) reach the registry, a root: App merges every module's strings into one dictionary
// that any page reads by key, so a strings change runs everything. Anything the shell (src/app/**, src/main.tsx) or
// sign-in (src/auth/**) imports reaches a root too.
const mode = (files) => { const r = classify(files, config, { graph }); return r.mode === 'areas' ? `areas:${r.areas.join(',')}` : r.mode; };
const expect = (label, files, want) => { const got = mode(files); check(`${label} → ${want}`, got === want, got); };
expect('agent and playbook files only', ['AGENTS.md', 'CLAUDE.md', 'docs/playbook-inbox.md', '.claude/settings.json'], 'none');
expect('a harness only another QA workflow runs', ['scripts/h5-launch-harness.tsx'], 'none');
expect('a component stylesheet no layout check reads', ['src/components/atom/Avatar/Avatar.css'], 'fast');
expect('a module stylesheet no check reads (docs viewer)', ['src/modules/docs/docs.css'], 'fast');
// Layout checks read these: phone-width overflow on the activity log (admin/table CSS), the calendar cells inside
// .calendar-window (customer), overflow on sign-in. Fast beats areas, so they are shared.
expect('the admin stylesheet (activity log has no horizontal scroll at phone width)', ['src/modules/admin/admin.css'], 'all');
expect('the table stylesheets (activity log at phone width)', ['src/modules/admin/tables.css', 'src/components/organism/DataTable/DataTable.css'], 'all');
expect('the customer stylesheet (calendar cells)', ['src/modules/customer/customer.css'], 'all');
expect('the identity stylesheet (sign-in overflow)', ['src/modules/identity/identity.css'], 'all');
expect('the design tokens stylesheet', ['src/design/tokens.css'], 'all');
expect('a pending changelog note and the kanban', ['docs/changelog/_pending/x.md', 'docs/kanban.md'], 'fast');
expect('the calendar stylesheet (cells inside .calendar-window are measured)', ['src/components/organism/SessionCalendar/SessionCalendar.css'], 'all');
expect('a node-level check', ['scripts/test-hoy-12nov-book.mjs'], 'fast');
expect('the comms templates (read by node-level checks only)', ['deploy/comms/hoy-templates.json'], 'fast');
expect('the global stylesheet', ['src/styles/global.css'], 'all');
expect('the Hub stylesheet (view-as checks pointer events)', ['src/modules/hub/hub.css'], 'all');
expect('sign-in code', ['src/auth/clerkFlows.ts'], 'all');
expect('package.json', ['package.json'], 'all');
expect('the lockfile', ['package-lock.json'], 'all');
expect('the Hoy server', ['server/app.mjs'], 'all');
expect('a shared component sign-in uses (reaches src/auth)', ['src/components/atom/Button/Button.tsx'], 'all');
expect('a module strings file (one global dictionary: every page reads any key)', ['src/modules/staff/desk/strings.ts'], 'all');
expect('a module page (admin, customer, website and auth checks all visit admin routes)', ['src/modules/admin/ExpensesPage.tsx'], 'areas:admin,auth,customer,website');
expect('the website strings', ['src/modules/website/strings.ts'], 'all');
expect('a voucher redeem page (every area visits a voucher route)', ['src/modules/vouchers/production/pages.tsx'], 'areas:admin,auth,customer,website');
expect('the teacher pages (admin and auth visit /teach)', ['src/modules/teacher/pages.ts'], 'areas:admin,auth');
expect('the app shell', ['src/app/App.tsx'], 'all');
expect('the module registry', ['src/app/registry.ts'], 'all');
expect('the data provider the shell mounts', ['src/data/DataContext.tsx'], 'all');
expect('an ambient type file', ['src/vite-env.d.ts'], 'fast');
expect('a build generator that reads src', ['scripts/gen-tokens.mjs'], 'all');
expect('a harness no area script uses', ['scripts/booking-launch-harness.tsx'], 'fast');
expect('the CI config', ['scripts/ci/areas.json'], 'all');
expect('a workflow', ['.github/workflows/release.yml'], 'all');
// Other workflows cannot change what Auth checks or Cut release run: their files are ignored. The five that build,
// check or deploy are shared, and shared is decided first.
for (const f of ['auth-checks', 'release', 'deploy-test', 'deploy-prod', 'pages']) expect(`the ${f} workflow`, [`.github/workflows/${f}.yml`], 'all');
// fast, not none: test-release-wiring.mjs (a fast step) scans every workflow's token handling.
expect('another workflow (a QA workflow)', ['.github/workflows/timetable-qa.yml'], 'fast');
expect('a new workflow of another kind', ['.github/workflows/meta-dev-pixel-diagnostic.yml'], 'fast');
// Auth checks itself does not run for it (paths-ignore), so the plan agrees: none.
expect('the playbook check workflow (in auth-checks.yml paths-ignore)', ['.github/workflows/playbook-check.yml'], 'none');
// Node checks only other QA workflows run (client-teacher-schedule-qa, email-duplicate-alert-qa); neither Auth checks
// nor Cut release runs them, directly or through another script: the scripts the two workflows run (their node steps
// and every area script) and everything those import (relative imports, followed) leave them out.
const ranBy = new Set([...wf.matchAll(/node (scripts\/[A-Za-z0-9_./-]+\.mjs)/g), ...read('.github/workflows/release.yml').matchAll(/node (scripts\/[A-Za-z0-9_./-]+\.mjs)/g)].map((m) => m[1]));
for (const a of Object.values(config.areas)) for (const x of a.scripts) ranBy.add(typeof x === 'string' ? x : x.name);
const reached = new Set();
const walk = (f) => {
  if (reached.has(f) || !existsSync(f) || !/\.(mjs|js|ts|tsx|cjs)$/.test(f)) return;
  reached.add(f);
  for (const m of read(f).matchAll(/(?:from|import)\s*\(?\s*['"](\.{1,2}\/[^'"]+)['"]/g)) walk(join(dirname(f), m[1]));
};
for (const f of ranBy) walk(f);
for (const f of ['test-email-duplicate-alert', 'test-schedule-export-context', 'test-schedule-export']) {
  expect(`${f}.mjs (another QA workflow's check)`, [`scripts/${f}.mjs`], 'none');
  check(`${f}.mjs: neither Auth checks nor Cut release runs it, directly or through an import`, ranBy.size > 20 && !reached.has(`scripts/${f}.mjs`));
  // …nor starts it as a process: no reached script names the file in a string literal.
  const naming = [...reached].filter((r) => new RegExp(`['"\`][^'"\`\\n]*\\b${f}\\.mjs['"\`]`).test(read(r)));
  check(`${f}.mjs: no script Auth checks or Cut release reaches names it in a string (a spawned process)`, naming.length === 0, naming.join(', '));
}
expect('a shared QA helper', ['scripts/lib/launch-qa.mjs'], 'all');
expect('the browser checks\' fake Clerk', ['scripts/fixtures/fake-clerk.js'], 'all');
expect('an unknown root file', ['new-file.txt'], 'all');
expect('a browser check runs in its area', ['scripts/test-r1-ui.mjs'], 'areas:admin');
expect('a public image', ['public/images/x.jpg'], 'areas:website');
expect('the operations manual (view-as reads it through the docs gate; the website check opens /manual)', ['docs/ops-manual/es/00-index.md'], 'areas:auth,website');
expect('a numbered changelog entry (rendered at /docs/changelog)', ['docs/changelog/0004-docs-content-canvas.md'], 'areas:auth,website');
expect('a pending changelog note stays fast', ['docs/changelog/_pending/x.md'], 'fast');
expect('the docs overview (/docs)', ['docs/README.md'], 'areas:auth,website');
expect('the source documents index (imported by the manual module: shared)', ['docs/source/index.json'], 'all');
expect('the source documents readme', ['docs/source/README.md'], 'areas:auth,website');
expect('a source PDF behind the docs gate', ['public/source/manual-de-marca.pdf'], 'areas:auth,website');
expect('two areas at once', ['scripts/test-r1-ui.mjs', 'public/images/x.jpg'], 'areas:admin,website');

// The import guard (Company OS tools/ci/area-imports.mjs): no file in an area is imported from outside it.
const imports = importProblems({ config, files: repoFiles, read, aliases: { '@/': '' } });
check('area-imports: no area file is imported by a shared, unknown, fast or other-area file', imports.length === 0, imports.slice(0, 5).join('; '));

// The walk fails closed only if it sees every import: no non-literal import(), no specifier that resolves to nothing,
// no seam that cuts an edge to a file that is no entry, no dead glob (graphProblems, the shared script's own).
const pkg = JSON.parse(read('package.json'));
const gp = graphProblems({ config, files: repoFiles, read, packages: [...Object.keys(pkg.dependencies ?? {}), ...Object.keys(pkg.devDependencies ?? {})] });
// graph.dynamic declares test-route-connectivity.mjs as loading nothing the walk must follow: it bundles module files
// with esbuild, which no import shows. That is sound only while it runs in every area (any area selected runs it).
const everyArea = Object.values(config.areas).every((a) => a.scripts.includes('scripts/test-route-connectivity.mjs'));
check('test-route-connectivity runs in every area (its graph.dynamic [] declaration relies on it)', everyArea && Object.hasOwn(config.graph.dynamic, 'scripts/test-route-connectivity.mjs'));
check('graphProblems: the import graph has no blind spot', gp.length === 0, gp.slice(0, 5).join('; '));

// Every route an area's browser check visits belongs to a module the area's graph.entries list: a change that only
// that module's pages import must run the check. Routes come from each module's index.ts (`path: '…'`); visits are the
// route-like string literals in the area's scripts. route-connectivity and launch-roles visit every route and run in
// every area, so they are left out.
const routeOwners = [];
for (const m of readdirSync('src/modules')) {
  const f = `src/modules/${m}/index.ts`;
  if (existsSync(f)) for (const x of read(f).matchAll(/path\s*:\s*['"]([^'"]+)['"]/g)) routeOwners.push([x[1], m]);
}
const routeRe = (p) => new RegExp(`^${p.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/:[A-Za-z]+/g, '[^/]+').replace(/\*$/, '.*')}/?$`);
const ownersOf = (u) => {
  const hits = routeOwners.filter(([p]) => routeRe(p).test(u));
  const exact = hits.filter(([p]) => !p.includes(':') && !p.endsWith('*'));
  return [...new Set((exact.length ? exact : hits).map(([, m]) => m))];
};
// Any route-like literal: after a quote, a backtick, a `#` (hash routes) or a `${…}` (`${base}/site/plans`), up to the
// next quote, space, `?` or `#`. Only literals that match a module route count, so file paths and prose drop out.
const VISIT = /(?:["'`}]|#)#?(\/(?:[a-z][a-z0-9_\-/:]*)?)(?=["'`\s?#)]|$)/gm;
for (const [area, a] of Object.entries(config.areas)) {
  const missing = new Set();
  for (const sc of a.scripts.map((x) => (typeof x === 'string' ? x : x.name))) {
    if (/route-connectivity|launch-roles/.test(sc)) continue;
    for (const m of read(sc).matchAll(VISIT)) {
      for (const mod of ownersOf(m[1].replace(/\$\{[^}]*\}/g, 'x'))) {
        if (!(config.graph.entries[area] ?? []).some((g) => matchGlob(g, `src/modules/${mod}/index.ts`))) missing.add(`${mod} (${sc.replace('scripts/', '')} visits ${m[1]})`);
      }
    }
  }
  check(`graph.entries.${area} covers every module its browser checks visit`, missing.size === 0, [...missing].slice(0, 6).join('; '));
}

console.log(failed ? `\n${failed} ci areas check(s) failed` : '\nci areas passed');
process.exitCode = failed ? 1 : 0;
