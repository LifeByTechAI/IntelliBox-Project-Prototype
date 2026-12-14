'use strict';

const { once } = require('node:events');
const { existsSync } = require('node:fs');
const { MailStore } = require('./index.js');
const { readMessages } = require('./records.js');

const usage = [
  'Usage: node storage/cli.js <command> <database> [argument]',
  '  ingest  mail.sqlite messages.jsonl   Import JSONL, a .json array or - for JSONL on stdin',
  '  inspect mail.sqlite <message-id>     Show one message and the evidence behind its assignment',
  '  export  mail.sqlite                  Stream all decisions as JSONL in message ID order',
  '  verify  mail.sqlite                  Compare saved decisions with a fresh reconstruction',
  '  rebuild mail.sqlite                  Recompute all decisions and repair any differences'
].join('\n');

async function run(args) {
  const [command, filename, arg] = args;
  if (command === '--help' || command === '-h') return console.log(usage);
  const takesArgument = command === 'ingest' || command === 'inspect';
  if ((!takesArgument && !['export', 'verify', 'rebuild'].includes(command)) ||
      !filename || args.length !== (takesArgument ? 3 : 2)) {
    throw new Error(usage);
  }
  if (command !== 'ingest' && !existsSync(filename)) throw new Error('Database not found: ' + filename);
  const store = new MailStore(filename, { readOnly: !['ingest', 'rebuild'].includes(command) });
  try {
    if (command === 'export') {
      for (const decision of store.decisions()) {
        if (!process.stdout.write(JSON.stringify(decision) + '\n')) await once(process.stdout, 'drain');
      }
      return;
    }
    let result;
    if (command === 'ingest') result = store.ingest(readMessages(arg));
    if (command === 'inspect') {
      result = store.inspect(arg);
      if (!result) throw new Error('Unknown message id: ' + arg);
    }
    if (command === 'verify') {
      result = store.verify();
      if (!result.valid) process.exitCode = 1;
    }
    if (command === 'rebuild') result = store.rebuild();
    console.log(JSON.stringify(result, null, 2));
  } finally {
    store.close();
  }
}

run(process.argv.slice(2)).catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
