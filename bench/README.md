# Measuring conversation reconstruction

Run from the repository root with Node.js 22.13 or later. The commands require no network, packages, accounts or mail files.

```sh
node --test tests/benchmark.test.js
node bench/run.js --messages 10000 --seed 42 --replays 2
node bench/run.js --messages 100000 --seed 157 --batch 0
node bench/run.js --messages 1000000 --seed 157 --replays 4
```

## Reproduce the recorded measurements

The [latest in-memory report](million-final.json) and [disk replay](replay-final.json) used engine revision `d754d39`. The latter checks the first 100,000 original messages on disk. A benchmark can take several minutes. Allow a few gigabytes of free space on the temporary drive for the disk test.

```sh
node --max-old-space-size=4096 bench/run.js --messages 1000000 --seed 9163 --batch 0 --replays 4
node bench/persist.js --messages 100000 --seed 9163
node bench/trace.js bench/million-final.json
```

An earlier [in-memory report](million.json) and [SQLite report](million-sqlite.json) cover the same million-message corpus at revision `2048a37`, before the identifier retention fix. The disk test verified all one million decisions after reopening the database, with no mismatches. The stored assignments gave identical pair counts to the in-memory reconstruction.

```sh
node --max-old-space-size=4096 bench/run.js --messages 1000000 --seed 731 --batch 0 --replays 4
node bench/persist.js --messages 1000000 --seed 731
node bench/trace.js bench/million.json
```

The disk test imports each shuffled group of 10,000 unique messages in two transactions so that later deliveries can revise earlier decisions. It scores stored assignments against the original labels, closes the database, opens it read-only and verifies every saved decision against a fresh reconstruction. It removes its own temporary database on completion. Ingestion time includes graph reconstruction and transactional writes. Verification and end-to-end time are reported separately.

The trace regenerates counterexamples from the selected report. For each pair, compare its expected labels, assigned roots and supporting evidence. Follow the parent paths until they diverge or meet. The recorded run includes a false split on a reply with no unique identifier and a false merge on a reused subject. Only synthetic messages are generated.

The runner writes a JSON report. Use one seed during development and reserve fresh seeds for final evaluation. Record the command, Git revision and runtime when comparing results. After inspecting an evaluation seed, use another one for future held-out measurements.

## Workload

Each full group contains 100 original messages belonging to one fictional contact, split across five threads of varying lengths. Two negotiations overlap in time with identical initial subjects. Across a million originals that gives 50,000 threads and 10,000 such pairs. The sender and recipient are always the mailbox owner and one correspondent.

The generator first constructs conversations and records their true memberships in a separate map. It then removes or breaks the reply ID on 30 of the 100 originals and adds five exact duplicate deliveries. Some messages retain references. Natural clues include quoted lines, business codes, changed subjects and occasional forwarding prefixes. Codes can be absent or reused. Some conversations resume months later. The generator shuffles the input and passes only the deliveries to the engine.

For an independent JSON Lines input file, use a UTF-8 shell such as PowerShell 7 or Bash. Each line contains a delivery without the answer key.

```sh
node bench/generate.js --messages 1000 --seed 42 > mailbox.jsonl
```

## Interpreting results

- **Baseline** reconstructs the previous two-party rule for generated mail. It prefers a valid reply ID, then the most recent matching correspondent and normalized subject, unless the message explicitly starts a thread.
- **Precision** is the fraction of pairs grouped together that truly belong together. False merges reduce it. **Recall** is the fraction of all true pairs recovered. False splits reduce it. **F1** is their harmonic mean. A missing denominator yields `null`.
- **Overall** scores every unique message. **Overlap** and **damaged** count pairs where at least one message belongs to the relevant subset, including wrong links to messages outside that subset. These are intersecting views. The runner sums pair counts before dividing and computes them from cluster sizes without listing all pairs.
- Missing assignments, incorrect duplicate totals or a changed grouping on any replay cause a nonzero exit. An unresolved message must have its own singleton assignment. A replay is another full reconstruction after reshuffling the deliveries. The comparison ignores arbitrary root names and detects any change in membership.
- **examplePairs** lists the original message IDs of one false merge and one false split when present. Export the same seed and message count to inspect these records.
- **Timing** reports the first reconstruction of each partition summed across the run. Total runtime includes generation, baseline, scoring and any requested replays. Peak resident memory covers the whole benchmark process, including the answer key. These measurements exclude database storage and browser rendering.

## Scale and limits

By default, each partition contains up to 10,000 original messages from disjoint correspondents. No thread or true pair spans partitions. This bounds memory for the million-message workload and deliberately excludes cross-partition comparisons. Use `--batch 0` for one in-memory reconstruction, or any positive multiple of 100 for a different partition size. `--replays 4` tests five arrival orders including the initial one. Defaults are 10,000 messages, seed 42 and no additional replays.

The synthetic workload measures two-party conversations with a limited phrase vocabulary. It cannot establish accuracy for real mail, multi-party discussions or arbitrary message formats. The benchmark exercises full reconstruction. Testing the persistent import path and recovery from partial writes requires separate storage tests.
