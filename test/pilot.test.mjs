import test from 'node:test';
import assert from 'node:assert/strict';
import { createPilot } from '../pilot.mjs';

// Synthetic matched mornings. A and D have independently visible failures.
const roster = ['A', 'B', 'C', 'D'];
const truth = id => ({ id, issue: id === 'A' || id === 'D' });
const log = (selected, found) => roster.map(id => ({
  id, selected: selected.includes(id), found: found.includes(id),
}));
const times = { setup: 15, input: 20, walk: 180 };
const fixed = n => n - 1;

test('synthetic matched scorecard counts skipped and inspected misses, false flags and overhead', () => {
  const block = createPilot({ perGroup: 4, pick: fixed })(roster);
  const usual = block.draw('usual', log('ABCD', 'AD'), { setup: 0, input: 0, walk: 210 });
  const checklist = block.draw('checklist', log('ABCD', 'A'), { ...times, walk: 190 });
  const rounds = block.draw('rounds', log('AB', 'AB'), times);
  const [walk, list, app] = block.scorecard({
    usual: usual.map(truth), checklist: checklist.map(truth), rounds: rounds.map(truth),
  });
  assert.equal(walk.missed.max, 0);
  assert.deepEqual(list.missed, { min: 1, max: 1 }); // inspected D, issue missed
  assert.deepEqual(app.missed, { min: 1, max: 1 }); // skipped D
  assert.deepEqual(app.falseFlags, { min: 1, max: 1 }); // B
  assert.equal(app.seconds.total, 215);
  assert.ok(app.seconds.walk < walk.seconds.walk && app.seconds.total > walk.seconds.total);
});

test('unsampled, missing and inconclusive references never certify success', () => {
  const block = createPilot({ pick: fixed })(roster);
  const original = log('AB', 'AB');
  for (const method of block.order) assert.deepEqual(block.draw(method, original, times), ['A', 'C']);
  original[0].found = false; // post-draw mutation cannot change decisions
  const [walk, checklist, rounds] = block.scorecard({
    usual: ['A', 'C'].map(truth),
    checklist: [{ id: 'C', issue: null }],
  });
  assert.deepEqual(walk.missed, { min: 0, max: 1 });
  assert.deepEqual(walk.falseFlags, { min: 0, max: 1 });
  assert.deepEqual(walk.skipped, { eligible: 2, drawn: 1, verified: 1, unknown: 1 });
  for (const day of [checklist, rounds]) {
    assert.equal(day.selected.unknown + day.skipped.unknown, 4);
    assert.deepEqual(day.missed, { min: 0, max: 2 });
  }
  assert.throws(() => block.scorecard({ rounds: [truth('B')] }), /Invalid audit/);
  assert.throws(() => block.scorecard({ rounds: [truth('C'), truth('C')] }), /Invalid audit/);
});

test('draws rotate through both strata per arm, even when order and group sizes vary', () => {
  const start = createPilot({ perGroup: 2, pick: () => 0 });
  const seen = new Map();
  const ids = [...roster, 'E', 'F'];
  for (let cycle = 0; cycle < 2; cycle++) {
    const block = start(cycle ? ids : [...ids].reverse());
    assert.deepEqual(block.order, ['checklist', 'rounds', 'usual']);
    for (const method of block.order) {
      const drawn = block.draw(method, ids.map(id => ({
        id, selected: 'ABC'.includes(id), found: false,
      })), times);
      assert.equal(new Set(drawn).size, 4);
      assert.equal(drawn.filter(id => 'ABC'.includes(id)).length, 2);
      seen.set(method, new Set([...(seen.get(method) ?? []), ...drawn]));
    }
  }
  for (const all of seen.values()) assert.deepEqual(all, new Set(ids));
});

test('cannot shorten roster, omit costs, redraw an arm or silently drop the other methods', () => {
  const block = createPilot({ pick: fixed })(roster);
  const rows = log('A', 'A');
  assert.throws(() => block.draw('usual', rows.slice(1), times), /Incomplete log/);
  assert.throws(() => block.draw('usual', log('A', 'B'), times), /Invalid or missing/);
  assert.throws(() => block.draw('usual', rows, { walk: 1 }), /invalid time/);
  block.draw('usual', rows, times);
  assert.throws(() => block.draw('usual', rows, times), /Unexpected method/);
  assert.throws(() => block.scorecard({}), /Incomplete comparison/);
});

test('bounds cover all four-area decisions, issue patterns and missing-reference patterns', () => {
  // Each bit denotes membership of one roster entry in the corresponding set.
  const subsets = Array.from({ length: 2 ** roster.length }, (_, mask) =>
    roster.filter((_, i) => mask & (1 << i)));
  let cases = 0;
  for (const selected of subsets) for (const found of subsets) {
    if (found.some(id => !selected.includes(id))) continue;
    const block = createPilot({ perGroup: 2, pick: fixed })(roster);
    const draws = block.order.map(method => block.draw(method, log(selected, found), times));
    for (const issues of subsets) for (const missing of subsets) {
      const rounds = draws[2].map(id => ({
        id, issue: missing.includes(id) ? null : issues.includes(id),
      }));
      const { missed, falseFlags } = block.scorecard({ rounds })[2];
      const misses = issues.filter(id => !found.includes(id)).length;
      const falseReports = found.filter(id => !issues.includes(id)).length;
      assert.ok(missed.min <= misses && misses <= missed.max);
      assert.ok(falseFlags.min <= falseReports && falseReports <= falseFlags.max);
      cases++;
    }
  }
  assert.equal(cases, 20736);
});

test('a no-walk morning still draws skipped opportunities and scores a known miss', () => {
  const block = createPilot({ perGroup:2,pick:fixed })(roster);
  block.draw('usual', log('ABCD','AD'), times);
  block.draw('checklist', log('ABCD','AD'), times);
  const cost = {setup:10,input:5,walk:0};
  assert.throws(() => block.draw('rounds',log('A','A'),cost),/walk|elapsed/);
  const ids = block.draw('rounds',log('',''),cost);
  assert.deepEqual(ids,['A','B']);
  const app = block.scorecard({rounds:ids.map(truth)})[2];
  assert.deepEqual(app.missed,{min:1,max:3});
  assert.equal(app.skipped.unknown,2);
  assert.equal(app.seconds.total,15);
});
