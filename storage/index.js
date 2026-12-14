'use strict';

const { DatabaseSync } = require('node:sqlite');
const { isDeepStrictEqual } = require('node:util');
const { reconstruct, correspondent } = require('../reconstruction.js');

const validId = id => typeof id === 'string' && id.trim() !== '' && !id.includes('\0');
const synthetic = value => typeof value === 'string' && /^[^\s@]+@[^\s@]+\.test$/i.test(value.trim());

function validate(message, number) {
  if (!validId(message?.id)) throw new Error('Record ' + number + ' needs a nonempty string id');
  const fail = reason => { throw new Error('Message ' + message.id + ': ' + reason); };
  const peer = correspondent(message);
  if (!synthetic(message.from) || !synthetic(message.to) || !peer) {
    fail('expected two synthetic .test participants including me@example.test');
  }
  const { at, replyTo, references } = message;
  const iso = /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/;
  // Date.parse alone silently normalizes dates such as February 31.
  if (typeof at !== 'string' || !iso.test(at) || !Number.isFinite(Date.parse(at)) ||
      new Date(at.slice(0, 10)).toISOString().slice(0, 10) !== at.slice(0, 10)) {
    fail('expected an ISO timestamp with a timezone');
  }
  if (typeof message.subject !== 'string' || typeof message.body !== 'string') {
    fail('subject and body must be strings');
  }
  if (replyTo !== undefined && replyTo !== null && !validId(replyTo)) fail('invalid replyTo');
  if (references !== undefined && (!Array.isArray(references) || !references.every(validId))) {
    fail('references must be an array of message ids');
  }
  return peer;
}

class MailStore {
  #db;
  #inspect;

  constructor(filename = ':memory:', { readOnly = false } = {}) {
    this.#db = new DatabaseSync(filename, { readOnly });
    try {
      // Keep the ID index compact and append large, frequently updated evidence
      // records in import order. Cap the suggested page cache at 64 MiB.
      this.#db.exec('PRAGMA busy_timeout = 5000; PRAGMA cache_size = -65536');
      if (!readOnly) this.#db.exec(`
        CREATE TABLE IF NOT EXISTS intellibox_mail (
          id TEXT PRIMARY KEY, peer TEXT NOT NULL, time_ms INTEGER NOT NULL,
          message TEXT NOT NULL, decision TEXT
        ) STRICT;
        CREATE INDEX IF NOT EXISTS intellibox_order ON intellibox_mail(peer, time_ms, id);
      `);
      this.#inspect = this.#db.prepare('SELECT message, decision FROM intellibox_mail WHERE id = ?');
    } catch (error) {
      this.#db.close();
      throw error;
    }
  }

  #transaction(fn, write = true) {
    this.#db.exec(write ? 'BEGIN IMMEDIATE' : 'BEGIN');
    try {
      const result = fn();
      this.#db.exec('COMMIT');
      return result;
    } catch (error) {
      this.#db.exec('ROLLBACK');
      throw error;
    }
  }

  ingest(messages) {
    return this.#transaction(() => {
      const insert = this.#db.prepare(`
        INSERT INTO intellibox_mail(id, peer, time_ms, message)
        VALUES (?, ?, ?, ?) ON CONFLICT(id) DO NOTHING
      `);
      const lookup = this.#db.prepare('SELECT message FROM intellibox_mail WHERE id = ?');
      const peers = new Set();
      let inserted = 0;
      let duplicates = 0;
      for (const message of messages) {
        const peer = validate(message, inserted + duplicates + 1);
        const payload = JSON.stringify(message);
        if (insert.run(message.id, peer, Date.parse(message.at), payload).changes) {
          peers.add(peer);
          inserted++;
        } else {
          const previous = lookup.get(message.id).message;
          if (previous !== payload && !isDeepStrictEqual(JSON.parse(previous), JSON.parse(payload))) {
            throw new Error('Conflicting content for existing id ' + message.id);
          }
          duplicates++;
        }
      }
      const { checked } = this.#reconcile(peers, true);
      return { inserted, duplicates, partitions: peers.size, recomputed: checked };
    });
  }

  inspect(id) {
    const row = this.#inspect.get(id);
    return row ? { message: JSON.parse(row.message), decision: JSON.parse(row.decision) } : null;
  }

  *decisions() {
    const all = this.#db.prepare('SELECT decision FROM intellibox_mail ORDER BY id');
    for (const row of all.iterate()) yield JSON.parse(row.decision);
  }

  // Late arrivals can alter a whole conversation, including previously unresolved
  // links. Recompute each affected peer once, with the same ordering on every run.
  #reconcile(peers, write) {
    const load = this.#db.prepare(`
      SELECT message, decision FROM intellibox_mail WHERE peer = ? ORDER BY time_ms, id
    `);
    const update = write && this.#db.prepare('UPDATE intellibox_mail SET decision = ? WHERE id = ?');
    let checked = 0;
    let mismatches = 0;
    let firstMismatch = null;
    for (const peer of peers) {
      const rows = load.all(peer);
      const messages = rows.map(row => JSON.parse(row.message));
      const { assignments, decisions } = reconstruct(messages, { explain: true });
      for (const [i, message] of messages.entries()) {
        const { id } = message;
        const decision = decisions.get(id);
        if (!decision || !assignments.has(id) || assignments.get(id) !== decision.rootId) {
          throw new Error('Incomplete reconstruction for id ' + id);
        }
        const expected = JSON.stringify(decision);
        if (rows[i].decision !== expected) {
          firstMismatch ??= id;
          mismatches++;
          if (write) update.run(expected, id);
        }
        checked++;
      }
    }
    return { checked, mismatches, firstMismatch };
  }

  #peers() {
    return this.#db.prepare('SELECT DISTINCT peer FROM intellibox_mail ORDER BY peer').all().map(row => row.peer);
  }

  verify() {
    return this.#transaction(() => {
      const report = this.#reconcile(this.#peers(), false);
      return { valid: report.mismatches === 0, ...report };
    }, false);
  }

  rebuild() {
    return this.#transaction(() => {
      const { checked, mismatches } = this.#reconcile(this.#peers(), true);
      return { recomputed: checked, corrected: mismatches };
    });
  }

  close() {
    this.#db.close();
  }
}

module.exports = { MailStore };
