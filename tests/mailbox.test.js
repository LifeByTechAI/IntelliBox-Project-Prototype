'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
require('../engine.js');
require('../data.js');
require('../workspace.js');
const {analyze} = globalThis.ThreadEngine;
const {fresh,derive,find,action,addMessage,DAY} = globalThis.Mailbox;
const fixture = require('../storage/quotes.json');
const now = Date.UTC(2026,11,20);
const iso = new Date(now).toISOString();

test('the browser and storage share the approval decision, including the unanswered offer', () => {
  const threads = analyze(fixture,{},iso);
  const approved = threads.find(t => t.id === 'offer-a');
  assert.equal(approved.decisions.at(-1).parentId,'offer-a');
  // "Please go ahead" is an incoming request. The approval ends our wait.
  assert.equal(approved.state,'reply');
  assert.deepEqual(threads.filter(t=>t.state==='waiting').map(t=>t.id),['offer-b']);
  assert.deepEqual(threads,analyze([...fixture].reverse(),{},iso));
  for (const t of threads) {
    assert.deepEqual(t.messages.map(m=>m.id),t.decisions.map(d=>d.id));
    assert.ok(t.decisions.every(d=>d.rootId===t.id));
  }
});

test('a demo reply preserves stars, clears the draft, and reopens an archive', () => {
  const db = fresh(now);
  const original = derive(db,now).inbox[0];
  const id = original.id;
  action(db,original,'star');
  db.drafts[id]='Working draft';
  action(db,original,'archive');
  assert.ok(derive(db,now).archive.some(t=>t.id===id));
  addMessage(db,{thread:original,body:'Can you confirm by tomorrow?'},now+1000);
  const later = derive(db,now+4*DAY);
  const thread = later.follow.find(t=>t.id===id);
  assert.equal(thread.star,true);
  assert.equal(thread.state,'waiting');
  assert.equal(thread.decisions.at(-1).parentId,original.messages.at(-1).id);
  assert.equal(db.drafts[id],undefined);
  assert.equal(find(later.all,'confirm by tomorrow','waiting')[0].id,id);
});

test('snooze, manual restore, blocking and spam rules still apply to reconstructed groups', () => {
  const db = fresh(now);
  const thread = derive(db,now).inbox[0];
  action(db,thread,'snooze',now+DAY);
  assert.equal(derive(db,now).snoozed[0].id,thread.id);
  assert.ok(derive(db,now+DAY).inbox.some(t=>t.id===thread.id));
  action(db,thread,'block');
  action(db,thread,'restore');
  assert.ok(derive(db,now+DAY).spam.some(t=>t.id===thread.id));
  action(db,thread,'unblock');
  assert.ok(derive(db,now+DAY).inbox.some(t=>t.id===thread.id));
});
