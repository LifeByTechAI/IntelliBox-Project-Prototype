'use strict';
(() => {
  const {ME,DAY,iso,latest,derive,find,fresh,action,addMessage}=Mailbox;
  const $ = s=>document.querySelector(s);
  const html = value => String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const brand='IntelliBox';
  const storageKey='intellibox.mailbox.v1';
  const clock=()=>Date.now()+db.offset;
  let db,groups,visible=[],current,filter='all',page='inbox',sort='default',selected=null;
  let query='',expanded=false,reading=false,saved=true,toastTimer,composer;
  const shortDate = new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric'});
  const time = new Intl.DateTimeFormat('en-US',{hour:'numeric',minute:'2-digit'});
  const longDate = new Intl.DateTimeFormat('en-US',{dateStyle:'medium',timeStyle:'short'});
  const when=at=>longDate.format(new Date(at));
  const stamp=at=>{
    const date=new Date(at), now=new Date(clock());
    if(date.toDateString()===now.toDateString()) return time.format(date);
    now.setDate(now.getDate()-1);
    return date.toDateString()===now.toDateString()?'Yesterday':shortDate.format(date);
  };
  const qty=(n,s)=>n+' '+s+(n===1?'':'s');
  const dayWindow=()=>qty(db.settings.waitDays,'day');
  const folders={inbox:'Inbox',follow:'Follow-ups',starred:'Starred',snoozed:'Snoozed',archive:'Archive',
    promotions:'Promotions',spam:'Spam',insight:'Insights',lab:'Thread lab',graph:'Conversation graph',settings:'Rules',all:'Search results'};
  const chips={reply:'Your turn',waiting:'Waiting',clear:'No action',due:'Due now'};
  function button(act,label,ico='',cl='',attrs=''){
    return `<button type="button" class="${cl}" data-act="${act}" ${attrs}>${ico?icon(ico):''}${label}</button>`;
  }
  const tool=(act,label,ico,cl='',attrs='')=>button(act,'',ico,'square '+cl,`aria-label="${html(label)}" title="${html(label)}" ${attrs}`);
  const lab=createThreadLab({html,qty,when,ME});
  const pill=(state,label)=>`<span class="pill ${state}">${label||chips[state]}</span>`;
  const avatar=name=>{
    const initials=name.split(/\s+/).slice(0,2).map(w=>w[0]).join('').toUpperCase();
    const hue = name==='You'?'me':name==='Maya Chen'?1:[...name].reduce((n,s)=>n+s.charCodeAt(0),0)%7;
    return `<span aria-hidden="true" class="avatar hue${hue}">${html(initials)}</span>`;
  };
  const graph=createGraphView({html,qty,avatar});
  function notice(text) {
    clearTimeout(toastTimer);
    $('#toast').textContent=text;
    $('#toast').classList.add('show');
    toastTimer=setTimeout(()=>$('#toast').classList.remove('show'),3400);
  }
  function save(){
    try {localStorage.setItem(storageKey,JSON.stringify(db));}
    catch {saved=false;notice('Changes will last until this tab closes. Browser storage is unavailable.');}
  }
  try {
    const stored=localStorage.getItem(storageKey);
    const raw=JSON.parse(stored ?? localStorage.getItem('threadline.mailbox.v1'));
    if(raw?.version===1 && Array.isArray(raw.messages)){
      db=raw;
      if(stored===null) save();
    }
  } catch {saved=false;}
  if(!db){db=fresh();save();}
  const isMobile=()=>matchMedia('(max-width:780px)').matches;

  function navigation(){
    const nav=(key,ico=key)=>{
      const count=groups[key]?.length;
      return button('folder',`<span>${folders[key]}</span>${count?`<span class="count">${count}</span>`:''}`,ico,
        'nav '+(page===key?'active':''),`data-page="${key}" ${page===key?'aria-current="page"':''}`);
    };
    $('#sidebar').innerHTML=`
      <div class="brand"><img src="intellibox.svg" alt="" width="32" height="32">${brand}</div>
      ${button('compose','Compose','pencil','primary compose')}
      <nav aria-label="Mailbox">
        ${nav('inbox')}${nav('follow')}${nav('starred','star')}${nav('snoozed','clock')}${nav('archive')}
        <h2>Filtered</h2>
        ${nav('promotions','tag')}${nav('spam')}
        <h2>Workspace</h2>
        ${nav('graph')}${nav('lab')}${nav('insight')}${nav('settings')}
      </nav>
      <div class="self">${avatar('You')}<div><strong>My mailbox</strong><small>${ME}</small></div></div>`;
    $('#timer').innerHTML=icon('forward',16)+(db.offset?'+ '+qty(db.offset/DAY,'day'):'Advance day');
    $('#mode').textContent=saved?'Offline demo':'Session only';
  }
  $('#top').innerHTML=`
    ${tool('nav','Open menu','menu','hamburger')}
    <label class="search">${icon('search',19)}<input id="search" aria-label="Search all mail" placeholder="Search all mail" autocomplete="off"><kbd>/</kbd></label>
    <div class="toptools"><span id="mode">Offline demo</span>
    <button id="timer" data-act="advance" title="Advance the demo clock by one day"></button>
    ${button('incoming','Simulate email','arrive','secondary simulate')}</div>`;
  const search=$('#search');

  function listHeading(){
    const filters=['all','reply','waiting'];
    const items=filters.map(k=>button('filter',k==='all'?'All':chips[k],'',k===filter?'chosen':'',`data-id="${k}" aria-pressed="${k===filter}"`)).join('');
    return `<div class="list-head"><div class="row"><h1>${folders[page]} <span>${visible.length}</span></h1>
      ${tool('sort','Sort conversations','sort',sort!=='default'?'tinted':'')}</div>
      ${['inbox','all','starred','follow','archive'].includes(page)?`<div class="filter">${items}</div>`:''}</div>`;
  }
  function listItem(t) {
    const msg=latest(t);
    const badge=t.due?pill('due'):t.folder==='snoozed'?pill('clear',stamp(t.until)):['promotions','spam','archive'].includes(t.folder)?'':pill(t.state);
    return `<button class="item ${t.id===selected?'selected':''}" data-act="open" data-id="${html(t.id)}" ${t.id===selected?'aria-current="true"':''}>
      ${avatar(t.name)}
      <span class="preview">
        <span class="row"><strong>${html(t.name)}</strong><time>${stamp(t.lastAt)}</time></span>
        <span class="subject">${html(t.subject)}</span>
        <span class="snippet">${msg.from===ME?'You · ':''}${html(msg.body)}</span>
        <span class="badges">${badge}${t.star?icon('star',14):''}${db.drafts[t.id]?'<span class="draft">Draft</span>':''}</span>
      </span></button>`;
  }
  function empty(title,detail,ico='inbox'){
    return `<div class="empty">${icon(ico,30)}<strong>${title}</strong><p>${detail}</p>${button('home','Back to inbox','','secondary')}</div>`;
  }
  const statusText={inbox:'New messages will appear here.',follow:'No reminders or replies due right now.',
    starred:'Star a conversation to keep it here.',snoozed:'Set a reminder from the clock in any conversation.',
    all:'Search by contact, subject or message text.',spam:'Messages caught by spam rules will appear here.'};
  function toolbar(t){
    const idx=visible.indexOf(t);
    const archived=t.folder==='archive';
    const filtered=['promotions','spam'].includes(t.folder);
    const blocked=db.settings.blocked.includes(t.email);
    const restore=blocked?'unblock':filtered||archived||t.folder==='snoozed'?'restore':'archive';
    return `<div class="readerbar">
      ${tool('back','Back to list','back','mobile-back')}
      ${tool('star',t.star?'Remove star':'Star conversation','star',t.star?'gold':'')}
      ${tool(restore,blocked?'Unblock sender':restore==='restore'?'Move to inbox':'Archive',restore==='archive'?'archive':'restore')}
      ${filtered?'':tool('snooze','Snooze or set a reminder','clock')}
      ${tool('more','More options','more')}
      <div class="pager"><span>${idx+1} of ${visible.length}</span>
        ${tool('prev','Previous conversation','prev','',idx<1?'disabled':'')}
        ${tool('next','Next conversation','next','',idx+1===visible.length?'disabled':'')}</div>
    </div>`;
  }
  function correspondence(t){return groups.all.filter(other=>other.email===t.email && other.id!==t.id);}
  const rate=t=>t.stats.total?`${t.stats.percent}%`:'—';
  const fraction=t=>t.stats.total?`${t.stats.hits} of ${t.stats.total} within ${dayWindow()}`:'No completed reply windows yet';
  function context(t){
    if(['spam','promotions'].includes(t.folder))return `<div class="callout warning">${icon('info')}<div><strong>${folders[t.folder]}</strong><p>${html(t.reason)}</p></div>
    ${db.settings.blocked.includes(t.email)?button('unblock','Unblock','','text'):button('restore','Move to inbox','','text')}</div>`;
    const history=correspondence(t);
    const hasStats=t.stats.total>0;
    return `<section class="context" aria-label="Conversation context">
      <button class="evidence" data-act="history">
        <span class="percent">${rate(t)}</span><span class="explain"><strong>Reply rate</strong><small>${fraction(t)}</small></span>
        <span class="past">${icon('history',16)} ${qty(history.length,'related thread')} ${icon('next',14)}</span>
      </button>
      ${t.commitment&&t.commitment!==t.question?`<div class="promise">${icon('calendar',16)} <span>${html(t.commitment)}</span></div>`:''}
      ${!hasStats&&!history.length?'<small class="nohistory">Reply history appears after earlier conversations mature.</small>':''}
    </section>`;
  }

  function message(m) {
    const self=m.from===ME;
    return `<article class="message">
      <div class="sender">${avatar(self?'You':m.name)}<div><strong>${self?'You':html(m.name)}</strong>
      <small>${html(self?'To '+m.to:m.from)}</small></div>
      <time title="${when(m.at)}">${shortDate.format(new Date(m.at))}, ${time.format(new Date(m.at))}</time></div>
      <p>${html(m.body)}</p></article>`;
  }
  function reader(t){
    if(!t)return empty('No conversation selected','Choose a message from your list.','mail');
    const history=t.messages.slice(0,-1);
    const filtered=['spam','promotions'].includes(t.folder);
    const status=t.due?pill('due','Follow-up due'):filtered?'':pill(t.state);
    const wake=t.folder==='snoozed'?t.until:t.reminder;
    return `${toolbar(t)}<div class="paper">
      <div class="subject-line"><h2>${html(t.subject)}</h2>${status}</div>
      ${wake&&t.folder!=='archive'&&!filtered?`<button class="timing" data-act="snooze">${icon('clock',15)}${t.folder==='snoozed'?'Snoozed until':'Reminder'} ${when(wake)}</button>`:''}
      ${context(t)}
      <div class="thread-tools">
        ${history.length?`<button class="toggle" data-act="expand" aria-expanded="${expanded}">${icon('history',15)} ${expanded?'Hide':'Show'} ${qty(history.length,'earlier message')}${icon('down',14)}</button>`:''}
        ${button('why','Why grouped','lab','text','aria-haspopup="dialog"')}
      </div>
      ${expanded?history.map(message).join(''):''}
      ${message(latest(t))}
      ${filtered?'':`<form id="reply">
        <textarea maxlength="5000" aria-label="Reply to ${html(t.name)}" rows="3" placeholder="Reply to ${html(t.name.split(' ')[0])}…">${html(db.drafts[t.id]||'')}</textarea>
        <div class="row replybar"><span id="draftstate">Local only · No email is sent</span><button class="primary" type="submit">${icon('reply',16)} Add reply</button></div>
      </form>`}
    </div>`;
  }
  function mainView(keepPosition=true){
    const oldScroll=(keepPosition&&$('.items')?.scrollTop)||0;
    if(page==='graph'||page==='lab'||page==='insight'||page==='settings'){
      $('#main').className='single';
      if(page==='graph')graph.mount($('#main'),groups.all);
      else if(page==='lab')lab.mount($('#main'));
      else $('#main').innerHTML=page==='insight'?dashboard():settings();
      if(!keepPosition)$('#main').scrollTop=0;
      return;
    }
    $('#main').className=reading?'reading':'';
    $('#main').innerHTML=`<section class="threadlist" aria-label="Conversations">${listHeading()}
      <div class="items">${visible.length?visible.map(listItem).join(''):empty(filter==='all'?'All clear':'No matches',filter==='all'?statusText[page]||'This folder is empty.':'Try another filter.')}</div>
      </section><section class="reader" aria-label="Reading pane">${current?reader(current):'<div class="blank">'+icon('mail',52)+'</div>'}</section>`;
    $('.items').scrollTop=oldScroll;
  }

  function render(keepPosition=true){
    groups=derive(db);
    visible=find(groups[page]||[],query,filter,sort);
    current=visible.find(t=>t.id===selected)||visible[0]||null;
    if(current?.id!==selected) expanded=false;
    selected=current?.id||null;
    document.title=folders[page]+' — '+brand;
    navigation();mainView(keepPosition);
  }
  function go(folder,id=null){
    page=folder; filter='all';sort='default';expanded=false;reading=!!id;selected=id;
    query='';search.value='';closeMenu();render(false);
    if(id)focusRow();
  }
  function focusRow(){
    $('.selected')?.scrollIntoView({block:'nearest'});
  }
  function openThread(id){
    const t=groups.all.find(t=>t.id===id);
    if(!t)return;
    if(!visible.some(v=>v.id===id)){go(t.folder,id);return;}
    selected=id;expanded=false;reading=true;render();focusRow();
  }
  function settings(){
    const settings=db.settings;
    return `<section class="overview"><h1>Rules</h1><p>These settings apply to this browser only.</p>
      <section class="panel">
        <h2>Follow-ups</h2>
        <div class="setting"><div><strong>Response window</strong><p>A request becomes due after this many days of silence. Changing this also recalculates historical reply rates.</p></div>
        <select id="days" aria-label="Response window">${[1,2,3,5,7,14].map(n=>`<option value="${n}" ${settings.waitDays===n?'selected':''}>${qty(n,'day')}</option>`).join('')}</select></div>
        <div class="setting"><div><strong>Demo time</strong><p>${when(clock())}. Advancing time affects all reminders in this mailbox.</p></div>
        ${button('advance','Advance one day','forward','secondary')}</div>
      </section>
      <section class="panel">
        <h2>Mail sorting</h2>
        <label class="setting"><span><strong>Separate promotions</strong><small>Move bulk offers and newsletters to Promotions. Spam filtering stays on.</small></span>
        <input id="promo" type="checkbox" ${settings.promoFilter?'checked':''}></label>
        <div class="setting"><div><strong>Blocked senders</strong><p>Blocked mail goes to Spam. Open a conversation and choose More options to block its sender.</p></div></div>
        ${settings.blocked.map(e=>`<div class="setting"><span>${html(e)}</span>${button('allow','Unblock','','secondary',`data-id="${html(e)}"`)}</div>`).join('')}
      </section>
      <section class="panel"><h2>Local data</h2><div class="setting"><p>This demo uses fictional mail. Messages and reminders stay in the current browser. Resetting removes all of your demo changes.</p>${button('reset','Reset demo','reset','secondary')}</div></section>
    </section>`;
  }
  function dashboard(){
    const box=groups.inbox;
    const waiting=find(box,'','waiting'), reply=find(box,'','reply');
    const card=(title,n,ic,key)=>button('metric',`<span>${title}</span><strong>${n}</strong>`,ic,'metric',`data-id="${key}"`);
    const seen=new Set();
    const rates=box.filter(t=>{
      if(seen.has(t.email)||!t.stats.total)return false;
      seen.add(t.email);return true;
    }).sort((a,b)=>b.stats.percent-a.stats.percent);
    return `<section class="overview"><h1>Insights</h1>
      <p>${qty(db.messages.length,'message')} across ${qty(groups.all.length,'conversation')}. Updated ${when(clock())}.</p>
      <div class="metrics">
        ${card('Your turn',reply.length,'reply','reply')}${card('Waiting',waiting.length,'clock','waiting')}
        ${card('Due now',groups.follow.length,'follow','follow')}${card('Spam filtered',groups.spam.length,'spam','spam')}
      </div>
      <div class="dashgrid">
        <div class="queues">
        <section class="panel"><h2>Follow-ups due</h2><p>Open a conversation to reply or schedule a reminder.</p>
        ${groups.follow.map(t=>`<button class="contact" data-act="jump" data-id="${html(t.id)}">${avatar(t.name)}<span><strong>${html(t.name)}</strong><small>${html(t.subject)}</small></span><small>${qty(t.days,'day')} ago</small></button>`).join('')||'<p>Nothing due right now.</p>'}</section>
        <section class="panel"><h2>Waiting for a reply</h2><p>Your latest requests, starting with the oldest.</p>
        ${waiting.toReversed().map(t=>`<button class="contact asked" data-act="jump" data-id="${html(t.id)}"><span><strong>${html(t.name)}</strong><small>${html(t.question)}</small></span>${t.due?pill('due'):icon('next',16)}</button>`).join('')||'<p>No outstanding requests.</p>'}</section>
        </div>
        <section class="panel"><h2>Reply rates</h2><p>Replies within ${dayWindow()} in earlier conversations with current contacts. Select a contact for details.</p>
        ${rates.map(t=>`<button class="contact rate" data-act="inspect" data-id="${html(t.id)}"><span><strong>${html(t.name)}</strong><small>${t.stats.hits} of ${t.stats.total} threads</small></span>
          <progress value="${t.stats.percent}" max="100" aria-label="Reply rate"></progress><b>${rate(t)}</b></button>`).join('')||'<p>No history available yet.</p>'}
        </section>
      </div></section>`;
  }
  const dialog=$('#dialog');
  function show(title,body){
    dialog.innerHTML=`<div class="row dialoghead"><h2 id="dialogTitle">${html(title)}</h2>${tool('close','Close','close')}</div><div class="inner">${body}</div>`;
    if(!dialog.open)dialog.showModal();
    dialog.querySelector('[autofocus]')?.focus();
  }
  const option=(act,title,ico,id='',detail='',cl='')=>button(act,`<span>${html(title)}${detail?`<small>${html(detail)}</small>`:''}</span>`+icon('next',15),ico,'option '+cl,`data-id="${html(id)}"`);
  function history(t){
    const prev=correspondence(t);
    show('History with '+t.name,`
      <div class="callout"><strong>${t.stats.total?rate(t)+' reply rate':'No reply rate yet'}</strong><p>${t.stats.total?`${t.stats.hits} of ${t.stats.total} earlier conversations got a reply within ${dayWindow()} of your first message.`:'This contact has no earlier conversations with a complete response window.'}</p></div>
      <p>Each eligible conversation counts once. The rate excludes the selected thread, bulk mail and incomplete windows. It describes the past and doesn’t predict a specific reply.</p>
      ${t.question?`<h3>Current request</h3><p>${html(t.question)}</p>`:''}
      <h3>Other conversations</h3>
      ${prev.map(o=>option('jump',o.subject,'mail',o.id,shortDate.format(new Date(o.lastAt))+' · '+qty(o.messages.length,'message'))).join('')||'<p>No other conversations.</p>'}`);
  }
  function showSchedule(t){
    show('Remind me',`<form id="schedule">
      <p>Choose when to revisit “${html(t.subject)}”.</p>
      <label>When<select name="delay">${[1,2,3,5,7,14].map(n=>`<option value="${n}">${n===1?'Tomorrow':'In '+n+' days'} · ${shortDate.format(new Date(clock()+n*DAY))}</option>`).join('')}</select></label>
      <label class="checkbox"><input name="hide" type="checkbox" checked> Snooze until the reminder is due</label>
      <p>When it’s due, the conversation appears in Follow-ups. A new message clears the reminder.</p>
      <div class="row">${t.reminder||t.folder==='snoozed'?button('clear-reminder','Clear reminder','','text'):'<span></span>'}
      <button class="primary">Set reminder</button></div></form>`);
  }
  function compose(incoming,thread=null){
    composer={incoming,thread};
    const example=incoming?`<div class="presets">${['Question','Offer','Spam'].map(k=>button('sample',k,'','secondary',`data-id="${k}"`)).join('')}</div>`:'';
    show(thread?'Simulate a response':incoming?'Simulate email':'New message',`
      <form id="newMail">
      <p>Use made-up details only. This local mailbox never sends email.</p>
      ${thread?`<div class="callout">From ${html(thread.name)} · ${html(thread.subject)}</div>`:
        example+(incoming?'<label>Sender name<input name="sender" maxlength="70" placeholder="Casey Bell" required></label>':'')+
        `<label>${incoming?'From':'To'}<input type="email" name="email" required maxlength="120" placeholder="casey@studio.test" aria-describedby="fake"></label>
        <small id="fake">Only fictional .test addresses are accepted.</small>
        <label>Subject<input name="subject" required maxlength="130"></label>`}
      <label>Message<textarea name="body" required rows="5" maxlength="5000" placeholder="Write a message…"></textarea></label>
      <div id="err" role="alert"></div><div class="row">${button('close','Cancel','','secondary')}<button class="primary">${icon(incoming?'arrive':'send',16)}${incoming?'Add to mailbox':'Save as sent'}</button></div></form>`);
  }
  const samples={
    Question:['Casey Bell','casey@studio.test','New poster sizes','Can you confirm the final dimensions for the two posters? I’ll share the artwork by Friday.'],
    Offer:['Corner Market','offers@corner.test','Studio furniture sale','Enjoy 20% off studio desks this weekend. Shop now or unsubscribe.'],
    Spam:['Prize Desk','prize@draw.test','Jackpot winner','You have won a prize. Claim your prize today!']
  };
  function commit(msg){
    dialog.close();save();render();
    if(!current&&reading){reading=false;$('#main').classList.remove('reading');}
    if(msg&&saved)notice(msg);
  }
  function closeMenu(){
    $('#shell').classList.remove('menu-open');$('#curtain').hidden=true;
  }
  function handleChange(evt) {
    if(evt.target.id==='days'){db.settings.waitDays=Number(evt.target.value);commit('Response window updated');}
    if(evt.target.id==='promo'){db.settings.promoFilter=evt.target.checked;commit('Sorting rules updated');}
  }
  document.addEventListener('change',handleChange);
  search.addEventListener('input',()=>{
    query=search.value.trim();page=query?'all':'inbox';filter='all';sort='default';reading=false;render(false);
  });
  document.addEventListener('input',evt=>{
    if(evt.target.matches('#reply textarea')){
      db.drafts[current.id]=evt.target.value;
      save();
      $('#draftstate').textContent=saved?'Draft saved locally':'Draft in memory';
    }
  });
  document.addEventListener('submit',evt=>{
    evt.preventDefault();
    const f=evt.target,fields=new FormData(f);
    if(f.id==='schedule'){
      const end=clock()+Number(fields.get('delay'))*DAY;
      if(fields.has('hide'))action(db,current,'snooze',end);
      else action(db,current,'restore');
      action(db,current,'remind',end);
      reading=false;commit('Reminder set for '+when(end));return;
    }
    if(f.id==='reply'||f.id==='newMail'){
      const replying=f.id==='reply';
      const payload=replying?{thread:current,body:f.querySelector('textarea').value}:
        {...composer,name:fields.get('sender'),email:fields.get('email'),subject:fields.get('subject'),body:fields.get('body')};
      try{
        const id=addMessage(db,payload);
        dialog.close();save();groups=derive(db);
        const t=groups.all.find(v=>v.id===id);
        go(t.folder,id);if(saved)notice(payload.incoming?'Filed in '+folders[t.folder]:'Saved locally. No email sent.');
      }catch(error){
        if(replying)notice(error.message);
        else $('#err').textContent=error.message;
      }
    }
  });
  function run(act,id,b){
    const t=current;
    switch(act){
      case 'nav': $('#shell').classList.add('menu-open');$('#curtain').hidden=false;return;
      case 'close-nav':closeMenu();return;
      case 'home':return go('inbox');
      case 'folder':
        go(b.dataset.page);
        if(page==='lab')$('#lab-title').focus();
        if(page==='graph')$('#graph-title').focus();
        return;
      case 'metric':
        if(['waiting','reply'].includes(id)){go('inbox');filter=id;render(false);}
        else go(id);
        return;
      case 'close':dialog.close();return;
      case 'open': return openThread(id);
      case 'jump':dialog.close();return openThread(id);
      case 'inspect':return history(groups.all.find(v=>v.id===id));
      case 'filter':filter=id;reading=false;return render(false);
      case 'back':reading=false;$('#main').className='';return focusRow();
      case 'next':case 'prev':{
        const target=visible[visible.indexOf(t)+(act==='next'?1:-1)];
        if(target)openThread(target.id);
        return;
      }
      case 'compose':closeMenu();return compose(false);
      case 'incoming':return compose(true);
      case 'response':return compose(true,t);
      case 'sample':{
        const f=$('#newMail');
        ['sender','email','subject','body'].forEach((field,i)=>f.elements[field].value=samples[id][i]);
        return;
      }
      case 'advance':
        db.offset+=DAY;
        return commit('Demo date advanced to '+shortDate.format(new Date(clock())));
      case 'expand':{
        expanded=!expanded;
        $('.reader').innerHTML=reader(t);$('.toggle')?.focus({preventScroll:true});return;
      }
      case 'history':return history(t);
      case 'why':return show('Why grouped',lab.inspect(t,groups.all));
      case 'contact-graph':
        dialog.close();graph.focusPerson(t.email);go('graph');
        $('#graph-title').focus();return;
      case 'sort':
        return show('Sort conversations',[['default','Folder default'],['recent','Newest first'],['oldest','Oldest first'],['rate','Highest reply rate']].map(([k,v])=>option('order',v,sort===k?'check':'sort',k)).join(''));
      case 'order':sort=id;dialog.close();return render(false);
      case 'more':
        return show('Conversation options',
          option('response','Simulate a reply from '+t.name,'arrive')+
          option('history','View contact history','history')+
          (MailGraph.eligibleThread(t)?option('contact-graph','View contact in graph','graph'):'')+
          (db.restored.includes(t.id)?option('refilter','Use automatic sorting','reset'):'')+
          (db.settings.blocked.includes(t.email)?option('unblock','Unblock sender','mail'):option('block','Block sender','spam','',t.email))+
          `<p>${html(t.reason)}</p>`);
      case 'snooze':return showSchedule(t);
      case 'clear-reminder':
        action(db,t,'restore');action(db,t,'remind',0);
        return commit('Reminder cleared');
      case 'allow':action(db,{email:id},'unblock');return commit('Sender unblocked');
      case 'archive':case 'restore':case 'star':case 'block':case 'unblock':case 'refilter':
        action(db,t,act);if(act!=='star') reading=false;
        return commit({archive:'Conversation archived',restore:'Moved to inbox',block:'Sender blocked',
          unblock:'Sender unblocked',refilter:'Automatic sorting restored'}[act]);
      case 'reset':
        return show('Reset this demo?',`<p>All simulated messages, drafts and rule changes you added will be removed. The original sample mailbox will be restored.</p><div class="row">${button('close','Cancel','','secondary')}${button('confirm-reset','Reset demo','reset','primary')}</div>`);
      case 'confirm-reset':
        db=fresh();dialog.close();save();go('inbox');return notice('Sample mailbox restored');
    }
  }
  document.addEventListener('click',e=>{
    const btn=e.target.closest('button[data-act]');
    if(btn&&!btn.disabled)run(btn.dataset.act,btn.dataset.id,btn);
  });
  document.addEventListener('keydown',e=>{
    if(dialog.open||e.ctrlKey||e.metaKey||e.altKey)return;
    if(e.key==='Escape'){
      if(!$('#curtain').hidden)closeMenu();
      else if(query)go('inbox');
      else if(reading&&isMobile())run('back');
      return;
    }
    if(/TEXTAREA|INPUT|SELECT/.test(e.target.tagName))return;
    if(e.key==='/'){e.preventDefault();search.focus();return;}
    if(!current)return;
    if(e.key==='j'||e.key==='k')run(e.key==='j'?'next':'prev');
  });
  render();
})();
