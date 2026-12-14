'use strict';
(() => {
  const DAY = 86400000;
  const ME = 'me@example.test';
  const iso = ms => new Date(ms).toISOString();
  const latest = t => t.messages.at(-1);
  function fresh(at=Date.now()) {
    const messages = ThreadDemo.makeMessages(iso(at));
    const archive = ThreadEngine.analyze(messages, {}, iso(at)).filter(t => t.days > 14 && t.folder === 'inbox').map(t=>t.id);
    return {version:1, messages, archive, snooze:{}, restored:[], reminders:{}, stars:[],
      offset:0, settings:{waitDays:3,promoFilter:true,blocked:[]}, drafts:{}, next:1};
  }

  function toggle(list, id, enabled) {
    const idx = list.indexOf(id);
    if (enabled && idx < 0) list.push(id);
    if (!enabled && idx >= 0) list.splice(idx,1);
  }

  // Folder overrides stay separate from the source message and classifier.
  function derive(db, now=Date.now()+db.offset) {
    const all = ThreadEngine.analyze(db.messages,db.settings,iso(now));
    const groups = {inbox:[], follow:[], starred:[], snoozed:[], archive:[], spam:[], promotions:[], all};
    for (const t of all) {
      const blocked = db.settings.blocked.includes(t.email);
      t.star = db.stars.includes(t.id);
      t.reminder = db.reminders[t.id];
      t.until = db.snooze[t.id];
      if (!blocked && db.restored.includes(t.id)) {
        t.folder = 'inbox';
        t.reason = 'Moved to the inbox manually';
      }
      if (t.folder === 'inbox') {
        if (db.archive.includes(t.id)) t.folder = 'archive';
        else if (t.until > now) t.folder = 'snoozed';
      }
      const active = t.folder === 'inbox';
      t.due = active && (t.reminder ? t.reminder <= now : t.due);
      t.when = t.reminder || (Date.parse(t.lastAt) + db.settings.waitDays * DAY);
      if (t.due) groups.follow.push(t);
      if (t.star) groups.starred.push(t);
      groups[t.folder].push(t);
    }
    groups.follow.sort((a,b) => a.when-b.when);
    groups.snoozed.sort((a,b) => a.until-b.until);
    return groups;
  }

  function find(threads,query,filter='all',sort='default') {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    let list = threads.filter(t => filter==='all' || (filter==='due' ? t.due : t.state===filter));
    if (words.length) list = list.filter(t=>{
      const haystack = [t.name,t.email,t.subject,...t.messages.map(m=>m.body)].join(' ').toLowerCase();
      return words.every(w=>haystack.includes(w));
    });
    if (sort==='oldest') list.sort((a,b)=>a.lastAt.localeCompare(b.lastAt));
    if (sort==='recent') list.sort((a,b)=>b.lastAt.localeCompare(a.lastAt));
    if (sort==='rate') list.sort((a,b)=>(b.stats.percent??-1)-(a.stats.percent??-1));
    return list;
  }

  function action(db,t,op,value) {
    switch(op){
      case 'star': toggle(db.stars,t.id,!t.star); break;
      case 'archive':
        delete db.snooze[t.id]; delete db.reminders[t.id]; toggle(db.archive,t.id,true); break;
      case 'restore':
        delete db.snooze[t.id]; toggle(db.archive,t.id,false);
        if (['spam','promotions'].includes(t.folder)) toggle(db.restored,t.id,true);
        break;
      case 'remind':
        if(value) db.reminders[t.id]=value;
        else delete db.reminders[t.id];
        break;
      case 'snooze':
        toggle(db.archive,t.id,false); db.snooze[t.id]=value; break;
      case 'block': toggle(db.settings.blocked,t.email,true); break;
      case 'unblock': toggle(db.settings.blocked,t.email,false); break;
      case 'refilter': toggle(db.restored,t.id,false); break;
      default: throw Error('Unknown mailbox operation');
    }
  }

  function addMessage(db,{thread,incoming=false,email,name,subject,body},now=Date.now()+db.offset) {
    email=(thread?.email || email || '').toLowerCase().trim();
    subject=(thread?.subject || subject || '').trim();
    if (!/^[a-z0-9._+-]+@[a-z0-9.-]+\.test$/.test(email) || email===ME) throw Error('Use a fictional address ending in .test, other than your own.');
    if (!subject || !body.trim()) throw Error('Enter a subject and a message.');
    const id = 'local-'+db.next++;
    db.messages.push({id,from:incoming?email:ME,to:incoming?ME:email,
      name:incoming?(thread?.name || name?.trim() || email.split('@')[0]):'You',
      subject:thread?'Re: '+subject:subject, at:iso(now),replyTo:thread?latest(thread).id:null,body:body.trim()});
    if (thread) {
      toggle(db.archive,thread.id,false);
      delete db.reminders[thread.id]; delete db.snooze[thread.id];
      if (!incoming) delete db.drafts[thread.id];
    }
    return thread?.id||id;
  }
  globalThis.Mailbox = {ME,DAY,iso,latest,derive,find,fresh,action,addMessage};
})();
