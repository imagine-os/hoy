# Cut release in parallel jobs
Date: 2026-12-02. Decision (owner, 2026-12-02): Cut release runs its browser checks in parallel, as Auth checks does.

Intent: Cut release took about 24 minutes (v1.7.3: guard 0:22, checks 23:17, tag 0:23), almost all of it the 17 browser scripts one after another in the `checks` job. Expected now: about 7 minutes from "Run workflow" to the tag.

- `.github/workflows/release.yml`: a new `areas` job runs as 5 parallel jobs (a matrix, named `areas (1)` to `areas (5)`), beside the `checks` job. Each plans with the same two steps as `checks` (`affected-areas.mjs --release`, then "at least fast"), asks `run-areas.mjs --plan --shard N` for its share, and installs, builds the production build (stamped with the release tag) and runs its scripts only when the share is not empty. Each has an 8-minute limit. Each runs the strict production bundle check on its own build before its browser checks, and uses no npm cache (setup-node's cleanup fails a job that installs nothing when the cache folder does not exist).
- The `checks` job keeps everything except the area scripts: the deploy gate, the production build and its bundle checks, every node-level check, the bundle, the review build compile (without the two copies only the area checks read). Its limit goes from 60 minutes to 8; `guard` and `tag` get a 5-minute limit (they had none).
- The `tag` job needs `guard`, `checks` and every `areas` job. A failed or timed-out areas job means no tag.
- Not changed: `scripts/release-check-reuse.mjs` (deploys still reuse a run whose `guard`, `checks` and `tag` jobs passed; `tag` cannot pass without the areas jobs), `scripts/ci/*`, `areas.json`, the deploy workflows, the marker `checks: areas-v2`.
- `scripts/test-release-wiring.mjs`: 18 new checks on the release jobs and one changed (matrix equals `shards`, the share and run steps, empty share skips, the plan steps identical in both jobs, what the tag needs, limits, checkout and permissions, Node version).

Not verified before merge: Cut release runs only by hand on `main` and makes a real tag, so the first real run of these jobs is the next release.

Rollback: revert this PR (one `checks` job again).
