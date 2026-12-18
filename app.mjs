import {canonical, normalize, requireThat, sample, targetKey} from './records.mjs';
import {append, evaluate, preview} from './evaluator.mjs';
import {share} from './share.mjs';

const $ = s => document.querySelector(s);
const dialog = $('dialog'), panel = $('#panel');
const store = 'crop-rounds/record';
const iso = () => new Date().toISOString();
const purpose = t => t.purpose === 'water' ? 'Emitter flow' : 'Pest inspection';
const place = t => 'Bed ' + t.bed + ' · ' + t.section;
const label = t => place(t) + ' · ' + purpose(t) + ' · ' + t.run + ' v' + t.criteria;
const when = text => text.slice(0,16).replace('T',' ') + ' UTC';
const pretty = value => JSON.stringify(value,null,2);
function el(tag, text, cls) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (cls) node.className = cls;
  return node;
}
function error(err) {
  (dialog.open ? $('#error') : $('#message')).textContent = err.message;
}
function button(text, fn, cls='') {
  const b = el('button',text,cls);
  b.onclick = async () => {
    b.disabled = true;
    try { await fn(); } catch (e) { error(e); }
    finally { b.disabled = false; }
  };
  return b;
}
function open(title,...children) {
  $('#title').textContent = title;
  $('#error').textContent = '';
  panel.replaceChildren(...children);
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
}
$('#close').onclick = () => dialog.close();

let current, revision, view, untouched;
async function locked(fn) {
  requireThat(navigator.locks && crypto.subtle, 'Open on localhost in a modern browser with storage enabled.');
  return navigator.locks.request(store,fn);
}
function ensureCurrent(base) {
  requireThat(localStorage.getItem(store) === base, 'Record changed. Close and refresh before continuing.');
}
async function persist(base, record, message) {
  await locked(() => {
    ensureCurrent(base);
    localStorage.setItem(store,JSON.stringify({record, untouched:false}));
  });
  dialog.close();
  $('#message').textContent = message;
  await refresh();
}

function icon(type) {
  const box = el('span',undefined,'icon '+type);
  const svg = document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.setAttribute('width',24);
  svg.setAttribute('height',24);
  svg.setAttribute('aria-hidden',true);
  const path = document.createElementNS(svg.namespaceURI,'path');
  path.setAttribute('d',type==='water' ? 'M12 2C9 7 5 11 5 15a7 7 0 0014 0c0-4-4-8-7-13ZM9 15q0 3 3 3'
    : 'M5 18Q0 6 21 3Q21 23 5 18ZM3 21L16 8M10 14L15 14M12 12V8');
  path.setAttribute('stroke','currentColor');
  path.setAttribute('stroke-width','1.7');
  path.setAttribute('fill','none');
  svg.append(path);
  box.append(svg);
  return box;
}

function describe(value) {
  const problems = value.findings.map(f => label(f.target)+' · '+f.state+' since '+f.since+
    (f.until ? ' · revisit '+f.until : ''));
  return [label(value.target),value.observed,value.result,value.note,...problems].filter(Boolean).join(' · ');
}

function history(group, base, record) {
  const box = el('div',undefined,'box');
  box.append(el('strong',group.root+' · '+group.state));
  const actions = el('div',undefined,'actions');
  const value = group.value;
  if (value) {
    box.append(el('p',label(value.target)+' · '+when(value.observed)+' · '+value.result+' · '+value.note));
    actions.append(button('Correct',()=>draft(base,record,value.target,'correct',group),'outline'));
    for (const issue of group.findings) {
      const line = el('div');
      line.append(el('p',label(issue.target)+' · '+issue.state+' · first seen '+when(issue.since)));
      if (issue.state !== 'resolved') {
        for (const kind of ['defer','resolve']) {
          line.append(button(kind[0].toUpperCase()+kind.slice(1),
            () => draft(base,record,issue.target,kind,group),'outline'));
        }
      }
      box.append(line);
    }
  } else if (group.state === 'conflict') {
    group.heads.forEach((n,i) => {
      const v = n.value;
      box.append(el('p',(i+1)+'. '+describe(v)));
      actions.append(button('Keep '+(i+1), () => draft(base,record,v.target,'reconcile',group,n.key),'outline'));
    });
  }
  const detail = el('details');
  detail.append(el('summary','Evidence and history'),el('pre',pretty(group.nodes.map(n=>({key:n.key,...n.event})))));
  box.append(actions,detail);
  return box;
}

