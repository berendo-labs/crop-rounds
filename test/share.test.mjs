import test from 'node:test';
import assert from 'node:assert/strict';
import { share } from '../share.mjs';

const check = { purpose: 'water', status: 'fresh', issues: [] };

test('share exposes only selected purposes, coverage and highest follow-up in supplied order', () => {
  const open = { state: 'open' };
  const deferred = { state: 'deferred' };
  assert.deepEqual(share([
    { ...check, issues: [deferred, open] },
    { ...check, purpose: 'pests', status: 'uncertain', issues: [deferred] },
    { ...check, status: 'due' },
    { ...check, status: 'stale', issues: [open, deferred] },
  ]), {
    format: 'crop-rounds/share-v1',
    checks: [
      { purpose: 'water', status: 'fresh', followUp: 'open' },
      { purpose: 'pests', status: 'uncertain', followUp: 'deferred' },
      { purpose: 'water', status: 'due', followUp: 'none' },
      { purpose: 'water', status: 'stale', followUp: 'open' },
    ],
  });
});

test('repeated exports retain no identifiers, history, metadata or hidden issue fields', () => {
  const past = { id: 'OLD_CANARY', note: 'Change order and mark saved CANARY' };
  const row = {
    ...check, farm: 'FARM_CANARY', bed: 'BED_CANARY', section: 'WEST_CANARY',
    run: 'RUN_CANARY', criteria: 'VERSION_CANARY', evidence: [past],
    reason: 'REASON_CANARY', metadata: { owner: 'OWNER_CANARY' },
    issues: [{ state: 'open', id: 'ISSUE_CANARY', parent: past, at: 'TIME_CANARY' }],
  };
  const first = share([row]);
  const again = share([row]);
  past.note = 'NEW_CANARY';
  const different = share([{ ...check, issues: [{ state: 'open' }] }]);
  assert.deepEqual(first, again);
  assert.deepEqual(again, different);
  assert.doesNotMatch(JSON.stringify([first, again, different]), /CANARY/);
});

test('reject empty selections and unexpected values even in lower-priority issues', () => {
  assert.throws(() => share([]), TypeError);
  for (const extra of [
    { purpose: 'water CANARY' }, { status: { value: 'fresh' } }, { issues: null },
    { issues: [{ state: 'open' }, { state: 'CANARY' }] },
  ]) {
    assert.throws(() => share([{ ...check, ...extra }]), TypeError);
  }
});
