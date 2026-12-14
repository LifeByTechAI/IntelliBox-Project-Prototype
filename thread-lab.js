'use strict';

// The inspector and the lab read identical evidence from the mailbox engine.
// The sample messages are analyzed separately and never enter browser storage.
globalThis.createThreadLab = ({html,qty,when,ME}) => {
  const labels={root:'New conversation',linked:'Linked',ambiguous:'Ambiguous',unmatched:'No match'};
  const reasons=list=>`<ul class="link-reasons">${list.map(reason=>`<li>${html(reason)}</li>`).join('')}</ul>`;

  function candidates(decision,describe){
    const matches=decision.alternatives.slice();
    if(decision.parentId){
      matches.unshift({id:decision.parentId,score:decision.score,reasons:decision.reasons});
    }
    return matches.map(candidate=>`
      <div class="link-choice ${candidate.id===decision.parentId?'winner':''}">
        <div class="choice-head">
          <strong>${candidate.id===decision.parentId?icon('check',16)+' Linked to ':''}${html(describe(candidate.id))}</strong>
          <b>Score ${html(candidate.score)}</b>
        </div>
        ${reasons(candidate.reasons)}
      </div>`).join('');
  }

  function inspect(thread,all){
    const byId=new Map(all.flatMap(t=>t.messages.map(m=>[m.id,m])));
    const describe=id=>{
      const m=byId.get(id);
      return m?`${m.subject} · ${when(m.at)}`:id;
    };
    return `<p>${html(thread.subject)} · ${qty(thread.messages.length,'message')}. Higher scores indicate stronger evidence.</p>
      ${thread.decisions.map((d,i)=>{
        const m=thread.messages[i];
        return `<details class="link-entry" ${i===thread.messages.length-1?'open':''}>
          <summary>
            <span><strong>${html(m.from===ME?'You':thread.name)}</strong><small>${when(m.at)}</small></span>
            <span class="pill ${d.status==='linked'?'reply':'clear'}">${labels[d.status]}</span>${icon('down',15)}
          </summary>
          <p class="link-sample">${html(String(m.body||'').slice(0,180))}${m.body?.length>180?'…':''}</p>
          ${!d.parentId?reasons(d.reasons):''}
          ${d.candidateCount?`<small>${qty(d.candidateCount,'candidate')} considered</small>`:''}
          ${candidates(d,describe)}
        </details>`;
      }).join('')}`;
  }

  const cases=[
    {label:'Older quote',ref:'Q-104'},
    {label:'Missing clues'},
    {label:'Quoted reply',quote:'Q-205',subject:true},
    {label:'Conflicting clues',ref:'Q-205',parent:'Q-104'}
  ];
  const defaults={ref:'none',quote:'none',parent:'none',subject:false,late:false};
  let state={...defaults,...cases[0]};
  const email='buyer@example.test';
  const subject='Revised quote';
  const requests=['Q-104','Q-205'].map((ref,i)=>({
    id:`sent-${i+1}`,from:ME,to:email,subject,replyTo:null,
    body:`Can you approve quote ${ref}?`,at:`2026-03-0${i+1}T10:00:00Z`
  }));
  const lookup=new Map([['Q-104',requests[0]],['Q-205',requests[1]]]);
  const describe=id=>id===requests[0].id?'Q-104':id===requests[1].id?'Q-205':'Reply';
  const select=(key,label,empty)=>`<label>${label}
    <select id="lab-${key}" name="${key}">
      <option value="none">${empty}</option>
      ${[...lookup.keys()].map(ref=>`<option>${ref}</option>`).join('')}
    </select>
  </label>`;

  function response(){
    const message={
      id:'reply',name:'Robin Shaw',from:email,to:ME,
      subject:state.subject?'Final approval':'Re: '+subject,
      body:state.ref==='none'?'Approved.':`Approved. Please go ahead with ${state.ref}.`,
      at:state.late?'2026-09-03T10:00:00Z':'2026-03-03T10:00:00Z'
    };
    if(lookup.has(state.parent))message.replyTo=lookup.get(state.parent).id;
    if(lookup.has(state.quote))message.body+='\n\n> '+lookup.get(state.quote).body;
    return message;
  }

  function renderResult(container){
    const reply=response();
    const threads=ThreadEngine.analyze([...requests,reply],{},'2026-12-31T12:00:00Z');
    const decision=threads.flatMap(t=>t.decisions).find(d=>d.id===reply.id);
    const linked=decision.status==='linked';
    const title=linked?`Reply linked to ${describe(decision.parentId)}`:'Reply kept separate';
    const waiting=threads.filter(t=>t.state==='waiting').map(t=>describe(t.id)).sort();
    container.dataset.status=decision.status;
    container.innerHTML=`
      <div class="lab-outcome ${linked?'':'uncertain'}">
        ${icon(linked?'complete':'alert',22)}
        <div><h2>${title}</h2><span>${qty(threads.length,'conversation')}${waiting.length?' · Waiting on '+waiting.join(' and '):''}</span></div>
      </div>
      <div class="lab-trace">
        <ol class="lab-timeline">
          ${requests.map((m,i)=>`<li class="${decision.parentId===m.id?'matched':''}">
            <small>Mar ${i+1} · You · ${subject}</small>
            <strong>${m.body}</strong>
          </li>`).join('')}
          <li class="inbound">
            <small>${state.late?'Sep':'Mar'} 3 · Robin Shaw · ${html(reply.subject)}</small>
            <strong>${html(reply.body.split('\n')[0])}</strong>
            ${state.quote!=='none'?`<blockquote>${html(lookup.get(state.quote).body)}</blockquote>`:''}
          </li>
        </ol>
        <div class="row"><h3>Match evidence</h3><small>${qty(decision.candidateCount,'candidate')}</small></div>
        ${linked?'':reasons(decision.reasons)}
        ${candidates(decision,describe)}
        <small>Scores reflect the weight of the evidence. A reply header takes priority.</small>
      </div>`;
  }

  function mount(container){
    container.innerHTML=`
      <section class="overview lab">
        <h1 id="lab-title" tabindex="-1">Thread lab</h1>
        <p>Two quotes, the same buyer and one subject line. Change the buyer’s reply to see which quote stays open.</p>
        <div class="lab-cases" role="group" aria-label="Try an example">
          ${cases.map((item,i)=>`<button class="secondary" type="button" data-case="${i}">${item.label}</button>`).join('')}
        </div>
        <div class="lab-grid">
          <section class="panel">
            <div class="row"><h2>Reply details</h2><button type="button" class="text" id="lab-reset">${icon('reset',16)} Reset</button></div>
            <div class="lab-controls">
              ${select('ref','Quote ID in the reply','No ID')}
              ${select('parent','Reply header points to','Missing header')}
              ${select('quote','Quoted message','No quoted text')}
              <label><input id="lab-subject" name="subject" type="checkbox">Change the subject</label>
              <label><input id="lab-late" name="late" type="checkbox">Reply six months later</label>
            </div>
            <p>This example runs locally and leaves your inbox unchanged.</p>
          </section>
          <section class="panel" id="lab-result" role="status" aria-label="Reconstruction result"></section>
        </div>
      </section>`;
    const presets=container.querySelectorAll('[data-case]');
    const controls=container.querySelector('.lab-controls');
    function refresh(){
      presets.forEach((btn,i)=>{
        const example={...defaults,...cases[i]};
        const selected=Object.keys(defaults).every(key=>state[key]===example[key]);
        btn.setAttribute('aria-pressed',String(selected));
      });
      renderResult(container.querySelector('#lab-result'));
    }
    function load(example){
      state={...defaults,...example};
      for(const control of controls.querySelectorAll('[name]')){
        control[control.type==='checkbox'?'checked':'value']=state[control.name];
      }
      refresh();
    }
    controls.addEventListener('change',({target})=>{
      state[target.name]=target.type==='checkbox'?target.checked:target.value;
      refresh();
    });
    presets.forEach((btn,i)=>btn.addEventListener('click',()=>load(cases[i])));
    container.querySelector('#lab-reset').addEventListener('click',()=>load(cases[0]));
    load(state);
  }

  return {inspect,mount};
};
