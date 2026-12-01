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

/**
 * The scripts job n (1-based) runs: those of `scripts` (from scriptsFor) listed in config.shards.jobs[n-1], in the
 * order given. Throws when the config has no shards or there is no job n.
 */
export function shardFor(config, scripts, n) {
  const jobs = config?.shards?.jobs;
  if (!Array.isArray(jobs)) throw new Error("--shard needs shards in areas.json, and it has no shards");
  if (!Number.isInteger(n) || n < 1) throw new Error(`--shard must be a whole job number from 1, got ${JSON.stringify(String(n))}`);
  if (n > jobs.length) throw new Error(`--shard: there is no job ${n}: areas.json shards has ${jobs.length} job(s)`);
  const job = jobs[n - 1];
  return scripts.filter((s) => Object.hasOwn(job, s.name));
}

function parseArgs(argv) {
  const opts = { config: DEFAULT_CONFIG, areas: "[]", plan: false };
  const valued = { "--mode": "mode", "--areas": "areas", "--config": "config", "--shard": "shard" };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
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
      shardFor(config, [], opts.shard); // the shard errors come first, in every mode
      job = { n: opts.shard, of: config.shards.jobs.length, seconds: config.shards.jobs[opts.shard - 1], budget: config.shards.budgetSeconds };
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
