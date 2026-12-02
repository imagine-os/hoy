# Cut release in parallel jobs
Date: 2026-12-02. Decision (owner, 2026-12-02): Cut release runs its browser checks in parallel, as Auth checks does.

Intent: Cut release took about 24 minutes (v1.7.3: guard 0:22, checks 23:17, tag 0:23), almost all of it the 17 browser scripts one after another in the `checks` job. Expected now: about 7 minutes from "Run workflow" to the tag.

- `.github/workflows/release.yml`: a new `areas` job runs as 5 parallel jobs (a matrix, named `areas (1)` to `areas (5)`), beside the `checks` job. Each takes the plan the `guard` job makes once (`affected-areas.mjs --release`, then "at least fast"; `checks` reads the same plan), asks `run-areas.mjs --plan --shard N` for its share, and installs, builds the production build (stamped with the release tag) and runs its scripts only when the share is not empty. Each has an 8-minute limit. Each runs the strict production bundle check on its own build before its browser checks, and uses no npm cache (setup-node's cleanup fails a job that installs nothing when the cache folder does not exist).
- The `checks` job keeps everything except the area scripts and the plan (now made once in `guard`): the deploy gate, the production build and its bundle checks, every node-level check, the bundle, the review build compile (without the two copies only the area checks read). Its limit goes from 60 minutes to 8; `guard` and `tag` get a 5-minute limit (they had none).
- The `tag` job needs `guard`, `checks` and every `areas` job. A failed or timed-out areas job means no tag.
- `scripts/release-check-reuse.mjs`: a deploy reuses a release only when every job of the run passed and its areas jobs are exactly `areas (1)` to `areas (N)`, N read from `areas.json` `shards` at the deployed commit. Before, it looked at `guard`, `checks` and `tag` only. A tag cut before this change is deployed with the script of its own commit, so nothing changes for it.
- `.github/workflows/auth-checks.yml`: the `areas` jobs no longer use the `setup-node` npm cache, for the same reason as the release ones (a job that installs nothing fails in the cache cleanup when the folder is missing). Their install is a few seconds slower.
- Not changed: `scripts/ci/*`, `areas.json`, the marker `checks: areas-v2`. In the deploy workflows one comment each (what the reuse requires).
- Tests: `scripts/test-release-wiring.mjs` 21 new checks on the release jobs and 2 older ones removed (the areas matrix, the share and run steps, empty share skips, one plan in the guard job, what the tag needs, limits, checkout and permissions, Node version, bundle check, no npm cache); `scripts/test-release-check-reuse.mjs` 19 new checks on the areas jobs, three of them running the script as the deploys do with a stubbed network; `scripts/test-ci-areas.mjs` 1.

Not verified before merge: Cut release runs only by hand on `main` and makes a real tag, so the first real run of these jobs is the next release.

Rollback: revert this PR (one `checks` job again).
