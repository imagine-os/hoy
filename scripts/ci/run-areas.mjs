#!/usr/bin/env node
// run-areas v3
// Source: Company OS tools/ci/run-areas.mjs. Website repos copy this file verbatim to
// scripts/ci/run-areas.mjs, next to affected-areas.mjs; change it in Company OS and copy it again.
// Docs: Company OS tools/ci/README.md.
//
// Runs the area scripts affected-areas.mjs chose:
//   node run-areas.mjs --mode <none|fast|areas|all> [--areas '<json array>'] [--config scripts/ci/areas.json]
//                      [--shard <n>] [--plan]
//   areas  the scripts of the listed areas; a script listed under several areas runs once
//   all    every script in areas.json, once each
//   none, fast  nothing (the fast job is the workflow's own steps); exits 0
//   --shard n  (v3) keep only the chosen scripts listed in areas.json shards.jobs[n-1] (parallel jobs, 1-based)
//   --plan     (v3) run nothing: print the scripts and write count=<number> to $GITHUB_OUTPUT when it is set
// Each script runs as <runner…> <script> (runner from areas.json, default ["npm", "run"]) with its
// configured env over process.env, one after another, without a shell. Stops at the first failure.
// Area names come from $GITHUB_OUTPUT, so they are checked against areas.json before anything runs.
// With --shard the summary shows each script's recorded seconds, and a script slower than 1.5 times its
// recorded seconds or a job over shards.budgetSeconds gets a ::warning:: (never a failure).
import { spawnSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { DEFAULT_CONFIG, loadConfig, normalizeScript, oneLine } from "./affected-areas.mjs";

export const VERSION = "run-areas v3";
/** A script slower than this many times its recorded seconds gets a warning. */
export const SLOW_FACTOR = 1.5;
const DEFAULT_RUNNER = ["npm", "run"];

/** The scripts to run, in config order, each once: {name, env}. Throws on an unknown area. */
export function scriptsFor(config, mode, areas = []) {
  let chosen;
  if (mode === "all") chosen = Object.keys(config.areas);
  else if (mode === "areas") {
    const unknown = areas.filter((a) => !Object.hasOwn(config.areas, a));
    if (unknown.length) throw new Error(`unknown area ${unknown.map((a) => JSON.stringify(a)).join(", ")}`);
    if (areas.length === 0) throw new Error("mode areas needs at least one area");
    const wanted = new Set(areas);
    chosen = Object.keys(config.areas).filter((a) => wanted.has(a));
  } else if (mode === "none" || mode === "fast") return [];
  else throw new Error(`unknown mode ${JSON.stringify(mode)}`);
  const seen = new Set();
  const scripts = [];
  for (const area of chosen) {
    for (const entry of config.areas[area].scripts) {
      const s = normalizeScript(entry);
      if (seen.has(s.name)) continue;
      seen.add(s.name);
      scripts.push(s);
    }
  }
  return scripts;
}

/** The job number --shard names: a whole number from 1, digits only. Throws otherwise. */
export function parseShard(text) {
  if (typeof text !== "string" || !/^[1-9][0-9]{0,5}$/.test(text)) throw new Error(`--shard must be a whole job number from 1, got ${JSON.stringify(String(text))}`);
  return Number(text);
}

const isPlainObject = (x) => typeof x === "object" && x !== null && !Array.isArray(x);

/** Job n (1-based) of config.shards.jobs: {script: seconds}. Throws a clear error on no shards, no job n or a bad job. */
export function shardJob(config, n) {
  const jobs = isPlainObject(config?.shards) ? config.shards.jobs : undefined;
  if (!Array.isArray(jobs)) throw new Error("--shard needs shards in areas.json, and it has no shards");
  if (!Number.isInteger(n) || n < 1) throw new Error(`--shard must be a whole job number from 1, got ${JSON.stringify(String(n))}`);
  if (n > jobs.length) throw new Error(`--shard: there is no job ${n}: areas.json shards has ${jobs.length} job(s)`);
  const job = jobs[n - 1];
  if (!isPlainObject(job)) throw new Error(`--shard: areas.json shards job ${n} is not an object (configProblems names the problem)`);
  return job;
}

/**
 * The scripts job n (1-based) runs: those of `scripts` (from scriptsFor) listed in config.shards.jobs[n-1], in the
 * order given. Throws as shardJob does.
 */
export function shardFor(config, scripts, n) {
  const job = shardJob(config, n);
  return scripts.filter((s) => Object.hasOwn(job, s.name));
}

const show = (v) => (v === undefined ? "undefined" : oneLine(JSON.stringify(v) ?? String(v)).slice(0, 100));

/**
 * Problems with a workflow's shard matrix, for a website's own test (empty = fine): it must hold exactly the whole
 * numbers 1 to shards.jobs.length, each once. A short matrix runs fewer checks and still shows green.
 */
export function matrixProblems(config, matrixShards) {
  const jobs = isPlainObject(config?.shards) && Array.isArray(config.shards.jobs) ? config.shards.jobs : null;
  if (!jobs) return ["matrix: areas.json has no shards"];
  if (!Array.isArray(matrixShards)) return ["matrix: must be an array of job numbers"];
  const problems = [];
  const n = jobs.length;
  if (matrixShards.length !== n) problems.push(`matrix: has ${matrixShards.length} entries, areas.json shards has ${n} jobs`);
  const seen = new Set();
  for (let i = 0; i < matrixShards.length; i++) {
    const v = matrixShards[i];
    if (!Number.isInteger(v) || v < 1) {
      problems.push(`matrix: entry ${i + 1} is ${show(v)}, not a whole job number`);
      continue;
    }
    if (v > n) problems.push(`matrix: ${v} is not a job: areas.json shards has ${n} jobs`);
    else if (seen.has(v)) problems.push(`matrix: job ${v} is listed more than once`);
    seen.add(v);
  }
  for (let j = 1; j <= n; j++) if (!seen.has(j)) problems.push(`matrix: job ${j} is missing: its scripts would never run`);
  return [...new Set(problems)];
}

function parseArgs(argv) {
  const opts = { config: DEFAULT_CONFIG, areas: "[]", plan: false };
  const valued = { "--mode": "mode", "--areas": "areas", "--config": "config", "--shard": "shard" };
  const given = new Set();
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if ((a === "--plan" || Object.hasOwn(valued, a)) && given.has(a)) throw new Error(`${a} is given more than once`);
    given.add(a);
    if (a === "--plan") {
      opts.plan = true;
      continue;
    }
    if (!Object.hasOwn(valued, a)) throw new Error(`unknown argument ${JSON.stringify(a)}`);
    if (i + 1 >= argv.length) throw new Error(`${a} needs a value`);
    opts[valued[a]] = argv[++i];
  }
  if (!opts.mode) throw new Error("--mode is required");
  let areas;
  try {
    areas = JSON.parse(opts.areas);
  } catch {
    throw new Error("--areas must be a JSON array of area names");
  }
  if (!Array.isArray(areas) || areas.some((a) => typeof a !== "string")) throw new Error("--areas must be a JSON array of area names");
  const shard = opts.shard === undefined ? undefined : parseShard(opts.shard);
  return { ...opts, areas, shard };
}

