'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { generate } = require('../bench/generate.js');
const { score, metrics, baseline, examples, assertSameGrouping } = require('../bench/metrics.js');
const { run } = require('../bench/run.js');

test('the generator separates answer keys, reproduces seeds, and respects partition boundaries', () => {
  const data = generate(1000, 42);
  assert.deepEqual(data, generate(1000, 42));
  assert.notDeepEqual(data.messages.slice(0, 4), generate(1000, 43).messages.slice(0, 4));
  assert.equal(data.truth.size, 1000);
  assert.equal(data.messages.length, 1050);
  assert.equal(data.damaged.size, 300);
  assert.equal(data.overlap.size, 400);
  assert.equal(data.overlappingPairs, 10);
  assert.equal(data.threads, 50);
  const unique = new Map();
  for (const m of data.messages) {
    for (const field of Object.keys(m)) {
      assert.ok(['id', 'from', 'to', 'at', 'subject', 'body', 'replyTo', 'references'].includes(field));
    }
    if (unique.has(m.id)) assert.deepEqual(unique.get(m.id), m);
    unique.set(m.id, m);
    assert.equal(data.damaged.has(m.id), m.replyTo !== null && !data.truth.has(m.replyTo));
    for (const id of m.references || []) assert.equal(data.truth.get(id), data.truth.get(m.id));
  }
  const partial = generate(500, 42, 5);
  for (const m of partial.messages) {
    assert.deepEqual(unique.get(m.id), m);
    assert.equal(data.truth.get(m.id), partial.truth.get(m.id));
  }
});

test('JSON Lines export includes only deliveries and handles partial contacts', () => {
  const text = execFileSync(process.execPath, [require.resolve('../bench/generate.js'),
    '--messages', '121', '--seed', '77'], { encoding: 'utf8' });
  assert.deepEqual(text.trim().split('\n').map(JSON.parse), generate(121, 77).messages);
});

test('old subject fallback loses concurrent negotiations even when a code distinguishes them', () => {
  const row = { from: 'me@example.test', to: 'client@example.test', subject: 'Quote', replyTo: null };
  const source = [
    { ...row, id: 'a', at: '2024-01-01', body: 'Q-104' },
    { ...row, id: 'b', at: '2024-01-02', body: 'Q-205' },
    { ...row, from: row.to, to: row.from, subject: 'Re: Quote', id: 'c', at: '2024-01-03',
      replyTo: undefined, body: 'Approved Q-104' },
  ];
  assert.equal(baseline(source).get('c'), 'b');
  source[2].replyTo = 'a';
  assert.equal(baseline(source).get('c'), 'a');
});

test('pair counts match brute force including cross-boundary mistakes', () => {
  const { messages, truth, overlap, damaged } = generate(200, 8);
  const predicted = baseline(messages);
  const ids = [...truth.keys()];
  for (const group of [null, overlap, damaged]) {
    const expected = { truePairs: 0, predictedPairs: 0, correctPairs: 0 };
    for (let i = 0; i < ids.length; i++) {
      for (let j = i + 1; j < ids.length; j++) {
        const a = ids[i], b = ids[j];
        if (group && !group.has(a) && !group.has(b)) continue;
        const same = truth.get(a) === truth.get(b);
        const together = predicted.get(a) === predicted.get(b);
        if (same) expected.truePairs++;
        if (together) expected.predictedPairs++;
        if (same && together) expected.correctPairs++;
      }
    }
    assert.deepEqual(score(truth, predicted, group), expected);
  }
});

test('missing messages and extra predictions cannot inflate the score', () => {
  const labels = new Map([['a', 1], ['b', 1]]);
  const split = new Map([['a', 'x'], ['b', 'y']]);
  assert.throws(() => score(labels, new Map([['a', 1]])), /exactly/);
  assert.throws(() => score(labels, new Map([['a', 1], ['z', 1]])), /Missing/);
  assert.throws(() => score(labels, new Map([...split, ['z', 1]])), /exactly/);
  assert.equal(metrics(score(labels, labels)).f1, 1);
  const result = metrics(score(labels, split));
  assert.equal(result.recall, 0);
  assert.equal(result.precision, null);
  assert.equal(result.falseSplits, 1);
  assert.equal(result.f1, 0);
});

test('replay accepts a renamed partition but rejects changed membership, splits and merges', () => {
  const first = new Map([['a', 1], ['b', 1]]);
  const renamed = new Map([['b', 'x'], ['a', 'x']]);
  const split = new Map([['a', 1], ['b', 2]]);
  assertSameGrouping(first, renamed);
  assert.throws(() => assertSameGrouping(first, split), /grouping/);
  assert.throws(() => assertSameGrouping(split, first), /grouping/);
  assert.throws(() => assertSameGrouping(first, new Map([['a', 1], ['c', 1]])), /grouping/);
  assert.throws(() => assertSameGrouping(first, new Map()), /count/);
});

test('example pairs identify concrete false merges and splits', () => {
  const truth = new Map([['a', 1], ['b', 1], ['c', 2]]);
  const predicted = new Map([['a', 1], ['b', 2], ['c', 2]]);
  assert.deepEqual(examples(truth, predicted), { falseMerge: ['b', 'c'], falseSplit: ['a', 'b'] });
  assert.deepEqual(examples(truth, truth), {});
});

test('partitioned benchmark reproduces whole-mailbox scores and replay results', () => {
  const opts = { messages: 307, seed: 42, replays: 1 };
  const split = run({ ...opts, batch: 100 });
  const whole = run({ ...opts, batch: 0 });
  assert.equal(split.input.partitions, 4);
  assert.equal(whole.input.partitions, 1);
  assert.equal(split.matchedShuffledReplays, 1);
  assert.deepEqual(split.baseline, whole.baseline);
  assert.deepEqual(split.reconstruction, whole.reconstruction);
  assert.deepEqual(split.examplePairs, whole.examplePairs);
});
