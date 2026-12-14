'use strict';

// Count each unordered pair exactly once when its second member arrives.
// Counting intersections of true and predicted clusters avoids a quadratic scan.
function increment(map, key) {
  const previous = map.get(key) || 0;
  map.set(key, previous + 1);
  return previous;
}

function counts(truth, predicted, exclude) {
  const expected = new Map();
  const found = new Map();
  const intersections = new Map();
  let truePairs = 0, predictedPairs = 0, correctPairs = 0;
  for (const [id, actual] of truth) {
    if (exclude?.has(id)) continue;
    const group = predicted.get(id);
    if (group == null) throw new Error('Missing assignment for ' + id);
    truePairs += increment(expected, actual);
    predictedPairs += increment(found, group);
    if (!intersections.has(actual)) intersections.set(actual, new Map());
    correctPairs += increment(intersections.get(actual), group);
  }
  return { truePairs, predictedPairs, correctPairs };
}

function score(truth, predicted, focus = null) {
  if (predicted.size !== truth.size) throw new Error('Assignments must cover exactly the unique messages');
  const totals = counts(truth, predicted);
  if (focus) {
    // Keep any pair touching the focus set, even false merges with outside threads.
    const outside = counts(truth, predicted, focus);
    for (const key of Object.keys(totals)) totals[key] -= outside[key];
  }
  return totals;
}

function metrics({ truePairs, predictedPairs, correctPairs }) {
  const ratio = n => n > 0 ? correctPairs / n : null;
  return {
    truePairs, predictedPairs, correctPairs,
    falseMerges: predictedPairs - correctPairs,
    falseSplits: truePairs - correctPairs,
    precision: ratio(predictedPairs),
    recall: ratio(truePairs),
    f1: ratio((truePairs + predictedPairs) / 2),
  };
}

// A single counterexample per direction lets a reviewer trace scoring mistakes
// in the exported fixture without enumerating entire clusters.
function examples(truth, predicted) {
  const firstTrue = new Map(), firstPredicted = new Map();
  const result = {};
  for (const [id, actual] of truth) {
    const group = predicted.get(id);
    if (!firstTrue.has(actual)) firstTrue.set(actual, id);
    if (!firstPredicted.has(group)) firstPredicted.set(group, id);
    const sibling = firstTrue.get(actual);
    const neighbor = firstPredicted.get(group);
    if (predicted.get(sibling) !== group) result.falseSplit ??= [sibling, id];
    if (truth.get(neighbor) !== actual) result.falseMerge ??= [neighbor, id];
    if (result.falseSplit && result.falseMerge) break;
  }
  return result;
}

// Internal root names may differ. Require a bijection between the two partitions.
function assertSameGrouping(first, second) {
  if (first.size !== second.size) throw new Error('Replay changed unique message count');
  const forward = new Map(), reverse = new Map();
  for (const [id, left] of first) {
    const right = second.get(id);
    if (right == null || (forward.has(left) && forward.get(left) !== right) ||
        (reverse.has(right) && reverse.get(right) !== left)) {
      throw new Error('Replay changed grouping at ' + id);
    }
    forward.set(left, right);
    reverse.set(right, left);
  }
}

// Comparison for generated mail only. Every real parent predates its child and
// belongs to the same correspondent. Mirrors the old replyTo/subject fallback.
function baseline(messages) {
  const bySubject = new Map(), assignments = new Map();
  const timeOrder = [...messages].sort((a, b) => a.at.localeCompare(b.at));
  for (const m of timeOrder) {
    if (assignments.has(m.id)) continue;
    const email = m.from === 'me@example.test' ? m.to : m.from;
    const topic = m.subject.replace(/^(?:\s*(?:re|fw|fwd):\s*)+/i, '').trim().toLowerCase();
    const key = email + '\n' + topic;
    const prior = m.replyTo === null ? null : assignments.get(m.replyTo) || bySubject.get(key);
    assignments.set(m.id, prior || m.id);
    bySubject.set(key, assignments.get(m.id));
  }
  return assignments;
}

module.exports = { score, metrics, examples, assertSameGrouping, baseline };
