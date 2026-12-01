import assert from 'node:assert/strict';
import { compute, defaultState, pairGroup, readResult, nameFromFile, seedFromFile, diffForSave, pruneOrphans, setResultByTeams, defaultBestOf, nextStageSeeds } from '../js/swiss.js';

let seed = 1;
const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

function makeState() {
  const s = defaultState();
  s.teams = Array.from({ length: 16 }, (_, i) => ({ id: `t${i + 1}`, name: `Team ${i + 1}`, seed: i + 1, logo: '' }));
  return s;
}
function playOpen(state) {
  const c = compute(state);
  const res = { ...state.results };
  let n = 0;
  for (const f of Object.values(c.frames)) for (const m of f.matches || []) {
    if (!m.key || m.winner) continue;
    const leftWins = rand() < 0.5 + (state.teams.find(t => t.id === m.b).seed - state.teams.find(t => t.id === m.a).seed) / 40;
    const map = () => { const ot = rand() < 0.15 ? 3 * Math.ceil(rand() * 2) : 0; const lo = Math.floor(rand() * (12 + ot)); return leftWins ? [13 + ot, lo] : [lo, 13 + ot]; };
    res[m.key] = { maps: m.bestOf === 1 ? [map()] : (rand() < 0.5 ? [map(), map()] : [map(), map().reverse(), map()]) };
    n++;
  }
  return { state: { ...state, results: res }, n };
}

// Basic helpers
assert.equal(nameFromFile('team_vitality.png'), 'team vitality');
assert.equal(nameFromFile('01 - Team Spirit.webp'), 'Team Spirit');
assert.equal(seedFromFile('01 - Team Spirit.webp'), 1);
assert.equal(seedFromFile('Team Spirit.webp'), null);
assert.deepEqual(readResult({ maps: [[13, 10]] }, 1).side, 0);
assert.deepEqual(readResult({ maps: [[13, 13]] }, 1).side, null);
assert.deepEqual(readResult({ maps: [[13, 10], [7, 13], [16, 14]] }, 3).display, [2, 1]);
assert.deepEqual(readResult({ maps: [[13, 10]] }, 3).side, null);
// Preliminary scorelines under 13 rounds stay undecided
assert.equal(readResult({ maps: [[10, 5]] }, 1).side, null);
assert.equal(readResult({ maps: [[10, 5]] }, 1).started, true);
assert.equal(readResult({ maps: [[12, 3]] }, 1).side, null);
assert.equal(readResult({ maps: [[16, 14]] }, 1).side, 0);
assert.deepEqual(readResult({ maps: [[13, 7], [5, 2]] }, 3).display, [1, 0]);
assert.equal(readResult({ maps: [[13, 7], [5, 2]] }, 3).maps.length, 2);
assert.equal(readResult({ maps: [[13, 7], [13, 2]] }, 3).side, 0);
assert.equal(defaultBestOf('0-0'), 1); assert.equal(defaultBestOf('1-1'), 1);
assert.equal(defaultBestOf('2-0'), 3); assert.equal(defaultBestOf('2-2'), 3); assert.equal(defaultBestOf('1-2'), 3);

// Round 1 / Round 2 seeding
{
  let s = makeState();
  let c = compute(s);
  assert.deepEqual(c.frames['0-0'].matches.map(m => [m.a, m.b]), Array.from({ length: 8 }, (_, i) => [`t${i + 1}`, `t${i + 9}`]));
  // Top seeds all win
  for (const m of c.frames['0-0'].matches) s.results[m.key] = { maps: [[13, 5]] };
  c = compute(s);
  assert.deepEqual(c.frames['1-0'].matches.map(m => [m.a, m.b]), [['t1', 't8'], ['t2', 't7'], ['t3', 't6'], ['t4', 't5']]);
  assert.deepEqual(c.frames['0-1'].matches.map(m => [m.a, m.b]), [['t9', 't16'], ['t10', 't15'], ['t11', 't14'], ['t12', 't13']]);
  assert.equal(c.frames['2-0'].matches.length, 0, 'round 3 waits for round 2');
}

