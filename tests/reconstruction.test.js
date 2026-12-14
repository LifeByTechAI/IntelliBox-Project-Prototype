'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { reconstruct } = require('../reconstruction');

const me = 'me@example.test';
const buyer = 'buyer@example.test';
function mail(id, day, body, extra = {}) {
  return { id, from: me, to: buyer, at: new Date(Date.UTC(2026, 0, day)).toISOString(),
    subject: 'Revised quote', body, ...extra };
}
const first = mail('a',1,'Can you approve quote Q-104?',{replyTo:null});
const second = mail('b',2,'Can you approve quote Q-205?',{replyTo:null});
const reply = mail('c',3,'Approved. Please go ahead with Q-104.',{
  from:buyer,to:me,subject:'Re: Revised quote'
});

test('omitted reply header: tracks the earlier quote, not the newest subject', () => {
  const messages = [first,second,reply].map(m=>Object.freeze({...m}));
  const result = reconstruct(messages);
  assert.equal(result.assignments.get('c'),'a');
  assert.equal(result.decisions.get('c').parentId,'a');
  assert.equal(result.decisions.get('c').alternatives[0].id,'b');
  assert.match(result.decisions.get('c').reasons.join(' '),/Q-104/);
  assert.deepEqual(result.assignments,reconstruct(messages.reverse(), {explain:false}).assignments);
});

test('never guesses which concurrent negotiation a bare reply belongs to', () => {
  const result = reconstruct([first,second,{...reply,body:'Approved.'}]);
  assert.equal(result.assignments.get('c'),'c');
  assert.equal(result.decisions.get('c').status,'ambiguous');
  assert.equal(result.decisions.get('c').alternatives.length,2);
});

test('a brief acknowledgement cannot erase an earlier conflicting business ID', () => {
  const thanks = {...reply,id:'thanks',replyTo:'a',body:'Thanks!'};
  const unrelated = mail('z',4,'Can you approve Q-205?');
  const {decisions} = reconstruct([first,thanks,unrelated]);
  assert.equal(decisions.get('z').status,'unmatched');
  assert.match(decisions.get('z').alternatives[0].reasons.join(' '),/conflict/i);
});

test('a direct parent wins over a conflicting identifier, with an explanation', () => {
  const result = reconstruct([first,second,{...reply,replyTo:'b'}]);
  assert.equal(result.assignments.get('c'),'b');
  assert.match(result.decisions.get('c').reasons.join(' '),/conflict/i);
});

test('late replies follow a quoted line or references across changed subjects', () => {
  const changed = mail('d',130,'Thanks\n> Can you approve quote Q-104?',{subject:'Our decision'});
  const last = mail('e',170,'Go ahead',{subject:'Next steps',references:['a','d','missing']});
  const result = reconstruct([last,second,changed,first]);
  assert.equal(result.decisions.get('d').parentId,'a');
  assert.equal(result.decisions.get('e').parentId,'d');
  assert.equal(result.assignments.get('e'),'a');
});

test('duplicate delivery is idempotent, incompatible payloads quarantine the ID', () => {
  const copy = {...first};
  const one = reconstruct([first,copy]);
  assert.equal(one.stats.duplicates,1);
  assert.equal(one.assignments.size,1);
  const bad = {...first,body:'Something else'};
  for (const rows of [[first,bad,copy],[bad,copy,first]]) {
    const result = reconstruct(rows);
    assert.equal(result.stats.conflicts,1);
    assert.equal(result.assignments.size,0);
  }
});

test('explicit new roots, invalid inputs, future cutoff and contact isolation', () => {
  const other = mail('d',1,'Can you approve quote Q-104?',{to:'other@example.test',replyTo:'a'});
  const result = reconstruct([null,{},first,other,{...reply,replyTo:null},mail('z',40,'Late')],
    {now:Date.UTC(2026,0,10)});
  assert.equal(result.stats.invalid,3);
  assert.deepEqual([...result.assignments].sort(),[['a','a'],['c','c'],['d','d']]);
});

test('an intact reply chain can supply missing evidence to an orphan', () => {
  const orphan = {...reply,body:'I approve.'};
  const child = mail('d',4,'Thanks for approving Q-104.',{replyTo:'c'});
  const result = reconstruct([first,second,orphan,child]);
  assert.equal(result.assignments.get('c'),'a');
  assert.equal(result.assignments.get('d'),'a');
  assert.match(result.decisions.get('c').reasons.join(' '),/chain/i);
  const viaAncestor = {...child,body:'Thank you!',references:['b','c']};
  assert.equal(reconstruct([first,second,orphan,viaAncestor]).assignments.get('c'),'b');
});

test('a direct reply chain cannot reunite two explicit roots via older references', () => {
  const child = {...reply,replyTo:'b',references:['a','b']};
  const result = reconstruct([first,second,child]);
  assert.equal(result.assignments.get('c'),'b');
  assert.equal(result.assignments.get('b'),'b');
  assert.equal(result.assignments.get('a'),'a');
});

test('a very deep header chain, a cycle and clock skew terminate deterministically', () => {
  const rows = Array.from({length:10000},(_,i)=>mail(String(i).padStart(5,'0'),1,'Hi',{
    replyTo:String((i+1)%10000).padStart(5,'0')
  }));
  const {assignments,decisions} = reconstruct(rows);
  assert.equal(new Set(assignments.values()).size,1);
  assert.equal(decisions.get('00000').parentId,null);
  assert.equal(decisions.get('00001').parentId,'00002');
  assert.deepEqual(reconstruct(rows.reverse(),{explain:false}).assignments,assignments);
  const early = {...reply,at:'2025-12-31T00:00:00Z',replyTo:'a'};
  assert.equal(reconstruct([early,first]).assignments.get('c'),'a');
});
