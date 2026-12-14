# IntelliBox

IntelliBox reconstructs two-party email conversations when reply headers go missing. It runs offline on fictional mail and shows the evidence behind each link.

A buyer receives two messages titled **Revised quote**. One asks about Q-104 and the next about Q-205. The buyer approves Q-104 without a reply header. A most-recent-subject rule closes the wrong conversation. IntelliBox checks both candidates, links the approval to Q-104 and keeps Q-205 waiting. Remove the identifier and the engine leaves the decision open.

## Try it locally

Open [index.html](index.html) in Chrome and select **Thread lab**. Change the buyer’s reply, remove the header, quote the other message or delay delivery by six months. The diagram, evidence and waiting state update from the engine. In the inbox, **Why grouped** shows the evidence for each message.

![The Thread lab compares two matching offers and explains the winning quote ID](docs/thread-lab.png)

## Explore the conversation graph

Open **Workspace → Conversation graph** or choose **More options → View contact in graph** from an eligible conversation. Start with a topic to see the people discussing it. Select a branch to inspect its matching terms, scores and sources. Focus on that person to turn the tree around. Each branch previews its two newest conversations. The detail panel lists all sources.

![A topic branches into people and the original conversations](docs/conversation-graph.png)

- **Minimum mentions** filters topics by distinct messages across the mailbox. The default is two. The [graph builder](graph.js) recognizes explicit business IDs, groups related terms with a small vocabulary, and discovers recurring words and phrases. It skips filtered mail and ignores recognizable quoted history and signatures.
- **Relevance and link strength** use 2 points per message, 3 per distinct conversation and 1 per matching subject. Each field counts at most once per message per topic. A person's own total has no subject bonus. The displayed score is the nearest integer to `100 × points / (points + 18)`. It measures recurrence and breadth. It does not predict a reply.
- **Topic overlap** compares sets of messages. Two topics need at least two shared messages. The percentage is their intersection divided by their union. Select any of the three strongest overlaps to explore it.
- **Export JSON** downloads the filtered graph locally, including contact addresses, terms, source IDs and scores. The view runs on the current browser mailbox only. It leaves threads unchanged and rebuilds when reopened.

## Run the engine without a browser

Use Node.js 22.13 or later. No package installation is needed for the engine, SQLite tools, benchmarks or Node tests. Node may print an experimental warning for its built-in SQLite module.

```sh
node storage/cli.js ingest demo.sqlite storage/quotes.json
node storage/cli.js inspect demo.sqlite approval
node storage/cli.js verify demo.sqlite
node bench/run.js --messages 10000 --seed 42 --replays 2
node --test tests/*.test.js
```

Run the first command again to check that duplicate deliveries cause no additional writes. The [SQLite guide](storage/README.md) covers incremental imports, JSON Lines, verification, evidence export and repair. Use synthetic records with two fictional `.test` participants, including `me@example.test`.

## How reconstruction works

1. **Separate correspondents.** Normalize addresses and subjects. Collapse repeat deliveries by message ID. An explicit `replyTo: null` starts a new conversation. Omitting the field allows inference.
2. **Resolve the header graph.** Prefer a valid parent, then the nearest known reference. Traverse iteratively to handle long chains, clock skew and cycles. Break cycles at a deterministic message. An otherwise disconnected chain can inherit a consistent business ID or earlier reference from later replies.
3. **Find alternatives.** Maintain indexes for normalized subjects, identifiers, quoted lines and missing parent IDs. Each posting retains up to 16 distinct conversation roots so repeated messages in one thread cannot crowd out all competing threads.
4. **Score and explain.** Weigh headers, exact quotations, identifiers, subject, direction and elapsed time. A match needs 40 points and a lead of at least 15. A strong direct header takes precedence, even if other evidence disagrees. Scores are rule weights, not probabilities. Weak or ambiguous matches remain separate.
5. **Reconcile late deliveries.** The [store](storage/index.js) reruns affected correspondents, compares new assignments with stored decisions and saves changes atomically. Other correspondents stay untouched. Conflicting payloads for one ID roll back the import. The in-memory API instead excludes disputed IDs and reports a conflict count.

[reconstruction.js](reconstruction.js) is the same JavaScript module in Chrome and Node, with TypeScript checking via JSDoc. [engine.js](engine.js) adds inbox folders, reply state and response history. The small browser demo uses local storage. The CLI maintains a separate SQLite database.

## Evaluation

The [latest recorded run](bench/million-final.json) used one million unique synthetic messages, 50,000 duplicate deliveries, 50,000 conversations and 10,000 pairs of overlapping negotiations. The generator removed or broke 300,000 reply headers. All five arrival orders produced equivalent conversation memberships.

| Reconstruction method | Pairwise precision | Pairwise recall |
| --- | ---: | ---: |
| Original subject fallback on this workload | 57.64% | 78.65% |
| Indexed engine, all messages | 99.91% | 97.59% |
| Indexed engine, pairs involving overlapping negotiations | 99.84% | 96.37% |
| Indexed engine, pairs involving damaged headers | 99.85% | 96.03% |

The first full in-memory reconstruction took 10.41 seconds on a Windows x64 host with Node.js 22.22.2. The complete benchmark process peaked at 1,587 MiB, including the generator, answer key and scoring. These figures exclude SQLite and browser rendering. A [separate disk replay](bench/replay-final.json) checked all 100,000 stored decisions after reopening the database. Reproduce the workload or inspect actual errors with the [benchmark guide](bench/README.md).

```sh
node --max-old-space-size=4096 bench/run.js --messages 1000000 --seed 9163 --batch 0 --replays 4
node bench/trace.js bench/million-final.json
```

The generator uses five conversations per fictional contact and a small vocabulary. High scores on this distribution do not predict real mailbox accuracy. The [trace](bench/trace.js) shows how a generic reply can split a conversation or a reused subject can merge unrelated messages. The largest single correspondent still determines the cost of an incremental update. Multi-party mail, MIME parsing and synchronization with real accounts are outside this prototype.

## Development

The optional checks require the pinned development packages. The browser test uses installed Chrome or an executable supplied via `CHROME_PATH`.

```sh
npm ci
npm run typecheck
npm run test:browser
```

The browser tests check the inbox, explanation dialog, lab controls, graph navigation, JSON export and narrow-screen layout. The Node tests also cover deterministic replay, graph scoring, malformed cycles, a 10,000-message chain, rollback and consistency after reopening a database.