// Valve 6-team table: rematch avoidance picks the next row
{
  const r = ['a', 'b', 'c', 'd', 'e', 'f'];
  const played = (x, y) => (x === 'a' && y === 'f') || (x === 'f' && y === 'a');
  assert.deepEqual(pairGroup(r, played), [['a', 'e'], ['b', 'f'], ['c', 'd']]);
  assert.deepEqual(pairGroup(r, () => false), [['a', 'f'], ['b', 'e'], ['c', 'd']]);
}

// Buchholz example from the spec
{
  // Simulate until round 3 is generated and check ranking order inside a group.
  let s = makeState();
  for (let i = 0; i < 2; i++) s = playOpen(s).state;
  const c = compute(s);
  for (const id of ['2-0', '1-1', '0-2']) {
    const ms = c.frames[id].matches;
    const group = ms.flatMap(m => [m.a, m.b]);
    const seedOf = x => s.teams.find(t => t.id === x).seed;
    const best = [...group].sort((p, q) => (c.buchholz[q] - c.buchholz[p]) || (seedOf(p) - seedOf(q)))[0];
    assert.equal(ms[0].a, best, `top Buchholz seed leads ${id}`);
    // Buchholz = sum of opponents' (w - l)
    for (const t of group) {
      const exp = c.records[t].opp.reduce((sum, o) => sum + c.records[o].w - c.records[o].l, 0);
      assert.equal(c.buchholz[t], exp);
    }
  }
}

// Monte Carlo: full stages are always valid
for (let run = 0; run < 3000; run++) {
  let s = makeState();
  for (let i = 0; i < 6; i++) { const r = playOpen(s); s = r.state; if (!r.n) break; }
  const c = compute(s);
  assert.ok(c.complete, 'stage completes');
  const count = id => c.frames[id].teams.length;
  assert.deepEqual(['3-0', '3-1', '3-2', '0-3', '1-3', '2-3'].map(count), [2, 3, 3, 2, 3, 3]);
  for (const [id, n] of Object.entries({ '0-0': 8, '1-0': 4, '0-1': 4, '2-0': 2, '1-1': 4, '0-2': 2, '2-1': 3, '1-2': 3, '2-2': 3 }))
    assert.equal(c.frames[id].matches.length, n, id);
  // No rematches anywhere
  for (const t of Object.keys(c.records)) {
    const o = c.records[t].opp; assert.equal(new Set(o).size, o.length, `rematch for ${t}`);
  }
  assert.equal(c.orphans.length, 0);
}

// Editing an early score clears downstream results
{
  let s = makeState();
  for (let i = 0; i < 6; i++) s = playOpen(s).state;
  const c = compute(s);
  const m = c.frames['0-0'].matches[0];
  const edited = { ...s, results: { ...s.results, [m.key]: { maps: [m.maps[0].slice().reverse()] } } };
  const d = diffForSave(s, edited);
  assert.ok(d.cleared.length > 0 && d.changedFrames.includes('1-0'));
  const pruned = pruneOrphans(edited);
  assert.equal(compute(pruned).orphans.length, 0);
}

// Map names ride along with their maps
{
  const r = readResult({ maps: [[13, 7], null, [null, null]], names: ['mirage', 'anc', 'Nuke'] }, 3);
  assert.deepEqual(r.lineup.map(x => x.name), ['mira', 'anc', 'nuke']);
  assert.deepEqual(r.lineup.map(x => x.m), [[13, 7], null, null]);
  assert.deepEqual(r.display, [1, 0]);
}

// Seed snapshots: a team's seed in a frame is its rank when that round was drawn
{
  let s = makeState();
  for (let i = 0; i < 6; i++) s = playOpen(s).state;
  const c = compute(s);
  for (let k = 1; k <= 16; k++) assert.equal(c.seeds['0-0'][`t${k}`].seed, k, 'round 1 seed = initial seed');
  for (const id of ['1-0', '0-1']) assert.deepEqual(Object.values(c.seeds[id]).map(x => x.seed).sort((a, b) => a - b), [1, 2, 3, 4, 5, 6, 7, 8]);
  for (const id of ['0-3', '1-3', '2-3', '3-0', '3-1', '3-2']) assert.ok(c.seeds[id], id);
}

