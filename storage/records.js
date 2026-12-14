'use strict';

const { openSync, readFileSync, readSync, closeSync } = require('node:fs');

function parse(text, location) {
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error('Invalid JSON at ' + location + ': ' + error.message);
  }
}

// Feed the synchronous SQLite transaction without buffering an entire JSONL file.
function* readMessages(filename) {
  const decoder = new TextDecoder('utf-8', { fatal: true });
  if (/\.json$/i.test(filename)) {
    const data = parse(decoder.decode(readFileSync(filename)), filename);
    if (!Array.isArray(data)) throw new Error('Expected a JSON array in ' + filename);
    yield* data;
    return;
  }

  const fd = filename === '-' ? 0 : openSync(filename, 'r');
  try {
    const buffer = Buffer.alloc(64 * 1024);
    let tail = '';
    let line = 0;
    for (;;) {
      const n = readSync(fd, buffer, 0, buffer.length, null);
      const chunk = tail + decoder.decode(buffer.subarray(0, n), { stream: n > 0 });
      const lines = chunk.split('\n');
      if (n) tail = lines.pop();
      for (const row of lines) {
        line++;
        if (row.trim()) yield parse(row, filename + ':' + line);
      }
      if (!n) break;
    }
  } finally {
    if (filename !== '-') closeSync(fd);
  }
}

module.exports = { readMessages };
