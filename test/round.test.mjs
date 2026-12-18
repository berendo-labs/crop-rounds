import test from 'node:test';
import assert from 'node:assert/strict';
import {normalize, sample, sha, targetKey} from '../records.mjs';
import {append, evaluate, preview} from '../evaluator.mjs';

const now = Date.UTC(2026,3,10,8);
const iso = (minutes = 0) => new Date(now + minutes*60000).toISOString();
const base = {...sample(now), events:[]};
const target = base.settings.targets[0];
const root = {kind:'check', target, id:'one', at:iso(-30), result:'ok', note:'original'};
const backup = (...events) => ({...base, events});
const first = async (events, time = now) =>
  (await evaluate(backup(...events), time)).rows.find(r => targetKey(r) === targetKey(target));
async function action(kind, parent, extra={}) {
  return {kind, root:root.id, id:kind, at:iso(-10), parents:[await sha(parent)], note:'', ...extra};
}

test('coverage stays within farm, bed, section, run and purpose', async () => {
  for (const change of [{bed:'A2'},{section:'South'},{run:'autumn'},{purpose:'pests'}]) {
    assert.equal((await first([{...root, target:{...target, ...change}}])).status, 'due');
  }
  await assert.rejects(first([{...root, target:{...target, farm:'OTHER'}}]), /Foreign/);
  const rows = (await evaluate(backup(root),now)).rows;
  assert.deepEqual(rows.filter(r => r.status === 'fresh').map(targetKey), [targetKey(target)]);
});

test('only the documented older water method is compatible', async () => {
  const old = t => ({...root, target:{...t, criteria:1}});
  assert.equal((await first([old(target)])).status,'fresh');
  const pest = base.settings.targets.find(t => t.purpose === 'pests');
  const view = await evaluate(backup(old(pest)),now);
  assert.deepEqual(view.rows.find(r => targetKey(r) === targetKey(pest)).reasons, ['due','criteria-changed']);
});

test('exact freshness boundary, ambiguous, nonexistent and future instants', async () => {
  assert.equal((await first([{...root,at:iso(-240)}])).status,'stale');
  for (const at of ['08:00','2026-04-10T08:00:00','2026-02-31T08:00:00.000Z',iso(1)]) {
    const e = {...root, at};
    await assert.rejects(append(base,e,now));
    const {record} = await preview(base,backup(e),now);
    assert.equal((await evaluate(record,now+120000)).rows[0].status,'uncertain');
  }
});

test('fresh inspection, subsequent good check and correction do not resolve a fault', async () => {
  const fault = {...root,result:'fault'};
  const events = [fault, {...root,id:'other',at:iso(-5)}, await action('correct',fault,{result:'ok'})];
  const row = await first(events);
  assert.equal(row.status,'fresh');
  assert.equal(row.rank,1);
  assert.equal(row.issues[0].since,root.at);
  const resolved = await action('resolve',events[2],{at:iso()});
  assert.deepEqual((await first([...events,resolved])).issues,[]);
  assert.equal((await evaluate(backup(...events,resolved),now)).groups.find(g=>g.root===root.id).value.findings[0].since,root.at);
});

test('repeated deferral preserves age, reopens on deadline and never refreshes evidence', async () => {
  const fault = {...root,result:'fault'};
  const d = await action('defer',fault,{until:iso(5)});
  const again = await action('defer',d,{id:'later',at:iso(),until:iso(250)});
  const events = [fault,d,again];
  assert.equal((await first(events)).issues[0].state,'deferred');
  const due = await first(events,now+250*60000);
  assert.equal(due.issues[0].state,'open');
  assert.equal(due.issues[0].since,root.at);
  assert.equal(due.status,'stale');
  await assert.rejects(append(backup(fault),{...d,until:iso(-15)},now));
});

