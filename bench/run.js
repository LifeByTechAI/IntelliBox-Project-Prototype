'use strict';

const { performance } = require('node:perf_hooks');
const { reconstruct } = require('../reconstruction.js');
const { generate, shuffle, options, PER_CONTACT } = require('./generate.js');
const { score, metrics, baseline, examples, assertSameGrouping } = require('./metrics.js');

function add(totals, values) {
  for (const [key, value] of Object.entries(values)) {
    totals[key] = (totals[key] ?? 0) + value;
  }
}

function accumulate(result, data, assignments) {
  for (const key of ['overall', 'overlap', 'damaged']) {
    result[key] ??= {};
    add(result[key], score(data.truth, assignments, data[key]));
  }
}

function report(result) {
  return Object.fromEntries(Object.entries(result).map(([k, v]) => [k, metrics(v)]));
}

function run({ messages, seed, batch, replays }) {
  const started = performance.now();
  const original = {}, reconstructed = {}, work = {}, examplePairs = {};
  const counts = { messages, seed, batch, partitions: 0 };
  let elapsed = 0;
  const step = batch || messages;
  for (let i = 0; i < messages; i += step) {
    const data = generate(Math.min(step, messages - i), seed, i / PER_CONTACT);
    const duplicates = data.messages.length - data.truth.size;
    add(counts, {
      deliveries: data.messages.length, duplicates, threads: data.threads, partitions: 1,
      overlappingPairs: data.overlappingPairs, overlappingMessages: data.overlap.size,
      damagedHeaders: data.damaged.size,
    });
    accumulate(original, data, baseline(data.messages));
    const start = performance.now();
    const { assignments, stats } = reconstruct(data.messages, { explain: false });
    elapsed += performance.now() - start;
    if (stats.duplicates !== duplicates) throw new Error('Unexpected duplicate count at offset ' + i);
    accumulate(reconstructed, data, assignments);
    if (!examplePairs.falseMerge || !examplePairs.falseSplit) {
      for (const [kind, ids] of Object.entries(examples(data.truth, assignments))) examplePairs[kind] ??= ids;
    }
    for (const key of ['comparisons', 'linked', 'ambiguous', 'unmatched', 'roots', 'invalid', 'unique', 'conflicts']) {
      if (Number.isFinite(stats[key])) add(work, { [key]: stats[key] });
    }
    work.maxCandidates = Math.max(work.maxCandidates ?? 0, stats.maxCandidates ?? 0);
    for (let j = 0; j < replays; j++) {
      const input = shuffle([...data.messages], seed + i + j + 1);
      const replay = reconstruct(input, { explain: false });
      assertSameGrouping(assignments, replay.assignments);
    }
  }
  return {
    input: counts, engineStats: work, matchedShuffledReplays: replays,
    baseline: report(original), reconstruction: report(reconstructed), examplePairs,
    timings: {
      reconstructionMs: Math.round(elapsed),
      totalMs: Math.round(performance.now() - started),
      processPeakRssMiB: Math.round(process.resourceUsage().maxRSS / 1024),
    },
    runtime: { node: process.version, platform: process.platform, arch: process.arch },
  };
}

if (require.main === module) {
  try {
    console.log(JSON.stringify(run(options(true)), null, 2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

module.exports = { run };
