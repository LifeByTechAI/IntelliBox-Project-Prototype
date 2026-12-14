// Local, two-party mailbox. A message's category is optional source metadata.
// No I/O or learned model. analyze() never modifies the supplied messages.
(() => {
  'use strict';

  const ME = 'me@example.test';
  const DAY = 86400000;
  const address = value => String(value || '').trim().toLowerCase();
  const cleanSubject = value => String(value || '')
    .replace(/^(?:\s*(?:re|fw|fwd)(?:\[\d+\])?\s*:\s*)+/i, '')
    .trim().replace(/\s+/g, ' ');

  function prepare(messages, now) {
    const byId = new Map();
    for (const message of messages) {
      const at = Date.parse(message?.at);
      if (!message?.id || byId.has(message.id) || !Number.isFinite(at) || at > now) continue;
      const from = address(message.from);
      const to = address(message.to);
      if (!from || !to || (from === ME) === (to === ME)) continue;
      const outgoing = from === ME;
      const email = outgoing ? to : from;
      const subject = cleanSubject(message.subject);
      const row = { message, at, outgoing, email, subject };
      row.root = row;
      byId.set(message.id, row);
    }
    return byId;
  }

  // Path compression keeps long reply chains iterative, even for cyclic links.
  function rootOf(row) {
    while (row.root !== row) {
      row.root = row.root.root;
      row = row.root;
    }
    return row;
  }

  function conversations(byId) {
    const rows = [...byId.values()].sort((a, b) => a.at - b.at);
    const bySubject = new Map();
    const names = new Map();
    for (const row of rows) {
      const { message, email, subject, outgoing } = row;
      if (!outgoing && message.name?.trim()) names.set(email, message.name.trim());
      const key = email + '\n' + subject.toLowerCase();
      // null is an explicit new thread. Missing/dangling parents can fall back
      // to the last matching subject. Never link across correspondents.
      if (message.replyTo !== null) {
        const parent = byId.get(message.replyTo) || (subject && bySubject.get(key));
        if (parent && parent.email === email) row.root = rootOf(parent);
      }
      if (subject) bySubject.set(key, row);
    }
    const groups = new Map();
    for (const row of rows) {
      const root = rootOf(row);
      if (!groups.has(root)) groups.set(root, { root, rows: [], name: names.get(root.email) });
      groups.get(root).rows.push(row);
    }
    return [...groups.values()].sort((a, b) => a.rows.at(-1).at - b.rows.at(-1).at);
  }

  // Ignore quoted messages, common forward markers and standard signatures.
  const quote = /^\s*(?:>|On [^\n]{1,300} wrote:|-+\s*(?:original|forwarded) message\s*-+|--\s*$)/im;
  const ownText = row => String(row.message.body || '').split(quote, 1)[0].trim();
  const spam = /\b(?:claim your prize|guaranteed cash|instant riches|jackpot winner|you(?:'ve| have)? won (?:a |the )?(?:prize|lottery))\b/i;
  const promotion = /\b(?:unsubscribe|shop now|flash sale|limited.time offer|promo code)\b|\d+%\s+off\b/i;

  function classify(group, blocked, promoFilter) {
    if (blocked.has(group.root.email)) return ['spam', 'Sender is on your block list'];
    let promoReason = '';
    for (const row of group.rows) {
      if (row.outgoing) continue;
      const { category } = row.message;
      if (category === 'spam') return ['spam', 'Tagged as spam in the source data'];
      const text = row.subject + '\n' + ownText(row);
      if (spam.test(text)) return ['spam', 'Contains prize or cash offer wording'];
      if (category === 'promotion') promoReason = 'Tagged as a promotion in the source data';
      else if (!promoReason && promotion.test(text)) promoReason = 'Contains promotional wording';
    }
    if (promoReason) return promoFilter
      ? ['promotions', promoReason, true]
      : ['inbox', 'Promotion filtering is off', true];
    return ['inbox', 'No spam or promotion rule matched'];
  }

  const request = /\?|\b(?:please (?!ignore|disregard)|(?:would|can|could|will) you |let (?:me|us) know|looking forward to (?:your|hearing)|following up on )/i;
  const promise = /\b(?:(?:i|we)(?:['’]ll| will| promise to| plan to)|(?:due|deadline)\b|(?:by|before) (?:the end|noon|midnight|close of business|end of day|eod|eow|cob|today|tomorrow|next|monday|tuesday|wednesday|thursday|friday|saturday|sunday|jan\w*|feb\w*|mar(?:ch)?|apr\w*|may|jun\w*|jul\w*|aug\w*|sep\w*|oct\w*|nov\w*|dec\w*|\d))/i;

  function context(rows) {
    let question = '';
    let commitment = '';
    const last = rows.at(-1);
    for (let i = rows.length - 1; i >= 0 && !commitment; i--) {
      const sentences = ownText(rows[i]).split(/(?<=[.?!])\s+|\n+/);
      for (let j = sentences.length - 1; j >= 0; j--) {
        const sentence = sentences[j].trim();
        if (i === rows.length - 1 && !question && request.test(sentence)) question = sentence;
        if (!commitment && promise.test(sentence)) commitment = sentence;
      }
    }
    const state = !question ? 'clear' : last.outgoing ? 'waiting' : 'reply';
    return { state, question, commitment };
  }

  // One observation per older inbox conversation, ordered by its latest
  // activity. The first outbound starts a fixed clock. A follow-up never
  // resets it. Exclude incomplete windows, even if a reply has arrived.
  function recordOutcome(rows, totals, now, windowMs) {
    const sent = rows.findIndex(row => row.outgoing);
    if (sent === -1) return;
    const end = rows[sent].at + windowMs;
    if (end > now) return;
    totals.total++;
    for (let i = sent + 1; i < rows.length && rows[i].at <= end; i++) {
      if (!rows[i].outgoing) {
        totals.hits++;
        break;
      }
    }
  }

  function analyze(messages, settings = {}, now = new Date().toISOString()) {
    const clock = Date.parse(now);
    if (!Number.isFinite(clock)) throw new RangeError('Invalid analysis time');
    const daysSetting = Number(settings.waitDays);
    const windowMs = (Number.isFinite(daysSetting) && daysSetting > 0 ? daysSetting : 3) * DAY;
    const blocked = new Set((settings.blocked || []).map(address));
    const histories = new Map();
    const threads = [];
    const groups = conversations(prepare(messages, clock));
    for (const group of groups) {
      const { root, rows } = group;
      const { email } = root;
      const last = rows.at(-1);
      const [folder, reason, bulk] = classify(group, blocked, settings.promoFilter !== false);
      const { state, question, commitment } = context(rows);
      const age = clock - last.at;
      const history = histories.get(email) || { hits: 0, total: 0 };
      const { hits, total } = history;
      const percent = total ? Math.round(100 * hits / total) : null;
      threads.push({
        id: root.message.id,
        subject: root.subject || '(No subject)',
        email, name: group.name || email.split('@')[0],
        messages: rows.map(row => row.message),
        lastAt: last.message.at, folder, reason, state,
        days: Math.floor(age / DAY),
        due: state !== 'clear' && age >= windowMs,
        question, commitment,
        stats: { hits, total, percent }
      });
      if (folder === 'inbox' && !bulk) {
        recordOutcome(rows, history, clock, windowMs);
        histories.set(email, history);
      }
    }
    return threads.reverse();
  }

  globalThis.ThreadEngine = { analyze };
})();