// Automation helper
{
  let s = makeState();
  s = setResultByTeams(s, 't9', 't1', [[13, 11]]);
  const c = compute(s);
  assert.equal(c.frames['0-0'].matches[0].winner, 't9');
}

console.log('All Swiss engine tests passed');

// ── Full stages, step by step (one match at a time): standings, Buchholz after qualifying, next-stage seeds
{
  // Independent Buchholz from every decided match on the page
  const independent = c => {
    const r = {}, opp = {};
    for (const f of Object.values(c.frames)) for (const m of f.matches || []) {
      if (!m.winner) continue;
      for (const id of [m.a, m.b]) { r[id] ||= { w: 0, l: 0 }; opp[id] ||= []; }
      r[m.winner].w++; r[m.loser].l++; opp[m.a].push(m.b); opp[m.b].push(m.a);
    }
    return Object.fromEntries(Object.keys(r).map(id => [id, opp[id].reduce((s, o) => s + r[o].w - r[o].l, 0)]));
  };
  let moved = 0, reordered = 0;
  for (let run = 0; run < 300; run++) {
    let s = makeState();
    const seen = {};      // Buchholz of each team when it first reached 3-x
    let prevOrder = {};
    for (let step = 0; step < 40; step++) {
      const c0 = compute(s);
      const open = Object.values(c0.frames).flatMap(f => f.matches || []).filter(m => m.key && !m.winner);
      if (!open.length) break;
      const m = open[Math.floor(rand() * open.length)];
      const left = rand() < 0.5;
      const map = () => left ? [13, Math.floor(rand() * 12)] : [Math.floor(rand() * 12), 13];
      s = { ...s, results: { ...s.results, [m.key]: { maps: m.bestOf === 1 ? [map()] : [map(), map()] } } };
      const c = compute(s);
      const ind = independent(c);
      for (const [id, b] of Object.entries(ind)) assert.equal(c.buchholz[id], b, `Buchholz of ${id}`);
      for (const fid of ['3-0', '3-1', '3-2', '0-3', '1-3', '2-3']) {
        const t = c.frames[fid].teams;
        for (let i = 1; i < t.length; i++) {
          const [a, b] = [t[i - 1], t[i]];
          assert.ok(c.buchholz[a] > c.buchholz[b] || (c.buchholz[a] === c.buchholz[b] && +a.slice(1) < +b.slice(1)), `${fid} order`);
        }
        t.forEach((id, i) => assert.equal(c.seeds[fid][id].seed, i + 1, 'tooltip seed = position'));
        t.forEach((id, i) => assert.equal(c.seeds[fid][id].buchholz, c.buchholz[id], 'tooltip Buchholz is live'));
        if (prevOrder[fid] && prevOrder[fid].length === t.length && prevOrder[fid].join() !== t.join()) reordered++;
        prevOrder[fid] = t;
        for (const id of t) if (fid[0] === '3') { if (!(id in seen)) seen[id] = c.buchholz[id]; else if (seen[id] !== c.buchholz[id]) { moved++; seen[id] = c.buchholz[id]; } }
      }
    }
    const c = compute(s);
    assert.ok(c.complete, 'stage finishes');
    assert.equal(c.advanced.length, 8); assert.equal(c.eliminated.length, 8);
    const next = nextStageSeeds(s);
    assert.deepEqual(next.map(t => t.seed), [9, 10, 11, 12, 13, 14, 15, 16]);
    assert.deepEqual(next.map(t => t.id), [...c.frames['3-0'].teams, ...c.frames['3-1'].teams, ...c.frames['3-2'].teams]);
  }
  assert.ok(moved > 0, 'Buchholz changes after qualifying are picked up');
  assert.ok(reordered > 0, 'Advanced frames re-sort when it does');
  console.log(`  300 stages played match by match: ${moved} post-qualification Buchholz changes, ${reordered} re-sorts`);
  // Unfinished stage: no next-stage seeds
  assert.equal(nextStageSeeds(makeState()), null);
}