function card(row,base,record) {
  const item = el('li');
  const heading = el('div',undefined,'heading'), info = el('div',undefined,'info');
  info.append(el('h3',place(row)),el('div',purpose(row)+' · '+row.run+' v'+row.criteria,'sub'));
  const tags = el('div',undefined,'badges');
  const terms = {open:'Open issue',deferred:'Deferred',uncertain:'Review evidence',
    due:'Due',fresh:'Fresh',stale:'Stale','criteria-changed':'Earlier method'};
  for (const reason of row.reasons) tags.append(el('span',terms[reason], 'tag '+reason));
  info.append(tags);
  if (row.observed) info.append(el('small','Last check '+when(row.observed)));
  for (const issue of row.issues) {
    info.append(el('p','First seen '+when(issue.since)+(issue.state==='deferred' ?
      ' · Revisit '+when(issue.until) : ' · Follow up below'),'issues'));
  }
  const target = record.settings.targets.find(t => targetKey(t) === targetKey(row));
  heading.append(el('span',String(row.rank),'rank'),icon(row.purpose),info,
    button('Check',() => draft(base,record,target)));
  item.append(heading);
  if (row.related.length) {
    const detail = el('details');
    detail.append(el('summary',row.issues.length ? 'Manage issue & history' : 'Saved evidence & history'));
    for (const group of row.related) detail.append(history(group,base,record));
    item.append(detail);
  }
  return item;
}

let generation = 0;
async function refresh() {
  const number = ++generation;
  const raw = localStorage.getItem(store);
  const parsed = JSON.parse(raw);
  const record = normalize(parsed.record);
  const next = await evaluate(record,Date.now());
  if (number !== generation) return;
  const changed = raw !== revision || canonical(view.rows) !== canonical(next.rows);
  revision = raw;
  view = next;
  current = record;
  untouched = parsed.untouched === true;
  $('#clock').textContent = 'Evaluated '+when(view.asOf)+' · '+record.settings.freshMinutes+' min window';
  if (!changed) return;
  if (dialog.open && ['Excerpt preview','Farm records'].includes($('#title').textContent)) {
    open('Record updated',el('p','Time or saved data changed. Close and preview again.'));
  }
  $('#farm').textContent = record.farm;
  const due = view.rows.filter(r => r.status !== 'fresh' || r.reasons.includes('open')).length;
  $('#summary').textContent = due+' of '+view.rows.length+' need attention';
  $('#list').replaceChildren(...view.rows.map(r=>card(r,raw,record)));
  const warnings = view.groups.filter(g=> g.state !== 'ready' ||
    !view.rows.some(row => row.related.includes(g)));
  $('#warnings').replaceChildren(...warnings.map(g =>
    el('p',g.root+' · '+(g.state === 'ready' ? 'Outside current targets' : g.state)+'. See Records.','notice')));
  $('#records').disabled = $('#share').disabled = false;
}

function input(text, control) {
  const wrap = el('label',text);
  wrap.append(control);
  return wrap;
}
function draft(base, record, target, kind='check', group, choose) {
  $('#message').textContent = '';
  const selected = choose && group.heads.find(n=>n.key===choose).value;
  const note = el('textarea'), at = el('input'), until = el('input'), result = el('select');
  note.rows = 2;
  at.placeholder = until.placeholder = 'YYYY-MM-DDTHH:mm:ss.sssZ';
  result.add(new Option('Choose a result',''));
  result.add(new Option('Checked · no problem','ok'));
  result.add(new Option(target.purpose === 'water' ? 'Failing emitter' : 'Pest problem','fault'));
  const fields = [el('strong',label(target)),el('p','Draft · '+kind+' · Not saved','sub')];
  if (kind === 'check') {
    fields.push(el('p',target.purpose==='water' ? 'Check emitter flow throughout this section only.' :
      target.criteria===2 ? 'Inspect leaves, including their undersides, in this section.' : 'Inspect leaf tops in this section.'),
      input('Observed at (UTC)',at), button('Use current time',()=>{at.value=iso();},'outline'));
  } else fields.push(el('p','Original check '+group.root+' · '+describe(selected || group.value)));
  if (kind === 'check' || kind === 'correct') fields.push(input('Observation',result));
  if (kind === 'correct') fields.push(el('small','A correction replaces the result and note. Resolve any open problem separately.'));
  if (kind === 'defer') fields.push(input('Revisit at (UTC)',until),
    button('In 24 hours',()=>{until.value=new Date(Date.now()+86400000).toISOString();},'outline'));
  if (kind === 'reconcile') fields.push(el('p','Keep the selected evidence. Any unresolved finding will reopen.'));
  fields.push(input('Note (private backup only)',note),
    el('small','Closing or reloading discards unsaved work.'),
    button('Confirm',async () => {
      ensureCurrent(base);
      const event = {kind,id:crypto.randomUUID(),note:note.value,at:kind==='check'?at.value:iso()};
      if (kind==='check') event.target = target;
      else Object.assign(event,{root:group.root,parents:group.heads.map(h=>h.key).sort()});
      if (kind==='check'||kind==='correct') event.result=result.value;
      if (kind==='defer'||kind==='resolve') event.subject=targetKey(target);
      if (kind==='defer') event.until=until.value;
      if (choose) event.choose=choose;
      await append(record,event,Date.now());
      const summary = [label(target),kind,event.at,event.result,event.until,event.note].filter(Boolean);
      if (group) summary.push('Original check '+group.root,describe(selected || group.value));
      open('Confirmed · Not saved',el('pre',summary.join('\n')),el('small','Closing or reloading discards this confirmation.'),
        button('Save to record',async () => {
          const next = await append(record,event,Date.now());
          await persist(base,next,'Saved · '+label(target)+' · '+kind);
        }),button('Edit draft',()=>open('Confirm a check',...fields),'outline'));
    }));
  open('Confirm a check',...fields);
}

