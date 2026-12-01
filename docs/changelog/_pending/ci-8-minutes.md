# Auth checks within 8 minutes
Date: 2026-12-01. Decision (owner, 2026-12-01): Auth checks finishes within 8 minutes; Auth checks no longer builds or checks the review build.

Intent: Auth checks took about 24 minutes (one job: setup and the node-level checks in about 2 minutes, then 17 browser scripts one after another for about 22). Other workflows that run on pull requests keep their own limits and are not changed here.

- `scripts/ci/*.mjs` are v3 (copied verbatim from Company OS `tools/ci`). `scripts/ci/areas.json` gets `shards`: the 17 browser scripts in 5 jobs, each with the seconds it was last measured to take, at most 300 seconds a job. The release marker stays `checks: areas-v2`.
- Auth checks: `fake-clerk` is now the fast job (plan, install, the production build, the spacing and manual lints, every node-level check), with an 8-minute limit. A new `areas` job runs as 5 parallel jobs (a matrix, named `areas (1)` to `areas (5)`); each plans what the pull request touches, asks `run-areas.mjs --plan --shard N` for its share, and installs, builds the production build and runs its scripts only when the share is not empty. Each has an 8-minute limit. A push to main runs the fast job only.
- Drafts run no Auth checks: `pull_request` fires on opened, synchronize, reopened and ready_for_review, and the fast and areas jobs skip a draft; marking it ready runs them. Only pull request runs share a concurrency group (one per pull request) and cancel the older run; a push to main or a by-hand run is never cancelled.
- Auth checks no longer builds or checks the review build (`npm run build` is gone from it). GitHub Pages still builds and deploys the review build on push to main (`pages.yml`), Cut release still builds it, and all review-build code stays. A change that breaks the review build's compile shows only after merge, in `pages.yml` and at Cut release.
- The lints that ran inside that build run as their own fast-job steps, as they ran there: the spacing lint gates (it fails above its baseline); the manual lint reports only (`--report`, never fails).
- `test-auth-builds.mjs` runs with `QA_PROD_ONLY=1` in Auth checks (the production build only), as Cut release already runs it.
- The tests on the review build are removed: the PL-05 launch matrix, Q-13 and S-11 checks in `test-launch-roles-ui.mjs`; the SW-02 to SW-08 rows in `test-launch-website-ui.mjs`; the review-build half of `test-launch-website-content.mjs`. Their production parts stay.
- What guards access is checked again on the production build, each check first proving its screen is there:
  - Q-13, S-11 (`test-launch-roles-ui.mjs`): reception is refused Finance and its expenses; its staff home shows the payments waiting for review and no money total; its expense page shows the form and no table or totals; a member's page shows reception `—` for the lifetime value and administration a money value. The member page is the caller's own person row (the fake Company OS serves only the caller's row); a customer's page would need a new fixture. A local run with reception given `revenue.read` failed three of these checks.
  - SW-06 (`test-launch-website-ui.mjs`): a visitor cannot open a manual chapter or the docs and sees no manual or docs viewer, a planted `publicDocuments` list opens nothing, and the public site links to no internal document.
  - SW-01 (`test-launch-website-content.mjs`): every public page loads in Spanish and English with no page error, no console error other than a failed network request and no missing string key; the approved copy that needs no live data (home, philosophy, classes, contact) matches. Teachers, prices and the timetable come from Company OS in production.
- No pull request check now exercises these in a browser (logic-level coverage, where it remains, in brackets):
  - SW-03: the chosen class carried through sign-in and sign-up;
  - SW-04: WhatsApp buttons use the number in Settings;
  - SW-05: the brand name and contact email from one source;
  - SW-08: go-live on and a dated go-live, as rendered (the go-live rules: `test-launch-config.mjs`);
  - S-11: recording an expense, and the PL-07 amount and length bounds in the browser (the Q-13 permission split and the PL-07 validation helpers: `test-launch-config.mjs`);
  - the teacher-to-class list and the price list copy on the website;
  - the four-role, 26-route launch matrix on demo users (the 11 production roles' homes, menus and refusals stay in `test-launch-roles-ui.mjs`);
  - the S-11 screenshots, no longer regenerated.
- `test-jas-1nov-customer-ui.mjs`: the canceled-class poll (a 22-second wait) runs once (Spanish, 390 px) instead of four times; the browse checks still run in both languages at both widths.
- Planner: another workflow's file (`.github/workflows/*.yml`) plans `fast`, not `all`: the fast job runs (`test-release-wiring.mjs` reads every workflow's token handling) and no browser check. The five that build, check or deploy (`auth-checks`, `release`, `deploy-test`, `deploy-prod`, `pages`) are shared and still run everything; `playbook-check.yml` stays ignored, as in Auth checks' own `paths-ignore`. Three checks only other QA workflows run (`test-email-duplicate-alert.mjs`, `test-schedule-export.mjs`, `test-schedule-export-context.mjs`) are ignored; through their imports they sent about 36 source files to a full run. On push the plan writes `areas=[]` with `mode=fast`.
- `scripts/test-ci-areas.mjs` and `scripts/test-release-wiring.mjs` guard the new shape:
  - the matrix covers every shard once (`matrixProblems`), with no `include` or `exclude`;
  - every Auth checks job that runs on a pull request has `timeout-minutes` 8 or less (by hand only means an exact `if:`) and skips drafts; the concurrency is as above;
  - the budget plus 2 minutes of setup fits in the areas job's limit;
  - no job builds the review build (`npm run build`, `npm run-script build` or a non-production `vite build`);
  - the install guard reads the `--plan` step's count, and the two Plan steps have the same `run:` and `env:`;
  - every area script is in exactly one shard, and the lints run as they did inside the build;
  - the three ignored QA checks are not reached through an import or named in a string by anything the two workflows run;
  - Cut release still runs the area scripts in one job.

Rollback: revert this PR (the workflow back to one job, `shards` removed, the v2 scripts back). The marker does not change, so the next release runs no extra area.
