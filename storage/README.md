# Replaying a mailbox in SQLite

Use Node.js 22.13 or later from the repository root. The commands use Node's built-in SQLite module, which may print an experimental warning to standard error. They need no package install, network connection or mailbox credentials.

## Try the two quotes

```sh
node storage/cli.js ingest mailbox.sqlite storage/quotes.json
node storage/cli.js inspect mailbox.sqlite approval
node storage/cli.js ingest mailbox.sqlite storage/quotes.json
node storage/cli.js verify mailbox.sqlite
node storage/cli.js export mailbox.sqlite
```

The [example](quotes.json) delivers the reply first. Both offers have the same subject. Inspecting `approval` shows why the engine picks `offer-a` (Q-104) over the more recent `offer-b` (Q-205). The second import should count three duplicates and recompute zero messages. Export emits one decision per line in ID order, including the chosen root, parent, score, evidence and competing candidates.

## Try a larger mailbox

In a UTF-8 shell, use a separate database for each generator seed.

```sh
node bench/generate.js --messages 10000 --seed 42 | node storage/cli.js ingest generated.sqlite -
node storage/cli.js verify generated.sqlite
node storage/cli.js rebuild generated.sqlite
```

Use `-` for JSON Lines from standard input, a `.jsonl` filename for streamed UTF-8 records, or a `.json` filename for an array loaded into memory. A message needs a nonempty string `id`, `at` in ISO format with a timezone, string `subject` and `body`, and two fictional `.test` addresses in `from` and `to`. One participant must be `me@example.test`. A string `replyTo` points to a parent. Use `null` for an explicit new conversation or omit the field when the header is missing. Optional `references` lists message IDs.

## What the store guarantees

- One transaction covers a whole import and its reconstruction. A malformed record or changed content under an existing ID rolls back the batch. Replaying an identical record is harmless, including after a restart.
- Each changed correspondent is reconstructed once per import. A late parent can change older assignments. The store writes changed decisions and leaves unrelated conversations alone. Plan memory for the largest correspondent's history and the set of changed correspondents. Prefer batches over one import per message.
- `verify` compares each persisted decision against a fresh run from the stored messages. It reports the first discrepancy and exits with a nonzero status on failure. `rebuild` reruns every partition and replaces stale decisions atomically. This checks consistency. Use the separate benchmark to measure accuracy against ground truth.

## CommonJS API

```js
const { MailStore } = require('./storage');
const store = new MailStore('mailbox.sqlite');
try {
  const result = store.ingest(require('./storage/quotes.json'));
  console.log(result, store.inspect('approval'));
  for (const decision of store.decisions()) console.log(decision.id, decision.rootId);
  console.log(store.verify());
} finally {
  store.close();
}
```

The API is synchronous. Omit the filename for an in-memory store. Pass `{ readOnly: true }` as the second constructor argument for an existing read-only database. Run `node --test tests/storage.test.js` to check persistence, rollback, replay and repair.
