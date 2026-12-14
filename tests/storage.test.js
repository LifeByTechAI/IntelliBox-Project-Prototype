'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { mkdtempSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { spawnSync } = require('node:child_process');
const { readMessages } = require('../storage/records');
const { MailStore } = require('../storage');
const { reconstruct } = require('../reconstruction');

function temporary(t) {
  const dir = mkdtempSync(join(tmpdir(), 'intellibox-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const me = 'me@example.test';
const alice = 'alice@example.test';
const first = {
  id: 'a1', from: me, to: alice, at: '2026-01-01T10:00:00Z',
  subject: 'Quote Q-104', body: 'Can you approve quote Q-104?', replyTo: null
};
const second = {
  id: 'a2', from: alice, to: me, at: '2026-01-02T11:00:00Z',
  subject: 'Changed subject', body: 'Approved.', replyTo: first.id
};
const other = { ...first, id: 'b1', to: 'bob@example.test' };

test('JSONL preserves UTF-8 across chunks, CRLF, blank lines and the final unterminated record', t => {
  const dir = temporary(t);
  const lines = join(dir, 'mail.jsonl');
  const json = join(dir, 'mail.json');
  const row = { ...first, body: 'x'.repeat(65535 - JSON.stringify(first).indexOf(first.body)) + '🍊' };
  writeFileSync(lines, JSON.stringify(row) + '\r\n\n' + JSON.stringify(second));
  writeFileSync(json, '\uFEFF' + JSON.stringify([row, second]));
  assert.deepEqual([...readMessages(lines)], [...readMessages(json)]);
  writeFileSync(lines, '{}\r\n\r\n{bad}');
  assert.throws(() => [...readMessages(lines)], /Invalid JSON at .*mail\.jsonl:3/);
});

test('late parent repairs the child across restarts without replaying other contacts', t => {
  const db = join(temporary(t), 'mail.sqlite');
  const initial = new MailStore(db);
  try {
    initial.ingest([second, other]);
    assert.equal(initial.inspect(second.id).decision.rootId, second.id);
    assert.equal(initial.inspect(first.id), null);
  } finally {
    initial.close();
  }

  const store = new MailStore(db);
  try {
    assert.deepEqual(store.ingest([first, other]), { inserted: 1, duplicates: 1, partitions: 1, recomputed: 2 });
    const { decision, message } = store.inspect(second.id);
    assert.deepEqual(message, second);
    assert.equal(decision.rootId, first.id);
    assert.equal(decision.parentId, first.id);
    assert.ok(decision.reasons.length);
    assert.equal(store.inspect(other.id).decision.rootId, other.id);
    const reordered = Object.fromEntries(Object.entries(first).reverse());
    assert.deepEqual(store.ingest([reordered, second]), { inserted: 0, duplicates: 2, partitions: 0, recomputed: 0 });
  } finally {
    store.close();
  }
});

test('invalid or conflicting records roll back the entire batch, including duplicates within the batch', t => {
  const store = new MailStore();
  t.after(() => store.close());
  store.ingest([first]);
  for (const [bad, expected] of [
    [{ ...first, body: 'different' }, /conflicting.*a1/i],
    [{ ...second, to: 'other@example.test' }, /participant/i],
    [{ ...other, to: 'someone@example.org' }, /participant/i],
    [{ ...other, at: '2026-02-31T01:02:03Z' }, /timestamp/i],
    [{ ...other, references: [null] }, /references/i],
    [{ ...other, replyTo: 42 }, /replyTo/i],
    [{ ...other, id: '' }, /id/i],
    [{ ...other, body: null }, /body/i],
    [{ ...second, subject: 'different' }, /conflicting.*a2/i]
  ]) {
    assert.throws(() => store.ingest([second, bad]), expected);
    assert.equal(store.inspect(second.id), null);
    assert.deepEqual(store.inspect(first.id).message, first);
  }
  assert.equal(store.ingest([second, second]).duplicates, 1);
});

test('late business evidence resolves an unmatched reply and preserves alternatives', t => {
  const [reply, recent, original] = require('../storage/quotes.json');
  const store = new MailStore();
  t.after(() => store.close());
  store.ingest([reply, recent]);
  const preliminary = store.inspect(reply.id).decision;
  assert.equal(preliminary.rootId, reply.id);
  store.ingest([original]);
  const final = store.inspect(reply.id).decision;
  assert.equal(final.rootId, original.id);
  assert.equal(final.alternatives[0].id, recent.id);
  assert.match(final.reasons.join(' '), /Q-104/);
});

test('replaying a shuffled synthetic mailbox in batches matches a full in-memory run', t => {
  const { generate } = require('../bench/generate');
  const { messages } = generate(500, 187);
  const expected = reconstruct(messages, { explain: true });
  const store = new MailStore();
  t.after(() => store.close());
  const reversed = messages.slice().reverse();
  for (let i = 0; i < reversed.length; i += 71) store.ingest(reversed.slice(i, i + 71));
  const actual = new Map([...store.decisions()].map(d => [d.id, d]));
  assert.deepEqual(actual, expected.decisions);
  assert.equal(store.verify().valid, true);
  assert.deepEqual(store.rebuild(), { recomputed: expected.assignments.size, corrected: 0 });
});

test('CLI exports evidence, rolls back bad JSONL, detects stale decisions, then repairs them', t => {
  const dir = temporary(t);
  const path = join(dir, 'mail.sqlite');
  const script = join(__dirname, '..', 'storage', 'cli.js');
  function cli(command, args = [], input, status = 0) {
    const run = spawnSync(process.execPath, [script, command, path, ...args], { input, encoding: 'utf8' });
    assert.equal(run.status, status, run.stderr + run.stdout);
    return run;
  }
  assert.match(cli('verify', [], undefined, 1).stderr, /Database not found/);
  const json = join(dir, 'test.json');
  writeFileSync(json, JSON.stringify([second, first]));
  assert.equal(JSON.parse(cli('ingest', [json]).stdout).inserted, 2);
  const bad = JSON.stringify(other) + '\n{invalid}';
  assert.match(cli('ingest', ['-'], bad, 1).stderr, /Invalid JSON at -:2/);
  assert.match(cli('inspect', [other.id], undefined, 1).stderr, /Unknown message/);
  const before = cli('export').stdout;
  assert.deepEqual(before.trim().split('\n').map(s => JSON.parse(s).id), [first.id, second.id]);
  assert.equal(JSON.parse(cli('inspect', [second.id]).stdout).decision.rootId, first.id);

  const sql = new DatabaseSync(path);
  try {
    sql.prepare('UPDATE intellibox_mail SET decision = ? WHERE id = ?').run('{}', second.id);
  } finally {
    sql.close();
  }
  assert.deepEqual(JSON.parse(cli('verify', [], undefined, 1).stdout),
    { valid: false, checked: 2, mismatches: 1, firstMismatch: second.id });
  assert.deepEqual(JSON.parse(cli('rebuild').stdout), { recomputed: 2, corrected: 1 });
  assert.equal(JSON.parse(cli('verify').stdout).valid, true);
  assert.equal(cli('export').stdout, before);
});
