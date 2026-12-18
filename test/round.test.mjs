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
  assert.equal((await evaluate(backup(...events,resolved),now)).groups.find(g=>g.root===root.id).value.since,root.at);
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