function download(data,name) {
  const a = el('a');
  a.href = URL.createObjectURL(new Blob([pretty(data)],{type:'application/json'}));
  a.download = 'crop-rounds-'+name+'.json';
  a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),1000);
}
$('#share').onclick = () => {
  const base = revision, rows = view.rows;
  const picks = rows.map(r => {
    const check = el('input');
    check.type = 'checkbox';
    const wrap = input(label(r),check);
    wrap.className = 'pick';
    return wrap;
  });
  open('Share excerpt',el('p','Select checks to explain. No notes, dates, locations or record IDs. Patterns may still be recognizable.'),
    ...picks,button('Preview excerpt',async () => {
      ensureCurrent(base);
      await refresh();
      ensureCurrent(base);
      const selected = new Set(rows.filter((_,i)=>picks[i].querySelector('input').checked).map(targetKey));
      const data = share(view.rows.filter(r=>selected.has(targetKey(r))));
      open('Excerpt preview',el('pre',pretty(data)),el('small','Use with chat-starter.txt. This excerpt cannot restore your record.'),
        button('Download excerpt',async () => {
          ensureCurrent(base);
          const latest = await evaluate(current,Date.now());
          const refreshed = share(latest.rows.filter(r=>selected.has(targetKey(r))));
          requireThat(canonical(refreshed)===canonical(data),'Priorities changed. Preview again.');
          ensureCurrent(base);
          download(data,'excerpt');
        }));
    }));
};

$('#records').onclick = () => {
  const base = revision, record = current, canRestore = untouched;
  const file = el('input');
  file.type = 'file';
  file.accept = '.json,application/json';
  const all = el('details');
  all.append(el('summary','All saved history ('+record.events.length+' events)'),
    ...view.groups.map(g=>history(g,base,record)));
  async function inspect(restore) {
    ensureCurrent(base);
    requireThat(file.files.length,'Select a backup file.');
    const incoming = normalize(JSON.parse(await file.files[0].text()));
    const prior = restore ? {...incoming,held:[],events:[]} : record;
    const result = await preview(prior,incoming,Date.now());
    const {added,repeated,exceptions} = result;
    open('Import preview',el('p',added+' new · '+repeated+' exact repeats · '+exceptions.length+' exceptions'),
      ...exceptions.map(g=>el('p',g.root+' · '+g.state,'notice')),
      el('p',restore?'Replace the untouched demo with this backup.':'Merge into the current record. All variants are retained.'),
      el('pre',pretty(result.record)),button(restore?'Restore backup':'Save merge',async () => {
        const latest = await preview(prior,incoming,Date.now());
        requireThat(canonical(latest.record)===canonical(result.record),'Clock changed. Preview again.');
        await persist(base,result.record,'Saved imported record.');
      }));
  }
  open('Farm records',el('p','Stored only in this browser. Back up before clearing site data. Synthetic records only.'),
    all,button('Preview full backup',()=>open('Private backup',el('p','Includes all identifiers, notes, settings and history. Keep out of chat.','notice'),
      el('pre',pretty(record)),button('Download backup',()=>{ensureCurrent(base);download(record,'backup');}))),
    input('Import a backup',file),button('Preview merge',()=>inspect(false),'outline'),
    ...(canRestore?[button('Preview restore over demo',()=>inspect(true),'outline')]:[]));
};

async function start() {
  await locked(() => {
    if (localStorage.getItem(store)===null) {
      localStorage.setItem(store,JSON.stringify({record:sample(Date.now()),untouched:true}));
    }
  });
  await refresh();
  const update = () => refresh().catch(error);
  $('#refresh').onclick = update;
  window.addEventListener('storage',update);
  window.addEventListener('pageshow',update);
  document.addEventListener('visibilitychange',update);
  setInterval(update,15000);
}
start().catch(error);
