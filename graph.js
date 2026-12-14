// Deterministic people ↔ topics projection. Works without browser storage or a network.
(() => {
  'use strict';

  // Exact terms form concept clusters. Unlisted repeated terms and two-word
  // phrases are mined separately, so a new project name needs no dictionary edit.
  const vocabulary = {
    'Print production': 'print printed printing printer proof proofs postcard cards card paper ink inks poster stationery stamp booklet brochure leaflet fold folded',
    'Photography': 'photo photos photography photographer photograph portraits portrait backdrop crop crops cropping',
    'Packaging': 'packaging labels label tin tins box boxes packing carton cartons lid lids bags tote totes',
    'Publishing': 'book books bookseller booksellers bookstores author paperback catalog catalogue lookbook cover spine editorial press',
    'Events': 'event events workshop market festival exhibition booth booths vendor vendors registration tasting stalls fair program',
    'Signage': 'signage sign signs banner decal badge badges mural lettering',
    'Measurements': 'measurements measured dimensions width diameter length height sizes size',
    'Digital design': 'dashboard workspace onboarding screens screen mobile desktop icons icon graphics preview',
    'Typography': 'typeface alphabet specimen typography font headings paragraph paragraphs wordmark wording',
    'Samples': 'sample samples',
    'Page layout': 'page pages layout guide panel panels section',
    'Exhibition spaces': 'gallery showroom entrance visitor',
    'Product catalog': 'product collection directory wholesale stockist',
    'Menus': 'menu menus',
    'Color and finish': 'color colors colour colours glaze finish swatch swatches palette',
    'Scheduling': 'schedule scheduling deadline deadlines hours dates timeline',
    'Pricing': 'quote quotes pricing price prices budget budgets estimate estimates proposal proposals',
    'Billing': 'invoice invoices payment payments billing refund refunds',
    'Delivery': 'shipping shipment shipments delivery freight dispatch',
    'Agreements': 'contract contracts agreement agreements renewal renewals',
  };
  const aliases = new Map();
  for (const [label,list] of Object.entries(vocabulary)) {
    for (const term of list.split(' ')) aliases.set(term,label);
  }

  const skip = new Set((
    'about above after again against also another approved approve around available before below both could '+
    'confirmed confirm details each enough every everything final first from give good great have here '+
    'into just keep know last like look looks make many more most much need next notes only other over '+
    'please ready reply review revised same second send sent should small smaller some still take team '+
    'than that their them then there these they this those through time three today tomorrow under update '+
    'version very want well were what when where which will with would your thanks thank regards best hello done okay '+
    'monday tuesday wednesday thursday friday saturday sunday email message attached following forward '+
    'quick question request meeting check checking follow yesterday short does morning fits full '+
    'shared included four right open order left name space place list title added between clear half '+
    'include inside outside matches season shorter starts stays works large blue white type square '+
    'lunch placement stock release studio wall desk shops rooms holders templates landscape').split(' '));
  const identifier = /^[a-z]{1,10}[-#]\d{2,12}$/;
  const byId = (a,b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  const byScore = (a,b) => b.score - a.score || byId(a,b);
  const newest = (a,b) => b.at - a.at || byId(a,b);
  const capital = text => text.charAt(0).toUpperCase()+text.slice(1);

  function authored(body,name) {
    const text = String(body || '').split(/^[ \t]*(?:>|on [^\n]+ wrote:|-+\s*(?:original|forwarded) message\s*-+|--\s*$|sent from my\b|(?:kind regards|best regards|regards|cheers|sincerely),?\s*$)/im,1)[0];
    const rows = text.trim().split(/\r?\n/);
    const signature = rows.at(-1).trim().toLowerCase();
    if (rows.length > 1 && (signature === name || signature === name.split(' ')[0])) rows.pop();
    return rows.join('\n');
  }

  // A message supplies at most one hit per field, even if a word is repeated.
  function collect(text,field,mentions) {
    const tokens = text.normalize('NFKC').toLowerCase()
      .match(/\b[a-z]{1,10}[-#]\d{2,12}\b|[\p{L}\p{N}]+|[.!?;,\n]/gu) || [];
    const known = tokens.some(t => aliases.has(t) || identifier.test(t));
    let previous = '';
    for (const token of tokens) {
      const code = identifier.test(token);
      const label = code ? token.toUpperCase() : aliases.get(token);
      const useful = !label && token.length >= 4 && token.length <= 32 &&
        !skip.has(token) && /\p{L}/u.test(token);
      if (label) hit(label,'concept',code ? label : token);
      if (useful) {
        hit(capital(token),'term',token);
        if (previous) hit(capital(previous)+' '+token,'phrase',previous+' '+token);
      }
      previous = useful ? token : '';
    }
    function hit(label,kind,term) {
      let entry = mentions.get(label);
      if (!entry) mentions.set(label,entry={kind,terms:new Set()});
      entry.terms.add(term);
      entry[field] = true;
      if (!known) entry.independent = true;
    }
  }

  function summary(records) {
    const ids = new Set(), terms = new Set();
    let subjectHits = 0, bodyHits = 0;
    const list = records.slice().sort(newest);
    for (const row of list) {
      ids.add(row.threadId);
      for (const term of row.terms || []) terms.add(term);
      if (row.subject) subjectHits++;
      if (row.body) bodyHits++;
    }
    const points = 2*list.length + 3*ids.size + subjectHits;
    return {
      messageCount:list.length, threadCount:ids.size, subjectHits, bodyHits,
      messageIds:list.map(row=>row.id), threadIds:[...ids], terms:[...terms].sort(),
      points, score:Math.round(100*points/(points+18))
    };
  }

  // Count pairs only inside messages where both topics occur. The overlap
  // score uses the size of the union to discount very broad topics.
  function connectTopics(topics) {
    const membership = new Map();
    const pairs = new Map();
    for (const topic of topics) {
      for (const id of topic.messageIds) {
        if (!membership.has(id)) membership.set(id,[]);
        const others = membership.get(id);
        for (const prior of others) {
          const key = prior.id+'|'+topic.id;
          if (!pairs.has(key)) pairs.set(key,{id:key,from:prior.id,to:topic.id,
            combined:prior.messageCount+topic.messageCount, messageIds:[]});
          pairs.get(key).messageIds.push(id);
        }
        others.push(topic);
      }
    }
    const related = [];
    for (const {id,from,to,combined,messageIds} of pairs.values()) {
      const shared = messageIds.length;
      if (shared < 2) continue;
      const union = combined-shared;
      related.push({id,from,to,shared,union,messageIds,score:Math.round(100*shared/union)});
    }
    return related.sort(byScore);
  }

  const eligibleThread = thread => !['spam','promotions'].includes(thread.folder)
    && thread.reason !== 'Promotion filtering is off'
    && thread.messages.some(m=>!['spam','promotion'].includes(m.category));

  function build(threads,{minCount=2}={}) {
    if (!Number.isInteger(minCount) || minCount < 1) throw new RangeError('minCount must be a positive integer');
    const contacts = new Map(), candidates = new Map();
    const seen = new Set(), included = new Set();
    for (const thread of threads) {
      if (!eligibleThread(thread)) continue;
      const email = thread.email.trim().toLowerCase();
      const personId = 'person:'+email;
      for (const m of thread.messages) {
        if (seen.has(m.id) || ['spam','promotion'].includes(m.category)) continue;
        seen.add(m.id);
        included.add(thread.id);
        const record = {id:m.id,threadId:thread.id,personId,at:Date.parse(m.at),name:thread.name || email};
        if (!contacts.has(email)) contacts.set(email,[]);
        contacts.get(email).push(record);
        const mentions = new Map();
        collect(String(m.subject || '').replace(/^(?:\s*(?:re|fw|fwd)(?:\[\d+\])?\s*:\s*)+/i,''),
          'subject',mentions);
        collect(authored(m.body,record.name.toLowerCase()),'body',mentions);
        for (const [label,entry] of mentions) {
          if (!candidates.has(label)) candidates.set(label,[]);
          candidates.get(label).push({...record,...entry});
        }
      }
    }
    const people = [], topics = [], edges = [];
    for (const [email,rows] of contacts) {
      const latest = rows.sort(newest)[0];
      people.push({id:latest.personId,label:latest.name,email,...summary(rows)});
    }

    // Keep recurring names/phrases. Prefer the phrase over its component words
    // when they refer to exactly the same set of messages.
    const phrases = new Map();
    for (const [label,rows] of candidates) {
      if (rows[0].kind !== 'phrase' || !eligible(rows,minCount)) continue;
      for (const term of label.toLowerCase().split(' ')) {
        phrases.set(term,Math.max(phrases.get(term)||0,rows.length));
      }
    }
    for (const [label,rows] of candidates) {
      if (rows.length < minCount) continue;
      const kind = rows[0].kind;
      if (kind !== 'concept') {
        if (!eligible(rows,minCount)) continue;
        if (kind === 'term' && phrases.get(label.toLowerCase()) === rows.length) continue;
      }
      const topicId = 'topic:'+label.toLowerCase();
      const grouped = new Map();
      for (const row of rows) {
        if (!grouped.has(row.personId)) grouped.set(row.personId,[]);
        grouped.get(row.personId).push(row);
      }
      topics.push({id:topicId,label,kind,personCount:grouped.size,...summary(rows)});
      for (const [personId,evidence] of grouped) {
        edges.push({id:personId+'|'+topicId,personId,topicId,...summary(evidence)});
      }
    }
    topics.sort(byScore);
    return {people:people.sort(byScore),topics,related:connectTopics(topics),edges:edges.sort(byScore),
      messageCount:seen.size,threadCount:included.size};
  }

  // A repeated Re: prefix alone is weak evidence for an unfamiliar phrase.
  // Require corroboration from body text or a second independent conversation.
  function eligible(rows,minCount) {
    if (!rows.some(r=>r.independent) &&
        !(rows.some(r=>r.subject) && rows.some(r=>r.threadId!==rows[0].threadId))) return false;
    if (minCount === 1 && rows.some(r=>r.subject)) return true;
    return rows.length >= 2 && rows.some(r=>r.body || r.threadId !== rows[0].threadId);
  }

  globalThis.MailGraph = {build,eligibleThread};
  if (typeof module !== 'undefined' && module.exports) module.exports = globalThis.MailGraph;
})();
