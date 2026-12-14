'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {build} = require('../graph');
require('../engine');
require('../data');
require('../workspace');

function thread(id,email,...rows) {
  return {id,email,name:'Casey Parker',folder:'inbox',
    messages:rows.map(([subject,body],i)=>({
      id:id+'-'+i,subject,body,at:'2026-12-01T10:00:00Z'
    }))
  };
}
const a = 'one@example.test', b = 'two@example.test';

test('distinct messages drive the minimum, with a separate edge for every contact', () => {
  const first = thread('a',a,['Print proof','Print print print']);
  const second = thread('b',b,['Printing','Done']);
  assert.equal(build([first,first]).topics.length,0);
  const graph = build([first,second,second]);
  assert.equal(graph.people.length,2);
  assert.equal(graph.messageCount,2);
  assert.equal(graph.topics.length,1);
  const topic = graph.topics[0];
  assert.equal(topic.personCount,2);
  assert.equal(topic.subjectHits,2);
  assert.equal(topic.bodyHits,1);
  assert.equal(topic.points,12);
  assert.equal(topic.score,40);
  assert.deepEqual(topic.terms,['print','printing','proof']);
  assert.deepEqual(topic.threadIds,['a','b']);
  assert.equal(graph.edges.length,2);
  assert.ok(graph.edges.every(e=>e.topicId===topic.id && e.messageCount===1));
  assert.equal(build([first,second],{minCount:3}).edges.length,0);
  assert.equal(build([first],{minCount:1}).topics[0].id,topic.id);
  assert.throws(()=>build([],{minCount:0}),RangeError);
});

test('the same number of messages has more weight across independent threads', () => {
  const pair = ['Delivery','Shipping'];
  const g = build([thread('a',a,pair,pair),thread('b',b,pair),thread('c',b,pair)]);
  assert.equal(g.edges[0].personId,'person:'+b);
  assert.ok(g.edges[0].score > g.edges[1].score);
  assert.equal(g.people[0].email,b);
  assert.deepEqual(g.edges[0].threadIds,['b','c']);
  assert.equal(g.edges[1].threadCount,1);
});

test('unknown phrases and business codes form stable clusters outside the vocabulary', () => {
  const first = thread('x',a,['Velvet Canyon','Q-103']);
  const second = thread('y',b,['Re: velvet canyon','q-103']);
  const graph = build([first,second]);
  assert.deepEqual(graph.topics.map(t=>t.label),['Velvet canyon','Q-103']);
  assert.equal(graph.edges.length,4);
  assert.deepEqual(graph,build([second,first]));
  const repeated = build([thread('x',a,['','Orion'],['','orion'])]);
  assert.deepEqual(repeated.topics.map(t=>t.label),['Orion']);
  const standalone = build([thread('x',a,['Velvet canyon',''])],{minCount:1});
  assert.deepEqual(standalone.topics.map(t=>t.label),['Velvet canyon']);
});

test('quoted history, signatures and bulk messages cannot create new topic hits', () => {
  const raw = thread('a',a,['','Hello\n> Q-203 payment'],['','Thanks\n\nCasey'],
    ['','Done\nOn Sunday Ari wrote:\nQ-203 payment'],['','Okay\n-- \nQ-203 payment'],
    ['','Done\n\nCasey'],['','Got it\n----- Forwarded message -----\nQ-203 payment']);
  const noise = thread('noise',b,['Payment','Q-203'],['Payment','Q-203']);
  for (const folder of ['promotions','spam']) {
    const graph = build([raw,{...noise,folder}]);
    assert.equal(graph.topics.length,0);
    assert.equal(graph.people.length,1);
    assert.equal(graph.people[0].email,a);
    assert.equal(graph.threadCount,1);
    assert.equal(graph.messageCount,6);
  }
});

test('demo graph has traceable edges and ignores mailbox order and promotion display settings', () => {
  const now = Date.UTC(2026,11,1);
  const db = Mailbox.fresh(now);
  const all = Mailbox.derive(db,now).all;
  const graph = build(all);
  assert.deepEqual(graph,build(all.slice().reverse().map(t=>({...t,messages:t.messages.slice().reverse()}))));
  db.settings.promoFilter = false;
  assert.deepEqual(graph,build(Mailbox.derive(db,now).all));
  assert.ok(graph.topics.some(t=>t.personCount>=3 && t.label==='Print production'));
  const byId = new Map(all.map(t=>[t.id,t]));
  for (const edge of graph.edges) {
    assert.ok(graph.people.some(p=>p.id===edge.personId));
    assert.ok(graph.topics.some(t=>t.id===edge.topicId));
    const sources = new Set(edge.threadIds.flatMap(id=>byId.get(id).messages.map(m=>m.id)));
    assert.ok(edge.messageIds.every(id=>sources.has(id)));
    assert.equal(edge.messageIds.length,edge.messageCount);
    assert.ok(edge.score>=0 && edge.score<=100);
  }
  assert.ok(graph.edges.every((edge,i)=>!i || graph.edges[i-1].score>=edge.score));
  assert.deepEqual(build([]),{people:[],topics:[],edges:[],related:[],threadCount:0,messageCount:0});
});

test('topics recur together in at least two messages and use distinct-message overlap', () => {
  const x = thread('x',a,['Velvet Canyon pricing','Print print'], ['Pricing','Print']);
  const y = thread('y',b,['Velvet Canyon invoice','Pricing']);
  const graph = build([x,y]);
  const link = graph.related.find(r=>[r.from,r.to].includes('topic:print production'));
  assert.equal(link.shared,2);
  assert.equal(link.union,3);
  assert.equal(link.score,67);
  assert.deepEqual(link.messageIds,['x-0','x-1']);
  assert.ok(graph.topics.some(t=>t.label==='Velvet canyon'));
  assert.ok(graph.related.every(r=>r.shared>=2));
  assert.deepEqual(graph,build([y,x]));
});