const seconds = (ms) => `${(ms / 1000).toFixed(1)}s`;

export function main(argv = process.argv.slice(2)) {
  let scripts;
  let runner;
  let job;
  try {
    const opts = parseArgs(argv);
    const config = loadConfig(opts.config);
    runner = config.runner ?? DEFAULT_RUNNER;
    if (opts.shard !== undefined) {
      // The shard errors come first, in every mode.
      job = { n: opts.shard, of: config.shards?.jobs?.length, seconds: shardJob(config, opts.shard), budget: config.shards.budgetSeconds };
    }
    scripts = scriptsFor(config, opts.mode, opts.areas);
    if (job) scripts = shardFor(config, scripts, job.n);
    const where = `mode ${opts.mode}${job ? `: job ${job.n} of ${job.of}` : ""}`;
    if (scripts.length === 0) console.log(`${VERSION}: ${where}: no area scripts to run.`);
    else console.log(`${VERSION}: ${where}: ${scripts.length} script(s): ${scripts.map((s) => s.name).join(", ")}`);
    if (opts.plan) {
      // The value is a number this script computed: nothing from the config or the arguments reaches the file.
      if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `count=${scripts.length}\n`);
      return 0;
    }
    if (scripts.length === 0) return 0;
  } catch (err) {
    console.log(`::error::run-areas: ${oneLine(err.message)}`);
    return 2;
  }
  const results = [];
  let failed = false;
  for (const s of scripts) {
    const started = Date.now();
    console.log(`\n▶ ${s.name}${Object.keys(s.env).length ? ` (env ${Object.keys(s.env).join(", ")})` : ""}`);
    const r = spawnSync(runner[0], [...runner.slice(1), s.name], { stdio: "inherit", env: { ...process.env, ...s.env }, shell: false });
    const ok = r.status === 0 && !r.error;
    results.push({ name: s.name, ok, ms: Date.now() - started, detail: r.error ? r.error.message : r.signal ? `signal ${r.signal}` : `exit ${r.status}` });
    if (!ok) {
      failed = true;
      break;
    }
  }
  console.log(`\n${VERSION} summary:`);
  const recorded = (name) => (job ? ` (recorded ${job.seconds[name]}s)` : "");
  for (const r of results) console.log(`  ${r.name}: ${r.ok ? "pass" : `FAIL (${r.detail})`} in ${seconds(r.ms)}${recorded(r.name)}`);
  const skipped = scripts.slice(results.length).map((s) => s.name);
  if (skipped.length) console.log(`  not run after the failure: ${skipped.join(", ")}`);
  if (job) {
    for (const r of results) {
      const want = job.seconds[r.name];
      if (r.ms > want * 1000 * SLOW_FACTOR) console.log(`::warning::run-areas: ${oneLine(r.name)} took ${seconds(r.ms)}, more than ${SLOW_FACTOR} times its recorded ${want}s: update its seconds in areas.json shards`);
    }
    const total = results.reduce((t, r) => t + r.ms, 0);
    if (total > job.budget * 1000) console.log(`::warning::run-areas: job ${job.n} took ${seconds(total)}, over budgetSeconds ${job.budget}: update shards in areas.json (re-split the jobs or record the new seconds)`);
  }
  if (failed) {
    console.log(`::error::run-areas: ${results.at(-1).name} failed`);
    return 1;
  }
  return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) process.exitCode = main();
