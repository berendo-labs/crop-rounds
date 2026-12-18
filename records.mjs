// Portable data only. No browser storage, clock reads or model output here.
export function requireThat(ok, message) {
  if (!ok) throw new Error(message);
}

function fields(obj, keys) {
  requireThat(obj && typeof obj === 'object' && !Array.isArray(obj) &&
    Object.keys(obj).sort().join(' ') === keys.split(' ').sort().join(' ') &&
    keys.split(' ').every(k => Object.hasOwn(obj, k)), 'Unexpected or missing record fields');
}

export const canonical = value => {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value && typeof value === 'object') {
    return '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + canonical(value[k])).join(',') + '}';
  }
  return JSON.stringify(value);
};
export const compare = (a, b) => (a > b) - (a < b);
export const sha = async event => {
  const bytes = new TextEncoder().encode(canonical(event));
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2, '0')).join('');
};
const id = value => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(value);
const digest = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
export const instant = value => typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value)
  && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;

export const targetKey = ({farm, bed, section, run, purpose}) =>
  [farm, bed, section, run, purpose].join('/');
function target(t) {
  fields(t, 'farm bed section run purpose criteria');
  requireThat([t.farm, t.bed, t.section, t.run].every(id) &&
    ['water', 'pests'].includes(t.purpose) && [1, 2].includes(t.criteria), 'Unsupported check target');
}

const extra = {
  check: 'target result', correct: 'root parents result', resolve: 'root parents',
  defer: 'root parents until', reconcile: 'root parents choose',
};
function validateEvent(e) {
  requireThat(typeof e?.kind === 'string' && Object.hasOwn(extra, e.kind), 'Unknown event kind');
  const scoped = ['resolve','defer'].includes(e.kind) && Object.hasOwn(e,'subject');
  fields(e, 'id at note kind ' + extra[e.kind] + (scoped ? ' subject' : ''));
  if (scoped) requireThat(typeof e.subject === 'string', 'Invalid issue target');
  requireThat(id(e.id) && typeof e.note === 'string' && typeof e.at === 'string', 'Invalid event');
  if (e.kind === 'check') target(e.target);
  else {
    requireThat(id(e.root) && e.id !== e.root && Array.isArray(e.parents) && e.parents.every(digest)
      && new Set(e.parents).size === e.parents.length, 'Invalid ancestry');
    if (e.kind === 'reconcile') {
      requireThat(e.parents.length >= 2 && e.parents.includes(e.choose), 'Select a parent to keep');
    } else requireThat(e.parents.length === 1, 'One parent required');
    if (e.kind === 'defer') requireThat(instant(e.until) && e.until > e.at, 'Choose a later revisit time');
  }
  if (Object.hasOwn(e, 'result')) requireThat(['ok', 'fault'].includes(e.result), 'Choose a result');
}

export function normalize(input) {
  const r = structuredClone(input);
  requireThat(r?.format === 'crop-rounds/backup' && [1, 2].includes(r.version),
    'Unsupported backup or version. Current record unchanged.');
  if (r.version === 1) {
    fields(r, 'format version farm settings events');
    fields(r.settings, 'freshHours targets');
    requireThat(Number.isInteger(r.settings.freshHours), 'Invalid freshness interval');
    r.settings = {freshMinutes: r.settings.freshHours * 60, targets: r.settings.targets};
    r.version = 2;
    r.held = [];
  }
  fields(r, 'format version farm settings events held');
  fields(r.settings, 'freshMinutes targets');
  const {freshMinutes, targets} = r.settings;
  requireThat(id(r.farm) && Number.isSafeInteger(freshMinutes) && freshMinutes > 0 && freshMinutes <= 525600
    && Array.isArray(targets) && targets.length, 'Invalid settings');
  targets.forEach(target);
  requireThat(targets.every(t => t.farm === r.farm) && new Set(targets.map(targetKey)).size === targets.length,
    'Duplicate or foreign target');
  targets.sort((a, b) => compare(targetKey(a), targetKey(b)));
  requireThat(Array.isArray(r.held) && r.held.every(digest) && Array.isArray(r.events), 'Missing history');
  for (const e of r.events) {
    validateEvent(e);
    requireThat(!e.target || e.target.farm === r.farm, 'Foreign observation');
  }
  r.events = [...new Map(r.events.map(e => [canonical(e), e])).entries()]
    .sort(([a], [b]) => compare(a, b)).map(([, e]) => e);
  r.held = [...new Set(r.held)].sort();
  return r;
}

// A backup is a set of immutable event variants. Only identical payloads coalesce.
export async function combine(current, incoming, now) {
  const a = normalize(current), b = normalize(incoming);
  requireThat(canonical(a.settings) === canonical(b.settings) && a.farm === b.farm,
    'Different farm or settings. Open separately instead of merging.');
  const known = new Set(a.events.map(canonical));
  const repeated = b.events.filter(e => known.has(canonical(e))).length;
  const held = new Set([...a.held, ...b.held]);
  // An impossible time on arrival must not quietly become credible next week.
  for (const e of b.events) {
    if (!known.has(canonical(e)) && (!instant(e.at) || Date.parse(e.at) > now)) {
      held.add(await sha(e));
    }
  }
  const record = normalize({...a, held: [...held], events: [...a.events, ...b.events]});
  return {record, repeated, added: b.events.length - repeated};
}

export function sample(now) {
  const t = (bed, section, purpose) => ({farm: 'DEMO', bed, section, run: 'spring', purpose, criteria: 2});
  const targets = [t('A1','North','water'), t('A1','South','water'), t('B2','East','pests'),
    t('C3','West','pests'), t('C3','West','water')];
  const check = (index, minutes, result, note) => ({
    kind:'check', id:'sample-' + index, at:new Date(now - minutes * 60000).toISOString(),
    target:targets[index], result, note,
  });
  return normalize({format:'crop-rounds/backup', version:2, farm:'DEMO', held:[],
    settings:{freshMinutes:240, targets}, events:[
      check(0, 32, 'fault', 'One emitter has no flow.'),
      check(2, 275, 'ok', 'Leaf undersides checked.'),
      check(4, 12, 'ok', ''),
    ]});
}
