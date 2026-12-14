'use strict';

// The tree is a projection of a many-to-many graph. Pivoting changes the
// root and preserves the link the reader was inspecting.
globalThis.createGraphView = ({html,qty,avatar}) => {
  const PAGE = 4;
  let byTopic = true, focusId, selectedId, minCount = 2;
  const badge = (node,topic) => topic ? '<span class="graph-tag">'+icon('tag',17)+'</span>' : avatar(node.label);
  const count = node => qty(node.messageCount,'message');
  const title = node => '<strong title="'+html(node.label)+'">'+html(node.label)+'</strong>';
  const open = (thread,cls) => `<button class="${cls}" data-act="open" data-id="${html(thread.id)}"
    title="${html(thread.subject)} · ${html(thread.name)}">${icon('mail',15)}
    <span>${html(thread.subject)}</span>${icon('next',13)}</button>`;

  function mount(container,threads) {
    const sources = new Map(threads.map(t=>[t.id,t]));
    let graph, nodes, roots, root, links, chosen, page;
    container.innerHTML = `<section class="graph-page" aria-labelledby="graph-title">
      <header class="graph-heading"><div>
        <h1 id="graph-title" tabindex="-1">Conversation graph</h1>
        <p id="graph-summary"></p></div>
        <button class="secondary" id="graph-export">${icon('download',16)} Export JSON</button>
      </header>
      <div class="graph-controls">
        <div class="graph-toggle" role="group" aria-label="Group by">
          <button id="graph-mode-topics">${icon('tag',16)}Topics</button>
          <button id="graph-mode-people">${icon('people',16)}People</button>
        </div>
        <label class="graph-picker"><span>Focus</span><select id="graph-focus"></select></label>
        <label class="graph-threshold"><span>Minimum mentions</span>
          <select id="graph-min" aria-label="Minimum messages per topic">
            ${[1,2,3,5,10].map(n=>`<option value="${n}">${n}+ messages</option>`).join('')}
          </select>
        </label>
      </div>
      <div class="graph-layout">
        <div class="graph-column">
          <section class="graph-map" aria-label="Connection tree">
            <div class="graph-key"></div>
            <div class="graph-viewport"><div id="graph-tree"></div></div>
            <footer class="graph-footer"></footer>
          </section>
          <section id="graph-related" aria-label="Related topics"></section>
        </div>
        <aside id="graph-details" aria-label="Connection details" tabindex="-1"></aside>
      </div>
    </section>`;
    const host = container.querySelector('.graph-page');
    const $ = selector => host.querySelector(selector);
    const tree = $('#graph-tree'), details = $('#graph-details');
    const focus = $('#graph-focus'), threshold = $('#graph-min');
    threshold.value = minCount;
    const records = item => item.threadIds.map(id=>sources.get(id)).filter(Boolean)
      .sort((a,b)=>Date.parse(b.lastAt)-Date.parse(a.lastAt) || a.id.localeCompare(b.id));

    function compute() {
      graph = MailGraph.build(threads,{minCount});
      nodes = new Map([...graph.topics,...graph.people].map(n=>[n.id,n]));
      $('#graph-summary').textContent = [qty(graph.topics.length,'topic'),
        graph.people.length+' people',qty(graph.messageCount,'message')].join(' · ');
      chooseRoot(focusId,selectedId);
    }

    function chooseRoot(id,related) {
      roots = byTopic ? graph.topics : graph.people;
      root = roots.find(node=>node.id===id) || roots[0];
      focusId = root?.id;
      links = graph.edges
        .filter(edge=>(byTopic?edge.topicId:edge.personId)===focusId)
        .map(edge=>({edge,node:nodes.get(byTopic?edge.personId:edge.topicId)}));
      const active = links.findIndex(l=>l.node.id===related);
      page = active < 0 ? 0 : Math.floor(active/PAGE);
      selectedId = active < 0 ? undefined : related;
      $('#graph-mode-topics').setAttribute('aria-pressed',String(byTopic));
      $('#graph-mode-people').setAttribute('aria-pressed',String(!byTopic));
      focus.innerHTML = root ? roots.map(n=>`<option value="${html(n.id)}">${html(n.label)} (${n.messageCount})</option>`).join('')
        : '<option value="">No matches</option>';
      focus.disabled = !root;
      focus.value = focusId || '';
      $('.graph-key').innerHTML = `<span>${byTopic?'Topic':'Person'}</span><span>${byTopic?'People':'Topics'}</span><span>Conversations</span>`;
      draw();
    }

    function draw() {
      const visible = links.slice(page*PAGE,(page+1)*PAGE);
      const height = 112*visible.length;
      chosen = visible.find(l=>l.node.id===selectedId);
      if (!root || !visible.length) {
        tree.innerHTML = `<div class="graph-empty">${icon('graph',28)}
          <strong>${graph.messageCount ? 'No topics at this threshold' : 'No conversations to map'}</strong>
          <p>${graph.messageCount ? 'Lower the minimum or choose another focus.' : 'Add a fictional conversation in the inbox.'}</p>
          ${minCount>1 && graph.messageCount ? '<button class="secondary" id="graph-lower">Show single mentions</button>':''}</div>`;
        $('.graph-footer').innerHTML = '';
        inspect();
        return;
      }
      // Normalized x coordinates follow the CSS columns. Both anchor points
      // are centered vertically even when the row has just one conversation.
      const paths = [];
      const branches = visible.map(({node,edge},i)=>{
        const active = node.id===selectedId;
        const y = 112*i+56;
        const leaves = records(edge).slice(0,2);
        const width = (1.2 + edge.score/26).toFixed(2);
        paths.push(`<g class="${active?'emphasis':''}">
          <path d="M249 ${height/2} C300 ${height/2} 292 ${y} 341 ${y}" stroke-width="${width}"/>
          ${leaves.map((_,j)=>`<path d="M619 ${y} C665 ${y} 666 ${y+(leaves.length===1?0:j?24:-24)} 711 ${y+(leaves.length===1?0:j?24:-24)}"/>`).join('')}
        </g>`);
        return `<div class="graph-group">
          <button class="graph-branch" data-branch="${i}" aria-pressed="${active}"
            aria-label="${html(node.label)}, connection score ${edge.score} out of 100">
            <span class="graph-identity">${badge(node,!byTopic)}${title(node)}</span>
            <span class="graph-meta">${count(edge)}<b>${edge.score}/100</b></span>
          </button>
          <div class="graph-leaves">${leaves.map(t=>open(t,'graph-leaf')).join('')}</div>
        </div>`;
      }).join('');
      tree.innerHTML = `<svg class="graph-lines" aria-hidden="true" viewBox="0 0 1000 ${height}" preserveAspectRatio="none">${paths.join('')}</svg>
        <button class="graph-root" aria-pressed="${!chosen}">
          ${badge(root,byTopic)}${title(root)}<small>${count(root)}</small>
          <span>Relevance <b>${root.score}/100</b></span>
        </button>
        <div class="graph-branches">${branches}</div>`;
      $('.graph-footer').innerHTML = `<span class="graph-legend">Thicker lines show stronger links</span>
        <div class="graph-pages">
          <button class="square" id="graph-prev" aria-label="Previous connections" ${page?'':'disabled'}>${icon('prev',16)}</button>
          <span>${page*PAGE+1}–${page*PAGE+visible.length} of ${links.length}</span>
          <button class="square" id="graph-next" aria-label="Next connections" ${(page+1)*PAGE<links.length?'':'disabled'}>${icon('next',16)}</button>
        </div>`;
      inspect();
    }

    function showRelated(topic) {
      const related = $('#graph-related');
      const items = topic ? graph.related.filter(r=>r.from===topic.id||r.to===topic.id).slice(0,3) : [];
      related.hidden = !items.length;
      if (!items.length) return;
      related.innerHTML = `<h3>Topics overlapping with ${html(topic.label)}</h3>
        <p>Each ratio counts shared messages out of all messages mentioning either topic.</p>
        <div>${items.map(link=>{
          const node = nodes.get(link.from===topic.id?link.to:link.from);
          return `<button data-related="${html(node.id)}">${icon('tag',14)}
            ${title(node)}<span>${link.shared}/${link.union} · ${link.score}%</span></button>`;
        }).join('')}</div>`;
    }

    function inspect() {
      showRelated(byTopic ? root : chosen?.node);
      const item = chosen?.edge || root;
      if (!item) {
        details.innerHTML = '<h2>About this graph</h2><p>IntelliBox groups people by topics repeated in distinct messages. Filtered mail stays out of the graph.</p>';
        return;
      }
      const node = chosen?.node || root;
      const source = records(item);
      const topic = chosen ? !byTopic : byTopic;
      const label = chosen ? 'Connection' : byTopic ? 'Topic' : 'Person';
      details.innerHTML = `
        <div class="graph-kicker">${label} details</div>
        <div class="graph-who">${badge(node,topic)}<h2>${html(node.label)}</h2></div>
        ${chosen?`<p>Linked to ${html(root.label)}</p>`:node.email?`<p>${html(node.email)}</p>`:''}
        <div class="graph-score"><span>${chosen?'Link strength':'Relevance'}</span><strong>${item.score}<small> / 100</small></strong></div>
        <meter min="0" max="100" value="${item.score}" aria-label="Relevance score"></meter>
        <dl>
          <div><dt>Messages</dt><dd>${item.messageCount}</dd></div>
          <div><dt>Conversations</dt><dd>${item.threadCount}</dd></div>
          ${chosen||byTopic?`<div><dt>Subject matches</dt><dd>${item.subjectHits}</dd></div>
          <div><dt>Body matches</dt><dd>${item.bodyHits}</dd></div>`:''}
        </dl>
        ${item.terms?.length?`<div class="graph-terms">${item.terms.slice(0,8).map(word=>`<span>${html(word)}</span>`).join('')}</div>`:''}
        <details class="graph-math">
          <summary>How the score works</summary>
          <p>Each matching message adds 2 points and each distinct conversation adds 3. A subject match adds 1 more. Person totals count all their messages without a subject bonus.</p>
          <code>2 × ${item.messageCount} + 3 × ${item.threadCount} + ${item.subjectHits} = ${item.points}</code>
          <code>100 × ${item.points} / (${item.points} + 18) ≈ ${item.score}</code>
          <p>The score measures repetition and breadth. A repeated word counts once per message.</p>
        </details>
        ${chosen?`<button class="primary" id="graph-pivot">Focus on this ${topic?'topic':'person'} ${icon('arrow',16)}</button>`:''}
        <h3>Source conversations <span>${source.length}</span></h3>
        <div class="graph-source-list">${source.map(t=>open(t,'graph-source')).join('')}</div>
        <button class="text graph-return">${icon('graph',16)} Back to tree</button>`;
    }

    function activate(toggle) {
      byTopic = toggle;
      chooseRoot();
    }
    function showDetails(selector) {
      if (matchMedia('(max-width: 920px)').matches) {
        details.focus({preventScroll:true});
        details.scrollIntoView({block:'start'});
      } else $(selector)?.focus({preventScroll:true});
    }
    threshold.onchange = ()=>{ minCount = Number(threshold.value); compute(); };
    focus.onchange = ()=>chooseRoot(focus.value);
    $('#graph-mode-topics').onclick = ()=>activate(true);
    $('#graph-mode-people').onclick = ()=>activate(false);
    $('#graph-export').onclick = ()=>{
      const file = new Blob([JSON.stringify({minCount,...graph},null,2)],{type:'application/json'});
      const url = URL.createObjectURL(file);
      const download = document.createElement('a');
      download.href = url;
      download.download = 'intellibox-graph.json';
      download.click();
      setTimeout(()=>URL.revokeObjectURL(url),1000);
    };
    host.addEventListener('click',event=>{
      const b = event.target.closest('button');
      if (!b) return;
      if (b.dataset.related) {
        byTopic = true;
        chooseRoot(b.dataset.related);
        $('.graph-root')?.focus();
        $('.graph-controls').scrollIntoView({block:'nearest'});
      } else if (b.id==='graph-pivot' && chosen) {
        byTopic = !byTopic;
        chooseRoot(chosen.node.id,focusId);
        $('.graph-root')?.focus();
      } else if (b.id==='graph-prev'||b.id==='graph-next') {
        page += b.id==='graph-prev' ? -1 : 1;
        selectedId = undefined;
        draw();
        $('.graph-branch')?.focus();
      } else if (b.classList.contains('graph-root')) {
        selectedId = undefined;
        draw();
        showDetails('.graph-root');
      } else if (b.hasAttribute('data-branch')) {
        selectedId = links[page*PAGE+Number(b.dataset.branch)].node.id;
        draw();
        showDetails('.graph-branch[aria-pressed=true]');
      } else if (b.id==='graph-lower') {
        minCount = 1;
        threshold.value = minCount;
        compute();
        focus.focus();
      } else if (b.classList.contains('graph-return')) {
        ($('.graph-branch[aria-pressed=true]') || $('.graph-root') || threshold).focus();
      }
    });
    compute();
  }
  function focusPerson(email) {
    byTopic = false;
    focusId = 'person:'+email.toLowerCase().trim();
    selectedId = undefined;
  }
  return {mount,focusPerson};
};
