'use strict';

// A separate disk test measures ingest, evidence storage and recovery.
// Generation and scoring stay outside the ingestion timer.
const { statSync, mkdtempSync, unlinkSync, rmdirSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const assert = require('node:assert/strict');
const { generate, options, PER_CONTACT } = require('./generate');
const { metrics, score } = require('./metrics');
const { MailStore } = require('../storage');

function run({messages, seed}) {
  const dir = mkdtempSync(join(tmpdir(),'intellibox-'));
  const filename = join(dir,'benchmark.sqlite');
  const total = {truePairs:0,predictedPairs:0,correctPairs:0};
  let store;
  let inserted = 0, duplicates = 0, ingestMs = 0, batches = 0;
  const started = performance.now();
  try {
    store = new MailStore(filename);
    // Each 10k block contains different correspondents, but its two halves
    // touch the same peers. Delayed deliveries force genuine re-evaluation.
    for (let i = 0; i < messages; i += 10000) {
      const data = generate(Math.min(messages-i,10000),seed,i/PER_CONTACT);
      const split = Math.floor(data.messages.length/2);
      for (const batch of [data.messages.slice(0,split),data.messages.slice(split)]) {
        const start = performance.now();
        const result = store.ingest(batch);
        ingestMs += performance.now()-start;
        inserted += result.inserted;
        duplicates += result.duplicates;
        batches++;
      }
      const assignments = new Map();
      for (const id of data.truth.keys()) assignments.set(id,store.inspect(id).decision.rootId);
      const counts = score(data.truth,assignments);
      for (const k of Object.keys(total)) total[k] += counts[k];
    }
    assert.equal(inserted,messages);
    assert.equal(duplicates,Math.floor(messages/20));
    store.close();
    store = undefined;
    const start = performance.now();
    store = new MailStore(filename,{readOnly:true});
    const verification = store.verify();
    const verifyMs = Math.round(performance.now()-start);
    assert.equal(verification.valid,true);
    assert.equal(verification.checked,inserted);
    return {
      seed, inserted, duplicates, batches, verification, reconstruction: metrics(total),
      ingestMs:Math.round(ingestMs), verifyMs, totalMs:Math.round(performance.now()-started),
      databaseBytes:statSync(filename).size,
      processPeakRssMiB:Math.round(process.resourceUsage().maxRSS/1024),
      runtime:{node:process.version,platform:process.platform,arch:process.arch}
    };
  } finally {
    store?.close();
    try { unlinkSync(filename); } catch (e) { if (e.code!=='ENOENT') throw e; }
    rmdirSync(dir);
  }
}

if (require.main === module) console.log(JSON.stringify(run(options()),null,2));
module.exports = {run};
