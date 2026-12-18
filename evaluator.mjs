import {canonical, combine, compare, instant, normalize, requireThat, sha, targetKey} from './records.mjs';

// Water v2 clarified wording only. Pest v2 added a leaf-underside inspection.
export const compatible = (required, actual) =>
  targetKey(required) === targetKey(actual) && (required.criteria === actual.criteria ||
    (required.purpose === 'water' && required.criteria === 2 && actual.criteria === 1));

function apply(event, parents) {
  const e = event;
  if (e.kind === 'check') return {target:e.target, observed:e.at, result:e.result, note:e.note,
    since:e.result === 'fault' ? e.at : null, state:e.result === 'fault' ? 'open' : null};
  const chosen = e.kind === 'reconcile' ? parents.find(p => p.key === e.choose) : parents[0];
  const next = {...chosen.value};
  if (e.kind === 'reconcile') {
    // Selecting the preferred evidence cannot silently close another branch's finding.
    const ages = parents.map(p => p.value.since).filter(Boolean).sort();
    next.since = ages[0] ?? null;
    if (parents.some(p => ['open', 'deferred'].includes(p.value.state))) {
      next.state = 'open';
      delete next.until;
    }
  }
  if (e.kind === 'correct') {
    next.result = e.result;
    next.note = e.note;
    if (e.result === 'fault') {
      next.since ??= next.observed;
      next.state = 'open';
      delete next.until;
    }
  }
  if (e.kind === 'resolve' || e.kind === 'defer') {
    if (!['open', 'deferred'].includes(next.state)) return null;
    next.state = e.kind === 'resolve' ? 'resolved' : 'deferred';
    if (e.kind === 'defer') next.until = e.until;
    else delete next.until;
  }
  return next;
}

// Evaluate the ancestry graph from scratch. Arrival order is never a tie breaker.
function lineage(root, nodes, collisions, held, now) {
  const graph = new Map(nodes.map(n => [n.key, n]));
  const referenced = new Set(nodes.flatMap(n => n.event.parents ?? []));
  const heads = nodes.filter(n => !referenced.has(n.key));
  const targets = nodes.filter(n => n.event.kind === 'check').map(n => n.event.target);
  const group = {root, nodes, heads, targets};
  if (nodes.some(n => collisions.has(n.event.id))) return {...group, state:'id conflict'};
  if ([...referenced].some(k => !graph.has(k))) return {...group, state:'pending parents'};
  const waiting = new Set(nodes);
  while (waiting.size) {
    const count = waiting.size;
    for (const node of waiting) {
      const e = node.event;
      const parents = (e.parents ?? []).map(k => graph.get(k));
      if (parents.some(p => !p.value)) continue;
      if (held.has(node.key) || !instant(e.at) || Date.parse(e.at) > now ||
          parents.some(p => p.event.at > e.at)) return {...group, state:'invalid time'};
      node.value = apply(e, parents);
      if (!node.value) return {...group, state:'invalid action'};
      waiting.delete(node);
    }
    if (count === waiting.size) return {...group, state:'invalid ancestry'};
  }
  if (heads.length !== 1) return {...group, state:'conflict'};
  return {...group, state:'ready', value:heads[0].value};
}

function evaluateTarget(t, groups, now, windowMs) {
  const related = groups.filter(g => g.targets.some(s => targetKey(s) === targetKey(t)));
  const blocked = related.filter(g => g.state !== 'ready');
  const ready = related.filter(g => g.value && targetKey(g.value.target) === targetKey(t));
  const issues = ready.filter(g => ['open','deferred'].includes(g.value.state)).map(g => ({
    root:g.root, since:g.value.since, until:g.value.until,
    state:Date.parse(g.value.until) > now ? 'deferred' : 'open',
  }));
  const checks = ready.filter(g => compatible(t, g.value.target))
    .sort((a,b) => compare(b.value.observed, a.value.observed) || compare(a.root,b.root));
  const observed = checks[0]?.value.observed;
  const status = blocked.length ? 'uncertain' : !observed ? 'due' :
    now - Date.parse(observed) >= windowMs ? 'stale' : 'fresh';
  const reasons = [status];
  if (ready.length > checks.length) reasons.push('criteria-changed');
  if (issues.some(i => i.state === 'deferred')) reasons.unshift('deferred');
  if (issues.some(i => i.state === 'open')) reasons.unshift('open');
  const priority = reasons.includes('open') ? 0 : ['uncertain','stale','due','fresh'].indexOf(status) + 1;
  return {...t, status, observed, priority, reasons, issues, related,
    evidence:related.flatMap(g => g.heads.map(h => h.key)).sort()};
}

export async function evaluate(input, now) {
  requireThat(Number.isSafeInteger(now), 'An explicit clock is required');
  const r = normalize(input);
  const ids = new Map(), byRoot = new Map(), collisions = new Set();
  const nodes = await Promise.all(r.events.map(async event => ({event, key:await sha(event)})));
  for (const node of nodes) {
    const e = node.event;
    const root = e.root ?? e.id;
    if (!byRoot.has(root)) byRoot.set(root, []);
    byRoot.get(root).push(node);
    if (ids.has(e.id) && ids.get(e.id) !== root) {
      collisions.add(e.id);
    }
    ids.set(e.id, root);
  }
  const held = new Set(r.held);
  const groups = [...byRoot].sort(([a],[b]) => compare(a,b))
    .map(([root,n]) => lineage(root, n, collisions, held, now));
  const rows = r.settings.targets.map(t => evaluateTarget(t, groups, now, r.settings.freshMinutes * 60000))
    .sort((a,b) => a.priority - b.priority || compare(targetKey(a),targetKey(b)))
    .map((row, i) => ({...row, rank:i+1}));
  return {asOf:new Date(now).toISOString(), rows, groups};
}

export async function preview(current, backup, now) {
  const result = await combine(current, backup, now);
  const view = await evaluate(result.record, now);
  return {...result, view, exceptions:view.groups.filter(g => g.state !== 'ready')};
}

export async function append(record, event, now) {
  const delta = {...record, events:[event], held:[]};
  const {record:next, view, repeated} = await preview(record, delta, now);
  const group = view.groups.find(g => g.root === (event.root ?? event.id));
  requireThat(!repeated && group?.state === 'ready' && canonical(group.heads[0].event) === canonical(event),
    'Cannot save. Check time, current issue and parent selection.');
  if (event.kind === 'check') {
    requireThat(record.settings.targets.some(t => canonical(t) === canonical(event.target)), 'Target changed');
  }
  return next;
}
