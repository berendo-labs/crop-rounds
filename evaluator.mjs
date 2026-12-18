import {canonical, combine, compare, instant, normalize, requireThat, sha, targetKey} from './records.mjs';

// Water v2 clarified wording only. Pest v2 added a leaf-underside inspection.
export const compatible = (required, actual) =>
  targetKey(required) === targetKey(actual) && (required.criteria === actual.criteria ||
    (required.purpose === 'water' && required.criteria === 2 && actual.criteria === 1));

// A collision can span sections. Selecting one observation does not relocate
// unresolved problems from the discarded branch to the chosen section.
function mergeFindings(values) {
  const findings = new Map();
  for (const value of values) {
    for (const issue of value.findings) {
      const key = targetKey(issue.target);
      const prior = findings.get(key);
      const since = prior && prior.since < issue.since ? prior.since : issue.since;
      const resolved = issue.state === 'resolved' && (!prior || prior.state === 'resolved');
      findings.set(key,{target:issue.target,since,state:resolved ? 'resolved' : 'open'});
    }
  }
  return [...findings.values()];
}

function apply(e, parents, now) {
  if (e.kind === 'check') return {target:e.target, observed:e.at, result:e.result, note:e.note,
    findings:e.result === 'fault' ? [{target:e.target,since:e.at,state:'open'}] : []};
  const chosen = e.kind === 'reconcile' ? parents.find(p => p.key === e.choose) : parents[0];
  const next = structuredClone(chosen.value);
  if (e.kind === 'reconcile') next.findings = mergeFindings(parents.map(p => p.value));
  const key = e.subject ?? targetKey(next.target);
  const finding = next.findings.find(f => targetKey(f.target) === key);
  if (e.kind === 'correct') {
    next.result = e.result;
    next.note = e.note;
    if (e.result === 'fault') {
      if (finding) {
        finding.state = 'open';
        delete finding.until;
      } else next.findings.push({target:next.target,since:next.observed,state:'open'});
    }
  }
  if (e.kind === 'resolve' || e.kind === 'defer') {
    if (!finding || finding.state === 'resolved') return null;
    finding.state = e.kind === 'resolve' ? 'resolved' : Date.parse(e.until) > now ? 'deferred' : 'open';
    if (e.kind === 'defer') finding.until = e.until;
    else delete finding.until;
  }
  return next;
}

// Fold complete paths first. A missing or invalid child cannot suppress the
// last known findings. A disputed path grants no positive coverage.
function lineage(root, nodes, collisions, held, now) {
  const graph = new Map(nodes.map(n => [n.key, n]));
  const referenced = new Set(nodes.flatMap(n => n.event.parents ?? []));
  const heads = nodes.filter(n => !referenced.has(n.key));
  const targets = nodes.filter(n => n.event.kind === 'check').map(n => n.event.target);
  const group = {root, nodes, heads, targets};
  const consumed = new Set(), ancestry = new Map();
  let state = nodes.some(n => collisions.has(n.event.id)) ? 'id conflict' : null;
  if ([...referenced].some(k => !graph.has(k))) state ??= 'pending parents';
  const waiting = new Set(nodes);
  while (waiting.size) {
    const count = waiting.size;
    for (const node of waiting) {
      const e = node.event;
      const parents = (e.parents ?? []).map(k => graph.get(k));
      if (parents.some(p => !p?.value)) continue;
      waiting.delete(node);
      const prior = new Set(parents.flatMap(p => [...ancestry.get(p.key)]));
      if (prior.has(e.id)) {
        state ??= 'id conflict';
        continue;
      }
      // A peer may have seen this check during clock skew. Once its timestamp
      // is in the past we can track its problem, but never credit the inspection.
      if ((held.has(node.key) && e.kind !== 'check') || !instant(e.at) || Date.parse(e.at) > now ||
          parents.some(p => p.event.at > e.at)) {
        state ??= 'invalid time';
        continue;
      }
      node.value = apply(e, parents, now);
      if (!node.value) {
        state ??= 'invalid action';
        continue;
      }
      ancestry.set(node.key,prior.add(e.id));
      parents.forEach(p => consumed.add(p.key));
    }
    if (count === waiting.size) {
      state ??= 'invalid ancestry';
      break;
    }
  }
  if (heads.length !== 1) state ??= 'conflict';
  if (state) {
    const frontier = nodes.filter(n => n.value && !consumed.has(n.key));
    return {...group,state,findings:mergeFindings(frontier.map(n => n.value))};
  }
  const value = heads[0].value;
  const timeHeld = nodes.some(n => held.has(n.key));
  return {...group, state:timeHeld ? 'time hold' : 'ready', value, findings:value.findings};
}

function evaluateTarget(t, groups, now, windowMs) {
  const related = groups.filter(g => g.targets.some(s => targetKey(s) === targetKey(t)));
  const blocked = related.filter(g => g.state !== 'ready');
  const ready = related.filter(g => g.state === 'ready' && targetKey(g.value.target) === targetKey(t));
  const issues = related.flatMap(g => g.findings
    .filter(f => f.state !== 'resolved' && targetKey(f.target) === targetKey(t))
    .map(f => ({root:g.root, since:f.since, until:f.until, state:f.state})));
  const checks = ready.filter(g => compatible(t, g.value.target))
    .sort((a,b) => compare(b.value.observed, a.value.observed) || compare(a.root,b.root));
  const observed = checks[0]?.value.observed;
  const disputed = blocked.some(g => !observed ||
    !(g.state === 'time hold' || (g.state === 'invalid time' && g.nodes.length === 1)));
  const status = disputed ? 'uncertain' : !observed ? 'due' :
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
  if (event.kind === 'defer') requireThat(Date.parse(event.until) > now, 'Choose a later revisit time.');
  const delta = {...record, events:[event], held:[]};
  const {record:next, view, repeated} = await preview(record, delta, now);
  const group = view.groups.find(g => g.root === (event.root ?? event.id));
  const usable = group?.state === 'ready' || (group?.state === 'time hold' && event.kind !== 'check');
  requireThat(!repeated && usable && canonical(group.heads[0].event) === canonical(event),
    'Cannot save. Check time, current issue and parent selection.');
  if (event.kind === 'check') {
    requireThat(record.settings.targets.some(t => canonical(t) === canonical(event.target)), 'Target changed');
  }
  return next;
}
