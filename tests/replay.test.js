'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {run} = require('../bench/run');
const {trace} = require('../bench/trace');
const {run: persist} = require('../bench/persist');

test('trace follows both ends of each counterexample back to its predicted root', () => {
  const report = run({messages:3500,seed:42,batch:500,replays:0});
  const examples = trace(report);
  assert.ok(Object.keys(examples).length);
  for (const [kind,example] of Object.entries(examples)) {
    const rows = example.ids.map(id => example.records.find(r => r.message.id === id));
    assert.equal(rows[0].decision.rootId === rows[1].decision.rootId,kind==='falseMerge');
    assert.equal(rows[0].expectedThread === rows[1].expectedThread,kind==='falseSplit');
    assert.ok(example.paths.every((path,i)=>path[0]===rows[i].message.id));
  }
});

test('import, close, reopen and verify produce the full reconstruction score on disk', () => {
  const input = {messages:404,seed:102};
  const disk = persist(input);
  assert.equal(disk.verification.checked,input.messages);
  assert.deepEqual(disk.reconstruction,run({...input,batch:0,replays:0}).reconstruction.overall);
});