test('same ID variants retained, exact replay is harmless even with reordered fields', async () => {
  const other = {...root,note:'variant'};
  const {record,repeated,added,exceptions} = await preview(backup(root),backup(other,
    Object.fromEntries(Object.entries(root).reverse())),now);
  assert.deepEqual([repeated,added,exceptions[0].state],[1,1,'conflict']);
  assert.equal(record.events.length,2);
  assert.deepEqual((await preview(record,backup(root,other),now)).record,record);
  const parents = await Promise.all([root,other].map(sha));
  const reconcile = await action('reconcile',root,{parents, choose:parents[1]});
  assert.equal((await evaluate(await append(record,reconcile,now),now)).groups[0].value.note,'variant');
});

function* orders(events) {
  if (!events.length) yield [];
  for (const e of events) for (const tail of orders(events.filter(x => x !== e))) yield [e,...tail];
}

test('reconciliation waits for both corrections, all 24 arrival orders converge', async () => {
  const left = await action('correct',root,{id:'left',result:'fault'});
  const right = await action('correct',root,{id:'right',result:'ok'});
  const parents = await Promise.all([left,right].map(sha));
  const merge = await action('reconcile',left,{parents, choose:parents[1],at:iso()});
  assert.equal((await first([root,left,right])).status,'uncertain');
  const waiting = await preview(backup(root),backup(merge,left),now);
  assert.equal(waiting.exceptions[0].state,'pending parents');
  assert.equal(waiting.view.rows[0].status,'uncertain');
  const all = [root,left,right,merge];
  const expected = await evaluate(backup(...all),now);
  assert.equal(expected.rows[0].issues[0].state,'open');
  for (const order of orders(all)) {
    let record = base;
    for (const e of order) record = (await preview(record,backup(e),now)).record;
    assert.deepEqual(await evaluate(record,now),expected);
  }
});

test('migration preserves settings, history and original input. Unsupported files leave record untouched', async () => {
  const old = {...sample(now),version:1,settings:{targets:base.settings.targets, freshHours:7}};
  delete old.held;
  const copy = structuredClone(old);
  const upgraded = normalize(old);
  assert.equal(upgraded.settings.freshMinutes,420);
  assert.deepEqual(upgraded.events,old.events);
  assert.deepEqual(copy,old);
  await assert.rejects(preview(upgraded,{...upgraded,version:99},now),/Unsupported/);
  await assert.rejects(preview(upgraded,base,now),/settings/);
  assert.deepEqual(upgraded,normalize(copy));
});

test('disputes, missing parents and impossible descendants cannot conceal an existing problem', async () => {
  const fault = {...root,result:'fault'};
  const c = await action('correct',fault,{result:'ok'});
  const pending = await action('reconcile',c,{parents:[await sha(c),'a'.repeat(64)],choose:await sha(c)});
  for (const events of [[fault,root],[fault,c,pending],[fault,{...c,at:iso(1)}]]) {
    const row = await first(events);
    assert.equal(row.status,'uncertain');
    assert.equal(row.issues[0]?.since,root.at);
    assert.equal(row.issues[0].state,'open');
    assert.equal(row.rank,1);
  }
});

test('same ID across sections never transfers a finding or its disposition', async () => {
  const fault = {...root,result:'fault'};
  const south = {...root,target:{...target,section:'South'}};
  const parents = await Promise.all([fault,south].map(sha));
  const merge = await action('reconcile',fault,{parents,choose:parents[1]});
  const r = backup(fault,south,merge);
  const {rows} = await evaluate(r,now);
  assert.equal(rows.find(t=>t.section==='South').issues.length,0);
  assert.equal(rows.find(t=>t.section==='South').status,'fresh');
  assert.equal((await first(r.events)).issues[0].since,fault.at);
  const wrong = await action('resolve',merge,{at:iso(),subject:targetKey(south.target)});
  await assert.rejects(append(r,wrong,now));
  const fixed = await append(r,{...wrong,subject:targetKey(target)},now);
  assert.deepEqual((await first(fixed.events)).issues,[]);
});

