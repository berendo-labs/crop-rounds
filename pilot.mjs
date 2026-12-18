// Offline study helpers for the independent coordinator. No app state or network.
import { randomInt } from 'node:crypto';

const methods = ['usual', 'checklist', 'rounds'];

function requireValid(condition, message) {
  if (!condition) throw new Error(message);
}

function uniqueIds(ids) {
  requireValid(Array.isArray(ids) && ids.length > 0 &&
    [...ids].every(id => typeof id === 'string' && id.trim() === id && id.length) &&
    new Set(ids).size === ids.length, 'Expected distinct, nonempty opportunity IDs');
  return [...ids].sort();
}

// Reuse the block factory across mornings. The injectable draw is for fixtures.
export function createPilot({ perGroup = 1, pick = randomInt } = {}) {
  requireValid(Number.isSafeInteger(perGroup) && perGroup > 0, 'Invalid audit size');
  const decks = new Map();

  function shuffle(values) {
    const copy = [...values];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = pick(i + 1);
      requireValid(Number.isInteger(j) && j >= 0 && j <= i, 'Invalid random index');
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  function sample(method, selected, ids) {
    // Rotate a concealed shuffle for each recurring population. Refresh
    // after a full cycle so nobody is missed in a stable group.
    const key = JSON.stringify([method, selected, ids]);
    const deck = decks.get(key) ?? shuffle(ids);
    const drawn = deck.splice(0, perGroup);
    if (deck.length) {
      decks.set(key, deck);
    } else {
      decks.delete(key);
      // A partial final draw gets a random top-up without within-day repeats.
      const rest = ids.filter(id => !drawn.includes(id));
      drawn.push(...shuffle(rest).slice(0, perGroup - drawn.length));
    }
    return drawn;
  }

  return function startBlock(opportunities) {
    const roster = uniqueIds(opportunities);
    const order = Object.freeze(shuffle(methods));
    const days = new Map();

    function draw(method, log, seconds) {
      requireValid(method === order[days.size] && days.size < methods.length, 'Unexpected method');
      const time = {};
      for (const key of ['setup', 'input', 'walk']) {
        const value = seconds?.[key];
        requireValid(Number.isFinite(value) && value >= 0, 'Missing or invalid time');
        time[key] = value;
      }
      time.total = time.setup + time.input + time.walk;
      requireValid(Number.isFinite(time.total), 'Invalid elapsed time');

      requireValid(Array.isArray(log) && log.length === roster.length, 'Incomplete log');
      const byId = new Map(log.map(row => [row.id, row]));
      const rows = roster.map(id => {
        const { selected, found } = byId.get(id) ?? {};
        requireValid(typeof selected === 'boolean' && typeof found === 'boolean' &&
          (selected || !found), 'Invalid or missing decision');
        return { id, selected, found };
      });

      requireValid(time.walk > 0 || rows.every(row => !row.selected), 'Missing walk time for visits');
      const drawn = [true, false].flatMap(selected =>
        sample(method, selected, rows.filter(row => row.selected === selected).map(row => row.id)));
      const ids = Object.freeze(shuffle(drawn));
      days.set(method, { rows, ids, time });
      return ids;
    }

    function scorecard(audits) {
      requireValid(days.size === methods.length, 'Incomplete comparison');
      requireValid(audits && Object.keys(audits).every(key => days.has(key)), 'Unknown method');
      return order.map(method => {
        const { rows, ids, time } = days.get(method);
        const labels = new Map();
        const audit = audits[method] ?? [];
        requireValid(Array.isArray(audit), 'Expected audit rows');
        for (const { id, issue } of audit) {
          requireValid(ids.includes(id) && !labels.has(id) &&
            (issue === null || typeof issue === 'boolean'), 'Invalid audit observation');
          labels.set(id, issue);
        }

        // Finite bounds, including unsampled and inconclusive opportunities.
        function errors(found) {
          const candidates = rows.filter(row => row.found === found);
          return {
            min: candidates.filter(row => labels.get(row.id) === !found).length,
            max: candidates.filter(row => labels.get(row.id) !== found).length,
          };
        }
        function group(selected) {
          const groupRows = rows.filter(row => row.selected === selected);
          const verified = groupRows.filter(row => labels.get(row.id) != null).length;
          return {
            eligible: groupRows.length,
            drawn: groupRows.filter(row => ids.includes(row.id)).length,
            verified,
            unknown: groupRows.length - verified,
          };
        }
        return {
          method, seconds: { ...time }, selected: group(true), skipped: group(false),
          missed: errors(false), falseFlags: errors(true),
        };
      });
    }
    return { order, draw, scorecard };
  };
}
