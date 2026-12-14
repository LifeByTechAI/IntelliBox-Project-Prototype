// @ts-check
// Shared by the browser, the SQLite importer and the benchmark. No DOM or I/O.
(() => {
  'use strict';

  /**
   * @typedef {{id:string,from:string,to:string,at:string,subject?:string,body?:string,
   *   replyTo?:string|null,references?:string[],name?:string,category?:string}} Message
   * @typedef {{msg:Message, at:number, subject:string, ids:string[], lines:string[], quotes:string[],
   *   root:string, direct?:Row, header?:string, cycle?:boolean, visited?:boolean,
   *   ancestor?:Row, inherited?:string}} Row
   * @typedef {{id:string, score:number, reasons:string[]}} Candidate
   * @typedef {'root'|'unmatched'|'ambiguous'|'linked'} Status
   * @typedef {Candidate & {rootId:string, parentId:string|null, status:Status,
   *   alternatives:Candidate[], candidateCount:number}} Decision
   * @typedef {{row:Row, header?:string, quote?:boolean, token?:string, shared?:boolean, conflict?:boolean}} Evidence
   */
  const ME = 'me@example.test';
  const DAY = 86400000;
  const POSTING_LIMIT = 16;
  const LINK_THRESHOLD = 40;
  const MIN_LEAD = 15;
  /** @param {unknown} value */
  const address = value => typeof value === 'string' ? value.trim().toLowerCase() : '';
  /** @param {Message} msg */
  function correspondent(msg) {
    const from = address(msg?.from);
    const to = address(msg?.to);
    if (!from || !to || (from === ME) === (to === ME)) return '';
    return from === ME ? to : from;
  }

  /** @param {string} [value] */
  const cleanSubject = value => String(value || '')
    .replace(/^(?:\s*(?:re|fw|fwd)(?:\[\d+\])?\s*:\s*)+/i, '')
    .trim().replace(/\s+/g, ' ');

  /** @param {Message} msg @param {number} at @returns {Row} */
  function features(msg, at) {
    const subject = cleanSubject(msg.subject).toLowerCase();
    /** @type {string[]} */
    const lines = [];
    /** @type {string[]} */
    const quotes = [];
    const author = [];
    let quoted = false;
    // Quoted IDs describe the earlier document, not necessarily the current offer.
    for (const line of String(msg.body || '').split(/\r?\n/)) {
      if (/^--\s*$/.test(line)) break;
      if (/^(?:On .+ wrote:|[- ]*(?:original|forwarded) message[- ]*$)/i.test(line)) {
        quoted = true;
        continue;
      }
      const citation = quoted || /^\s*>/.test(line);
      const normalized = line.replace(/^[\s>]+/,'').trim().toLowerCase().replace(/\s+/g,' ');
      if (!citation) author.push(normalized);
      const target = citation ? quotes : lines;
      if (normalized.length >= 16 && target.length < 8) target.push(normalized);
    }
    const text = subject + ' ' + author.join(' ');
    const ids = [...new Set(text.toUpperCase().match(/\b[A-Z]{1,10}[-#]\d{2,12}\b/g))].slice(0,8);
    return {msg,at,subject,ids,lines,quotes,root:msg.id};
  }

  /** @param {Row} a @param {Row} b */
  const compare = (a,b) => a.at - b.at || (a.msg.id < b.msg.id ? -1 : a.msg.id > b.msg.id ? 1 : 0);

  // Resolve header links first. Topological traversal handles clock skew without
  // recursion. Break a malformed cycle at its earliest (time, id) vertex.
  /** @param {Row[]} rows */
  function headerOrder(rows) {
    rows.sort(compare);
    const local = new Map(rows.map(row => [row.msg.id,row]));
    for (const row of rows) {
      const msg = row.msg;
      if (msg.replyTo === null) continue;
      const direct = msg.replyTo && local.get(msg.replyTo);
      if (direct && direct !== row) {
        row.direct = direct;
        row.header = 'Direct reply header';
      } else if (Array.isArray(msg.references)) {
        for (let i = msg.references.length-1; i >= 0; i--) {
          const ref = local.get(msg.references[i]);
          if (!ref || ref === row) continue;
          row.direct = ref;
          row.header = 'References header';
          break;
        }
      }
    }
    const ordered = [];
    for (const start of rows) {
      if (start.visited) continue;
      const path = [];
      /** @type {Row|undefined} */
      let cursor = start;
      while (cursor && !cursor.visited) {
        cursor.visited = true;
        path.push(cursor);
        cursor = cursor.direct;
      }
      if (cursor && path.includes(cursor)) {
        const cycle = path.splice(path.indexOf(cursor));
        const cut = cycle.reduce((earliest,r) => compare(r,earliest) < 0 ? r : earliest);
        const at = cycle.indexOf(cut);
        cut.direct = undefined;
        cut.cycle = true;
        // Follow the reverse edges starting at the cut.
        for (let i = 0; i < cycle.length; i++) ordered.push(cycle[(at-i+cycle.length)%cycle.length]);
      }
      while (path.length) ordered.push(/** @type {Row} */(path.pop()));
    }
    propagate(ordered);
    return ordered;
  }

  // A later reply can disambiguate the start of a broken chain. Only traverse
  // intact header edges here, never earlier guesses from the weighted scorer.
  // Use a clue only when every descendant that supplies it agrees.
  /** @param {Row[]} ordered */
  function propagate(ordered) {
    /** @type {Map<string,Row>} */
    const heads = new Map();
    /** @type {Map<Row,{ids:Set<string>,ancestors:Set<Row>}>} */
    const hints = new Map();
    for (const row of ordered) {
      const head = (row.direct && heads.get(row.direct.msg.id)) || row;
      heads.set(row.msg.id,head);
      if (row === head || head.cycle || head.msg.replyTo === null) continue;
      let hint = hints.get(head);
      if (!hint) hints.set(head,hint = {ids:new Set(),ancestors:new Set()});
      for (const token of row.ids) hint.ids.add(token);
      if (Array.isArray(row.msg.references)) {
        for (const id of row.msg.references) {
          const prior = heads.get(id);
          if (prior && prior !== head && compare(prior,head) < 0) hint.ancestors.add(prior);
        }
      }
    }
    for (const [head,hint] of hints) {
      if (!head.ids.length && hint.ids.size === 1) {
        head.inherited = [...hint.ids][0];
        head.ids.push(head.inherited);
      }
      if (hint.ancestors.size === 1) head.ancestor = [...hint.ancestors][0];
    }
  }

  // Index distinct roots per signal. A long thread must not crowd the alternatives
  // out of the index. Evict an old root rather than scanning the entire mailbox.
  class Index {
    /** @type {Map<string,Map<string,Row>>} */
    postings = new Map();

    /** @param {string} key @param {Row} row */
    put(key,row) {
      let bucket = this.postings.get(key);
      if (!bucket) this.postings.set(key,bucket = new Map());
      bucket.delete(row.root);
      bucket.set(row.root,row);
      if (bucket.size > POSTING_LIMIT) bucket.delete(/** @type {string} */(bucket.keys().next().value));
    }

    /** @param {Row} row */
    add(row) {
      // Remember that a root has identifiers even when its most recent reply
      // is just an acknowledgement. Matching tokens have their own postings.
      if (row.ids.length) this.identified.add(row.root);
      if (row.subject) this.put('s:'+row.subject,row);
      for (const token of row.ids) this.put('i:'+token,row);
      for (const line of row.lines) this.put('q:'+line,row);
      if (row.msg.replyTo && !row.direct) this.put('p:'+row.msg.replyTo,row);
    }

    /** @type {Set<string>} */
    identified = new Set();

    /** @param {Row} row */
    lookup(row) {
      /** @type {Map<string,Evidence>} */
      const candidates = new Map();
      // Look up strongest evidence first to select a specific parent within each root.
      if (row.direct) candidates.set(row.direct.root,{row:row.direct,header:row.header});
      if (row.ancestor) candidates.set(row.ancestor.root,
        {row:row.ancestor,header:'Ancestor cited by a later reply in this chain'});
      /** @param {string} key @param {Partial<Evidence>} extra */
      const collect = (key,extra) => {
        const bucket = this.postings.get(key);
        if (!bucket) return;
        for (const [root,other] of bucket) {
          if (other.at > row.at) continue;
          const evidence = candidates.get(root);
          if (evidence) Object.assign(evidence,extra);
          else candidates.set(root,{row:other,...extra});
        }
      };
      if (row.msg.replyTo && !row.direct) collect('p:'+row.msg.replyTo,{shared:true});
      for (const line of row.quotes) collect('q:'+line,{quote:true});
      for (const token of row.ids) collect('i:'+token,{token});
      if (row.subject) collect('s:'+row.subject,{});
      if (row.ids.length) {
        for (const [root,evidence] of candidates) {
          evidence.conflict = !evidence.token && this.identified.has(root);
        }
      }
      return [...candidates.values()];
    }
  }

  /** @param {Row} row @param {Evidence} evidence @param {boolean} explain */
  function rank(row,evidence,explain) {
    const other = evidence.row;
    /** @type {string[]} */
    const reasons = [];
    let score = 0;
    /** @param {number} weight @param {string} label */
    const add = (weight,label) => {
      score += weight;
      if (explain) reasons.push(label + ' (' + (weight>0?'+':'') + weight + ')');
    };
    if (evidence.header) add(400,evidence.header);
    if (evidence.shared) add(75,'Same missing parent');
    if (evidence.quote) add(80,'Quoted line matches earlier text');
    if (evidence.token) add(72,(row.inherited ? 'Identifier from reply chain ' : 'Shared identifier ')+evidence.token);
    else if (evidence.conflict) add(-60,'Conflicting identifiers');
    if (row.subject && row.subject === other.subject) add(35,'Same normalized subject');
    const gap = Math.abs(other.at - row.at);
    if (gap <= 14*DAY) add(8,'Within two weeks');
    else if (gap > 60*DAY) add(-10,'More than 60 days apart');
    if (address(row.msg.from) !== address(other.msg.from)) add(3,'Opposite direction');
    if (/^\s*fw(?:d)?\s*:/i.test(row.msg.subject || '')) add(-18,'Forwarded subject');
    return {id:other.msg.id,score,reasons};
  }

  /** @param {Message} a @param {Message} b */
  function sameDelivery(a,b) {
    return a.from===b.from && a.to===b.to && a.at===b.at && a.subject===b.subject &&
      a.body===b.body && a.replyTo===b.replyTo && a.name===b.name && a.category===b.category &&
      JSON.stringify(a.references)===JSON.stringify(b.references);
  }

  /**
   * @param {Iterable<Message>} messages
   * @param {{now?:number,explain?:boolean}} [options]
   */
  function reconstruct(messages,{now=Infinity,explain=true}={}) {
    /** @type {Map<string,Message>} */
    const accepted = new Map();
    const conflicts = new Set();
    const stats = {invalid:0,duplicates:0,conflicts:0,unique:0,comparisons:0,
      maxCandidates:0,roots:0,linked:0,ambiguous:0,unmatched:0};
    for (const msg of messages) {
      const at = Date.parse(msg?.at);
      if (!correspondent(msg) || typeof msg.id !== 'string' || !msg.id.trim() ||
          !Number.isFinite(at) || at > now) { stats.invalid++; continue; }
      if (conflicts.has(msg.id)) continue;
      const old = accepted.get(msg.id);
      if (!old) accepted.set(msg.id,msg);
      else if (sameDelivery(old,msg)) stats.duplicates++;
      else {
        conflicts.add(msg.id);
        accepted.delete(msg.id);
      }
    }
    stats.conflicts = conflicts.size;
    stats.unique = accepted.size;
    /** @type {Map<string,Message[]>} */
    const partitions = new Map();
    for (const msg of accepted.values()) {
      const key = correspondent(msg);
      let partition = partitions.get(key);
      if (!partition) partitions.set(key,partition=[]);
      partition.push(msg);
    }
    /** @type {Map<string,string>} */
    const assignments = new Map();
    /** @type {Map<string,Decision>} */
    const decisions = new Map();
    for (const partition of partitions.values()) {
      const index = new Index();
      const rows = headerOrder(partition.map(msg=>features(msg,Date.parse(msg.at))));
      for (const row of rows) {
        const {id,replyTo} = row.msg;
        const explicit = replyTo === null || row.cycle;
        const candidates = explicit ? [] : index.lookup(row);
        const ranked = candidates.map(c=>rank(row,c,explain)).sort((a,b)=>
          b.score-a.score || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
        stats.comparisons += ranked.length;
        stats.maxCandidates = Math.max(stats.maxCandidates,ranked.length);
        const [best,second] = ranked;
        const close = second && best.score-second.score < MIN_LEAD;
        /** @type {Status} */
        const status = explicit ? 'root' : !best || best.score < LINK_THRESHOLD ? 'unmatched'
          : close ? 'ambiguous' : 'linked';
        const linked = status === 'linked';
        if (linked) row.root = /** @type {string} */(assignments.get(best.id));
        assignments.set(id,row.root);
        stats[status==='root'?'roots':status]++;
        if (explain) {
          const why = row.cycle ? 'Reply cycle broken at its earliest message' :
            explicit ? 'Explicit start of a conversation' :
            !best ? 'No matching evidence from this contact' :
            status==='ambiguous' ? 'Top candidates are fewer than '+MIN_LEAD+' points apart' :
            'Best match is below '+LINK_THRESHOLD+' points';
          decisions.set(id,{id,rootId:row.root,parentId:linked?best.id:null,status,
            score:best?.score ?? 0, reasons:linked?best.reasons:[why],
            candidateCount:ranked.length,alternatives:linked?ranked.slice(1,4):ranked.slice(0,3)});
        }
        index.add(row);
      }
    }
    return {assignments,decisions,stats,accepted};
  }

  const api = {reconstruct,correspondent,cleanSubject};
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else Object.assign(globalThis,{IntelliReconstruction:api});
})();
