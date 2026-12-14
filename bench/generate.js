'use strict';

const { parseArgs } = require('node:util');
const { once } = require('node:events');

const ME = 'me@example.test';
const PER_CONTACT = 100;
const DAY = 86400000;
const topics = ['Revised quote', 'Revised quote', 'Production dates', 'Packing list', 'Freight options'];
const updates = ['Feedback requested', 'Next steps', 'Approval', 'Details attached'];
const phrases = [
  'Can we move delivery to next Friday?', 'The details look good to me.',
  'I will send you the revised copy on Monday.', 'Please confirm the new quantity.',
  'Could you check the terms one more time?', 'We still need the final dimensions.',
  'Approved. Please proceed.', 'Can you send a revised price?',
  'We need another day to review this.', 'Is the new delivery window still available?',
];

// A 32-bit permutation makes message IDs unique without exposing thread prefixes.
function mix(x) {
  x = Math.imul(x ^ (x >>> 16), 0x7feb352d);
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b);
  return (x ^ (x >>> 16)) >>> 0;
}

function random(seed) {
  return () => {
    seed = (seed + 0x9e3779b9) >>> 0;
    return mix(seed) / 0x100000000;
  };
}

function shuffle(values, seed) {
  const rand = random(seed);
  for (let i = values.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [values[i], values[j]] = [values[j], values[i]];
  }
  return values;
}

// Each contact has an independent random stream. Changing the partition size
// leaves message contents, IDs and truth unchanged, apart from delivery order.
function generate(count, seed, firstContact = 0) {
  const messages = [], truth = new Map(), overlap = new Set(), damaged = new Set();
  let threads = 0, overlappingPairs = 0;
  for (let offset = 0; offset < count; offset += PER_CONTACT) {
    const size = Math.min(PER_CONTACT, count - offset);
    const contact = firstContact + offset / PER_CONTACT;
    const key = mix(seed ^ contact);
    const rand = random(key);
    const int = n => Math.floor(rand() * n);
    const pick = list => list[int(list.length)];
    const address = 'customer' + contact + '@example.test';
    const startDay = Date.UTC(2023, 0, 1) + int(365) * DAY;
    const variance = int(13) - 6, skew = int(15) - 7;
    const lengths = [20 + variance, 20 - variance, 20 + skew, 20 - skew, 20];
    const rows = [], replies = [];
    const initialCode = int(80000) + 10000;
    for (let lane = 0; lane < lengths.length && rows.length < size; lane++) {
      const length = Math.min(lengths[lane], size - rows.length);
      const label = contact + ':' + lane;
      const subject = topics[lane];
      // Some conversations have no business ID, and some recycle an old one.
      const code = lane === 4 && rand() < 0.25 ? '' :
        'Q-' + (initialCode + (lane === 3 && rand() < 0.2 ? 2 : lane));
      let time = startDay + (lane < 2 ? 0 : lane * 12 * DAY) + int(3600000);
      let outgoing = rand() < 0.5;
      const chain = [];
      threads++;
      if (lane === 1) overlappingPairs++;
      for (let i = 0; i < length; i++) {
        const parent = chain.at(-1);
        if (parent) {
          time += (15 + int(2400)) * 60000;
          if (i === length - 1 && rand() < 0.35) time += (60 + int(90)) * DAY;
          if (rand() < 0.8) outgoing = !outgoing;
        }
        const id = 'm-' + mix(seed ^ (contact * PER_CONTACT + rows.length)).toString(16);
        const prefix = !parent ? '' : rand() < 0.1 ? 'Fwd: ' : 'Re: ';
        const own = (code && (!parent || rand() < 0.55) ? code + ' — ' : '') + pick(phrases);
        const quoted = parent && (prefix === 'Fwd: ' || rand() < 0.38);
        const row = {
          id, at: new Date(time).toISOString(),
          from: outgoing ? ME : address, to: outgoing ? address : ME,
          subject: prefix + (parent && rand() < 0.15 ? pick(updates) : subject),
          body: own + (quoted ? '\n\n> ' + parent.body.split('\n', 1)[0] : ''),
          replyTo: parent?.id ?? null,
        };
        if (parent) {
          if (rand() < 0.4) row.references = [chain[0].id, parent.id].filter((id, j, a) => a.indexOf(id) === j);
          replies.push(row);
        }
        chain.push(row);
        rows.push(row);
        truth.set(id, label);
        if (lane < 2 && size > lengths[0]) overlap.add(id);
      }
    }

    // Corruption happens after the independent history and labels are fixed.
    for (const row of shuffle(replies, mix(key + 1)).slice(0, Math.round(size * 0.30))) {
      if (rand() < 0.5) delete row.replyTo;
      else row.replyTo = 'missing-' + int(10000000);
      damaged.add(row.id);
    }
    messages.push(...rows);
    for (const row of shuffle(rows, mix(key + 2)).slice(0, Math.floor(size / 20))) {
      messages.push({ ...row });
    }
  }
  shuffle(messages, mix(seed + firstContact));
  return { messages, truth, overlap, damaged, threads, overlappingPairs };
}

function options(benchmark = false) {
  const defaults = { messages: 10000, seed: 42 };
  if (benchmark) Object.assign(defaults, { batch: 10000, replays: 0 });
  const { values } = parseArgs({
    options: Object.fromEntries(Object.keys(defaults).map(k => [k, { type: 'string' }])),
  });
  for (const [key, value] of Object.entries(values)) {
    if (!/^\d+$/.test(value) || Number(value) > 0xffffffff) throw new Error('Invalid --' + key);
    defaults[key] = Number(value);
  }
  if (defaults.messages < 1 || defaults.messages > 10000000) throw new Error('Supply 1–10000000 messages');
  if (benchmark && defaults.batch % PER_CONTACT !== 0) throw new Error('--batch must be a multiple of 100');
  return defaults;
}

async function exportMessages() {
  const { messages, seed } = options();
  for (let i = 0; i < messages; i += 10000) {
    const data = generate(Math.min(10000, messages - i), seed, i / PER_CONTACT);
    const lines = data.messages.map(m => JSON.stringify(m)).join('\n') + '\n';
    if (!process.stdout.write(lines)) await once(process.stdout, 'drain');
  }
}

if (require.main === module) {
  exportMessages().catch(error => { console.error(error.message); process.exitCode = 1; });
}

module.exports = { generate, shuffle, options, PER_CONTACT };
