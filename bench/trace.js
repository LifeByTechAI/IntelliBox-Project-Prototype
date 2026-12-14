'use strict';

const { generate, PER_CONTACT } = require('./generate');
const { reconstruct } = require('../reconstruction');

// Regenerate only small partitions. The trace shows the human-readable evidence
// for the first counterexamples from a saved run without shipping a mailbox.
function trace(report) {
  const {messages,seed} = report.input;
  const pending = new Map(Object.entries(report.examplePairs));
  const traces = {};
  for (let offset = 0; pending.size && offset < messages; offset += 10000) {
    const data = generate(Math.min(messages-offset,10000),seed,offset/PER_CONTACT);
    for (const [kind,ids] of pending) {
      if (!ids.every(id=>data.truth.has(id))) continue;
      const {accepted,decisions} = reconstruct(data.messages);
      const seen = new Set();
      const paths = ids.map(id=>{
        const path = [];
        let current = id;
        while (current) {
          path.push(current);
          if (seen.has(current)) break;
          seen.add(current);
          current = decisions.get(current).parentId;
        }
        return path;
      });
      const records = [...seen].map(id=>({
        message:accepted.get(id), expectedThread:data.truth.get(id), decision:decisions.get(id)
      }));
      traces[kind] = {ids,paths,records};
      pending.delete(kind);
    }
  }
  if (pending.size) throw Error('Could not reproduce example IDs with this version of the generator');
  return traces;
}

if (require.main === module) {
  const path = process.argv[2] || require.resolve('./million-final.json');
  console.log(JSON.stringify(trace(JSON.parse(require('node:fs').readFileSync(path,'utf8'))),null,2));
}

module.exports = { trace };