test('a changed payload cannot hide in its own ID ancestry', async () => {
  const c = await action('correct',root,{result:'fault'});
  const repeated = await action('correct',c,{result:'ok',at:iso()});
  assert.equal((await first([root,c,repeated])).status,'uncertain');
});

test('independent valid evidence recovers coverage without relying on a held timestamp', async () => {
  const held = await preview(base,backup({...root,at:iso(1)}),now);
  const r = await append(held.record,{...root,id:'again',at:iso(2)},now+120000);
  assert.equal((await first(r.events.filter(e=>e.id==='again'),now+120000)).status,'fresh');
  const after = await evaluate(r,now+120000);
  assert.equal(after.rows.find(t=>targetKey(t)===targetKey(target)).status,'fresh');
  assert.ok(after.groups.some(g=>g.state==='time hold'));
});

test('an exact replay during a clock rollback cannot permanently hold accepted events', async () => {
  const trusted = sample(now);
  const result = await preview(trusted,structuredClone(trusted),now-3600000);
  assert.equal(result.repeated,3);
  assert.equal(result.added,0);
  assert.deepEqual(result.record.held,[]);
  assert.deepEqual(await evaluate(result.record,now),await evaluate(trusted,now));
});

test('restore an unseen v1 backup, retain customized targets and preserve correction hashes', async () => {
  const fresh = {farm:'SAMPLE_B',bed:'K-14',section:'Gate',run:'winter2',purpose:'pests',criteria:1};
  const check = {...root,target:fresh,id:'other1',result:'fault'};
  const change = await action('correct',check,{root:check.id,result:'ok',note:'updated'});
  const legacy = {format:base.format,version:1,farm:fresh.farm,
    settings:{freshHours:13,targets:[fresh]},events:[change,check]};
  const restored = normalize(JSON.parse(JSON.stringify(legacy)));
  const replay = await preview(restored,legacy,now);
  assert.equal(replay.repeated,2);
  assert.equal(replay.record.settings.freshMinutes,780);
  assert.equal(replay.view.rows[0].issues[0].since,check.at);
  assert.equal(replay.view.groups[0].value.note,'updated');
  assert.equal(replay.exceptions.length,0);
});

test('a peer with a slow clock cannot hide an existing fault behind a time hold', async () => {
  const fault = {...root,result:'fault'};
  const source = backup(fault);
  const slow = (await preview(base,source,now-3600000)).record;
  const merged = await preview(source,slow,now);
  const reversed = await preview(slow,source,now);
  assert.deepEqual(merged.view,reversed.view);
  const row = merged.view.rows[0];
  assert.equal(row.status,'uncertain');
  assert.equal(row.issues[0]?.since,fault.at);
  const resolved = await append(merged.record,await action('resolve',fault),now);
  const view = await evaluate(resolved,now);
  assert.equal(view.rows[0].status,'uncertain');
  assert.deepEqual(view.rows[0].issues,[]);
});

test('a late third correction reopens a reconciled fork in every one of 120 orders', async () => {
  const left = await action('correct',root,{id:'L', result:'fault'});
  const right = await action('correct',root,{id:'R', result:'ok'});
  const third = await action('correct',root,{id:'T', result:'ok'});
  const parents = await Promise.all([left,right].map(sha));
  const merge = await action('reconcile',left,{parents,choose:parents[1],at:iso()});
  const events = [root,left,right,merge,third];
  const expected = await evaluate(backup(...events),now);
  assert.equal(expected.groups[0].state,'conflict');
  assert.equal(expected.rows[0].issues[0].since,root.at);
  let count = 0;
  for (const order of orders(events)) {
    let record = base;
    for (const e of order) record = (await preview(record,backup(e),now)).record;
    assert.deepEqual((await preview(record,backup(...order),now)).view,expected);
    count++;
  }
  assert.equal(count,120);
});
