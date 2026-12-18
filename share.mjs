// Input is the selected subset of official rows, still in evaluator order.
// Project from scratch. Never traverse evidence, corrections or free text.
function allowed(value, choices) {
  if (!choices.includes(value)) throw new TypeError('Unsupported share value');
  return value;
}

function project({ purpose, status, issues }) {
  if (!Array.isArray(issues)) throw new TypeError('Missing issue list');
  let followUp = 'none';
  for (const issue of issues) {
    const state = allowed(issue.state, ['open', 'deferred']);
    // Only share the most urgent state, without record IDs or issue counts.
    if (followUp !== 'open') followUp = state;
  }
  return {
    purpose: allowed(purpose, ['water', 'pests']),
    status: allowed(status, ['due', 'fresh', 'stale', 'uncertain']),
    followUp,
  };
}

export function share(rows) {
  if (!Array.isArray(rows) || !rows.length) throw new TypeError('Select at least one check');
  return { format: 'crop-rounds/share-v1', checks: Array.from(rows, project) };
}
