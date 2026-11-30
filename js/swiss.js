// Swiss-system engine for a 16-team, 3-wins-to-advance stage (Valve Major format).
// Pure logic, no DOM: works in the browser and in Node (tests/automation).

export const WIN_TARGET = 3;

// Every frame on the page, in Figma coordinates (Frame 1 origin).
// col = column index used for hover displacement.
export const FRAMES = [
  { id: '0-0', kind: 'match', round: 1, col: 0, y: 511, h: 731, matches: 8 },
  { id: '1-0', kind: 'match', round: 2, col: 1, y: 434, h: 411, matches: 4 },
  { id: '0-1', kind: 'match', round: 2, col: 1, y: 909, h: 411, matches: 4 },
  { id: '2-0', kind: 'match', round: 3, col: 2, y: 356, h: 251, matches: 2 },
  { id: '1-1', kind: 'match', round: 3, col: 2, y: 671, h: 411, matches: 4 },
  { id: '0-2', kind: 'match', round: 3, col: 2, y: 1146, h: 251, matches: 2 },
  { id: '3-0', kind: 'advanced', col: 3, y: 45, h: 405, slots: 2 },
  { id: '2-1', kind: 'match', round: 4, col: 3, y: 514, h: 331, matches: 3 },
  { id: '1-2', kind: 'match', round: 4, col: 3, y: 909, h: 331, matches: 3 },
  { id: '0-3', kind: 'eliminated', col: 3, y: 1304, h: 405, slots: 2 },
  { id: '3-1', kind: 'advanced', col: 4, y: 82, h: 565, slots: 3 },
  { id: '2-2', kind: 'match', round: 5, col: 4, y: 711, h: 331, matches: 3 },
  { id: '1-3', kind: 'eliminated', col: 4, y: 1106, h: 565, slots: 3 },
  { id: '3-2', kind: 'advanced', col: 5, y: 280, h: 565, slots: 3 },
  { id: '2-3', kind: 'eliminated', col: 5, y: 909, h: 565, slots: 3 },
];
export const FRAME_BY_ID = Object.fromEntries(FRAMES.map(f => [f.id, f]));
export const MATCH_FRAMES = FRAMES.filter(f => f.kind === 'match');

// Advancement (a team on 2 wins) and elimination (a team on 2 losses) matches are Bo3.
export function defaultBestOf(frameId) {
  const [w, l] = frameId.split('-').map(Number);
  return (w === WIN_TARGET - 1 || l === WIN_TARGET - 1) ? 3 : 1;
}

export function defaultState() {
  const frames = {};
  for (const f of MATCH_FRAMES) frames[f.id] = { bestOf: defaultBestOf(f.id), date: '' };
  return {
    version: 1,
    header: { line1: '', line2: '', stage: '' },   // blank = automatic title from the major / stage tabs
    teams: [],          // { id, name, logo, seed }
    frames,             // { [frameId]: { bestOf, date } }
    results: {},        // { [matchKey]: { maps: [[left,right], ...] } }
    overrides: {},      // { [frameId]: { [matchIndex]: [leftTeamId, rightTeamId] } }
  };
}

export const matchKey = (frameId, a, b) => `${frameId}|${a}|${b}`;

// Turn a team logo file name into a display name: "team_vitality-2026.png" -> "Team Vitality 2026"
export function nameFromFile(fileName) {
  return fileName
    .replace(/\.[^.]+$/, '')
    .replace(/^\s*\d{1,2}\s*[-_. ]\s*/, '') // optional "01 - " seed prefix
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
// Optional seed prefix in a file name: "01 Team Vitality.png" -> 1
export function seedFromFile(fileName) {
  const m = fileName.match(/^\s*(\d{1,2})\s*[-_. ]/);
  const n = m ? Number(m[1]) : NaN;
  return n >= 1 && n <= 16 ? n : null;
}

// A map only has a winner once a team reaches this many rounds (MR12; overtime finishes go higher, e.g. 16:14).
// Anything below, such as a live 10:5, is shown but stays undecided.
export const ROUNDS_TO_WIN = 13;
export const mapSide = m => (Math.max(m[0], m[1]) >= ROUNDS_TO_WIN && m[0] !== m[1]) ? (m[0] > m[1] ? 0 : 1) : null;

export const MAP_NAME_MAX = 4;
const mapName = n => String(n || '').trim().slice(0, MAP_NAME_MAX).toLowerCase();

/**
 * Interpret a result for a given format. side: 0 = left won, 1 = right won, null = undecided.
 * maps: every map with a score (decided or in progress), in order; names: their map names.
 * lineup: what the series hover shows — maps with a score and/or a name, up to bestOf, ending once the series is won.
 * display: the round score (Bo1) or series score (Bo3).
 */
export function readResult(result, bestOf) {
  const raw = result?.maps || [], rawNames = result?.names || [];
  const n = Math.max(raw.length, rawNames.length);
  const entries = [];
  for (let i = 0; i < n; i++) {
    const m = raw[i], scored = Array.isArray(m) && isNum(m[0]) && isNum(m[1]);
    const name = mapName(rawNames[i]);
    if (scored || name) entries.push({ m: scored ? [m[0], m[1]] : null, name });
  }
  const scored = entries.filter(e => e.m);
  if (bestOf === 1) {
    const e = scored[0];
    if (!e) return { started: false, side: null, display: null, maps: [], names: [], lineup: entries.slice(0, 1).map(x => ({ ...x, side: null })) };
    return { started: true, side: mapSide(e.m), display: [e.m[0], e.m[1]], maps: [e.m], names: [e.name], lineup: [{ ...e, side: mapSide(e.m) }] };
  }
  const need = Math.ceil(bestOf / 2);
  const series = [0, 0];
  const used = [], lineup = [];
  for (const e of entries) {
    if (series[0] >= need || series[1] >= need || lineup.length >= bestOf) break;
    const s = e.m ? mapSide(e.m) : null;
    lineup.push({ ...e, side: s });
    if (e.m) { used.push(e); if (s !== null) series[s]++; }
  }
  const side = series[0] >= need ? 0 : series[1] >= need ? 1 : null;
  return { started: used.length > 0, side, display: series, maps: used.map(e => e.m), names: used.map(e => e.name), lineup };
}
const isNum = v => typeof v === 'number' && Number.isFinite(v) && v >= 0;

// Valve Major rulebook pairing priority for a 6-team group (1-based seeds within the group).
const VALVE_6 = [
  [[1, 6], [2, 5], [3, 4]], [[1, 6], [2, 4], [3, 5]], [[1, 5], [2, 6], [3, 4]],
  [[1, 5], [2, 4], [3, 6]], [[1, 4], [2, 6], [3, 5]], [[1, 4], [2, 5], [3, 6]],
  [[1, 6], [2, 3], [4, 5]], [[1, 5], [2, 3], [4, 6]], [[1, 3], [2, 6], [4, 5]],
  [[1, 3], [2, 5], [4, 6]], [[1, 4], [2, 3], [5, 6]], [[1, 3], [2, 4], [5, 6]],
  [[1, 2], [3, 6], [4, 5]], [[1, 2], [3, 5], [4, 6]], [[1, 2], [3, 4], [5, 6]],
];

/** Pair a ranked list (best first) avoiding rematches. Returns [[a,b],...] or null. */
export function pairGroup(ranked, havePlayed) {
  const n = ranked.length;
  if (n === 6) {
    for (const row of VALVE_6) {
      const pairs = row.map(([i, j]) => [ranked[i - 1], ranked[j - 1]]);
      if (pairs.every(([a, b]) => !havePlayed(a, b))) return pairs;
    }
    return VALVE_6[0].map(([i, j]) => [ranked[i - 1], ranked[j - 1]]);
  }
  // General case (4 / 8 teams): highest remaining seed takes the lowest seed it hasn't played,
  // backtracking if that leaves the rest unpairable. For 4 teams this equals Valve's table.
  const solve = (pool) => {
    if (pool.length === 0) return [];
    const [top, ...rest] = pool;
    for (let k = rest.length - 1; k >= 0; k--) {
      const opp = rest[k];
      if (havePlayed(top, opp)) continue;
      const sub = solve(rest.filter((_, i) => i !== k));
      if (sub) return [[top, opp], ...sub];
    }
    return null;
  };
  const res = solve(ranked);
  if (res) return res;
  // Unavoidable rematch: fall back to plain high-vs-low.
  return Array.from({ length: n / 2 }, (_, i) => [ranked[i], ranked[n - 1 - i]]);
}

/**
 * Compute the full bracket from teams + results.
 * Returns frames (matches / team slots), per-team records, Buchholz, and orphaned result keys.
 */
export function compute(state) {
  const teams = [...(state.teams || [])].filter(t => t.seed >= 1 && t.seed <= 16).sort((a, b) => a.seed - b.seed);
  const byId = Object.fromEntries((state.teams || []).map(t => [t.id, t]));
  const seedOf = id => byId[id]?.seed ?? 99;
  const rec = {};
  for (const t of teams) rec[t.id] = { w: 0, l: 0, opp: [] };
  const played = (a, b) => rec[a]?.opp.includes(b);
  const buchholz = id => rec[id].opp.reduce((s, o) => s + (rec[o].w - rec[o].l), 0);

  const out = { frames: {}, records: rec, buchholz: {}, rounds: [], usedKeys: new Set(), complete: false, seeds: {} };
  // Snapshot of each team as it entered a frame: seed within that group, record, Buchholz and opponents then.
  const snapshot = (frameId, ranked) => {
    out.seeds[frameId] = Object.fromEntries(ranked.map((id, i) => [id, {
      seed: i + 1, w: rec[id].w, l: rec[id].l, buchholz: buchholz(id),
      opps: rec[id].opp.map(o => ({ id: o, w: rec[o].w, l: rec[o].l })),
    }]));
  };
  const frameSettings = id => ({ bestOf: defaultBestOf(id), date: '', ...(state.frames?.[id] || {}) });
  for (const f of FRAMES) {
    out.frames[f.id] = { ...f, matches: [], teams: [] };
    if (f.kind === 'match') Object.assign(out.frames[f.id], frameSettings(f.id));
  }

  const buildFrame = (frameId, pairs) => {
    const fs = frameSettings(frameId);
    const ov = state.overrides?.[frameId] || {};
    const matches = pairs.map(([a, b], i) => {
      const o = ov[i];
      if (o && o[0] && o[1] && byId[o[0]] && byId[o[1]] && o[0] !== o[1]) [a, b] = o;
      const key = matchKey(frameId, a, b);
      const r = readResult(state.results?.[key], fs.bestOf);
      out.usedKeys.add(key);
      return {
        index: i, key, frameId, bestOf: fs.bestOf, a, b,
        result: state.results?.[key] || null, ...r,
        winner: r.side === null ? null : (r.side === 0 ? a : b),
        loser: r.side === null ? null : (r.side === 0 ? b : a),
      };
    });
    Object.assign(out.frames[frameId], { matches, bestOf: fs.bestOf, date: fs.date });
    return matches;
  };

  // Round 1: 1v9, 2v10 ... 8v16
  let pending = null;
  if (teams.length === 16) {
    pending = [{ id: '0-0', pairs: Array.from({ length: 8 }, (_, i) => [teams[i].id, teams[i + 8].id]) }];
    snapshot('0-0', teams.map(t => t.id));
  } else {
    // Partial setup: show whatever seeds exist in round 1 so the page still renders.
    const at = s => teams.find(t => t.seed === s)?.id || null;
    out.frames['0-0'].bestOf = frameSettings('0-0').bestOf;
    out.frames['0-0'].date = frameSettings('0-0').date;
    out.frames['0-0'].matches = Array.from({ length: 8 }, (_, i) => ({
      index: i, key: null, frameId: '0-0', bestOf: frameSettings('0-0').bestOf, a: at(i + 1), b: at(i + 9),
      started: false, side: null, display: null, winner: null, loser: null, maps: [],
    }));
  }

  for (let round = 1; pending && round <= 5; round++) {
    const all = pending.flatMap(g => buildFrame(g.id, g.pairs));
    const done = all.every(m => m.winner);
    out.rounds.push({ round, complete: done, frames: pending.map(g => g.id) });
    if (!done) { pending = null; break; }
    for (const m of all) {
      rec[m.winner].w++; rec[m.loser].l++;
      rec[m.a].opp.push(m.b); rec[m.b].opp.push(m.a);
    }
    if (round === 5) { pending = null; break; }
    // Group the teams still alive by record.
    const groups = {};
    for (const t of teams) {
      const r = rec[t.id];
      if (r.w >= WIN_TARGET || r.l >= WIN_TARGET) continue;
      (groups[`${r.w}-${r.l}`] ||= []).push(t.id);
    }
    const next = round + 1;
    pending = Object.entries(groups)
      .sort(([a], [b]) => FRAMES.findIndex(f => f.id === a) - FRAMES.findIndex(f => f.id === b))
      .map(([id, ids]) => {
        const ranked = next === 2
          ? [...ids].sort((a, b) => seedOf(a) - seedOf(b))
          : [...ids].sort((a, b) => (buchholz(b) - buchholz(a)) || (seedOf(a) - seedOf(b)));
        const pairs = next === 2
          ? ranked.slice(0, ranked.length / 2).map((a, i) => [a, ranked[ranked.length - 1 - i]])
          : pairGroup(ranked, played);
        snapshot(id, ranked);
        return { id, pairs };
      });
  }

  // Advanced / eliminated slots, ordered by initial seed.
  for (const t of teams) {
    const r = rec[t.id];
    if (r.w >= WIN_TARGET) out.frames[`${WIN_TARGET}-${r.l}`]?.teams.push(t.id);
    else if (r.l >= WIN_TARGET) out.frames[`${r.w}-${WIN_TARGET}`]?.teams.push(t.id);
  }
  for (const f of FRAMES) if (f.kind !== 'match') {
    out.frames[f.id].teams.sort((a, b) => seedOf(a) - seedOf(b));
    // Final standing inside an Advanced / Eliminated frame
    if (out.frames[f.id].teams.length)
      snapshot(f.id, [...out.frames[f.id].teams].sort((a, b) => (buchholz(b) - buchholz(a)) || (seedOf(a) - seedOf(b))));
  }
  for (const t of teams) out.buchholz[t.id] = buchholz(t.id);

  out.orphans = Object.keys(state.results || {}).filter(k => !out.usedKeys.has(k));
  out.complete = out.rounds.length === 5 && out.rounds[4].complete;
  return out;
}

/** What a save would change downstream: results that would be discarded and frames whose pairings move. */
export function diffForSave(before, after) {
  const A = compute(before), B = compute(after);
  const cleared = B.orphans.filter(k => after.results[k] && A.usedKeys.has(k));
  const changedFrames = MATCH_FRAMES.map(f => f.id).filter(id => {
    const pa = A.frames[id].matches.map(m => `${m.a}|${m.b}`).join(',');
    const pb = B.frames[id].matches.map(m => `${m.a}|${m.b}`).join(',');
    return pa !== pb && A.frames[id].matches.some(m => m.key);
  });
  return { cleared, changedFrames, after: B };
}

/** Drop results that no longer belong to any match (call after confirming a save). */
export function pruneOrphans(state) {
  const { orphans } = compute(state);
  const results = { ...state.results };
  for (const k of orphans) delete results[k];
  return { ...state, results };
}

/** Helper for automation: set a match result by the two team ids, wherever that match currently is. */
export function setResultByTeams(state, teamA, teamB, maps) {
  const c = compute(state);
  for (const f of MATCH_FRAMES) for (const m of c.frames[f.id].matches) {
    if (!m.key || m.winner) continue;
    if (m.a === teamA && m.b === teamB) return { ...state, results: { ...state.results, [m.key]: { maps } } };
    if (m.a === teamB && m.b === teamA) return { ...state, results: { ...state.results, [m.key]: { maps: maps.map(([x, y]) => [y, x]) } } };
  }
  throw new Error('No open match between those teams');
}// Swiss-system engine for a 16-team, 3-wins-to-advance stage (Valve Major format).
// Pure logic, no DOM: works in the browser and in Node (tests/automation).

export const WIN_TARGET = 3;

// Every frame on the page, in Figma coordinates (Frame 1 origin).
// col = column index used for hover displacement.
export const FRAMES = [
  { id: '0-0', kind: 'match', round: 1, col: 0, y: 511, h: 731, matches: 8 },
  { id: '1-0', kind: 'match', round: 2, col: 1, y: 434, h: 411, matches: 4 },
  { id: '0-1', kind: 'match', round: 2, col: 1, y: 909, h: 411, matches: 4 },
  { id: '2-0', kind: 'match', round: 3, col: 2, y: 356, h: 251, matches: 2 },
  { id: '1-1', kind: 'match', round: 3, col: 2, y: 671, h: 411, matches: 4 },
  { id: '0-2', kind: 'match', round: 3, col: 2, y: 1146, h: 251, matches: 2 },
  { id: '3-0', kind: 'advanced', col: 3, y: 45, h: 405, slots: 2 },
  { id: '2-1', kind: 'match', round: 4, col: 3, y: 514, h: 331, matches: 3 },
  { id: '1-2', kind: 'match', round: 4, col: 3, y: 909, h: 331, matches: 3 },
  { id: '0-3', kind: 'eliminated', col: 3, y: 1304, h: 405, slots: 2 },
  { id: '3-1', kind: 'advanced', col: 4, y: 82, h: 565, slots: 3 },
  { id: '2-2', kind: 'match', round: 5, col: 4, y: 711, h: 331, matches: 3 },
  { id: '1-3', kind: 'eliminated', col: 4, y: 1106, h: 565, slots: 3 },
  { id: '3-2', kind: 'advanced', col: 5, y: 280, h: 565, slots: 3 },
  { id: '2-3', kind: 'eliminated', col: 5, y: 909, h: 565, slots: 3 },
];
export const FRAME_BY_ID = Object.fromEntries(FRAMES.map(f => [f.id, f]));
export const MATCH_FRAMES = FRAMES.filter(f => f.kind === 'match');

// Advancement (a team on 2 wins) and elimination (a team on 2 losses) matches are Bo3.
export function defaultBestOf(frameId) {
  const [w, l] = frameId.split('-').map(Number);
  return (w === WIN_TARGET - 1 || l === WIN_TARGET - 1) ? 3 : 1;
}

export function defaultState() {
  const frames = {};
  for (const f of MATCH_FRAMES) frames[f.id] = { bestOf: defaultBestOf(f.id), date: '' };
  return {
    version: 1,
    header: { line1: '', line2: '', stage: '' },   // blank = automatic title from the major / stage tabs
    teams: [],          // { id, name, logo, seed }
    frames,             // { [frameId]: { bestOf, date } }
    results: {},        // { [matchKey]: { maps: [[left,right], ...] } }
    overrides: {},      // { [frameId]: { [matchIndex]: [leftTeamId, rightTeamId] } }
  };
}

export const matchKey = (frameId, a, b) => `${frameId}|${a}|${b}`;

// Turn a team logo file name into a display name: "team_vitality-2026.png" -> "Team Vitality 2026"
export function nameFromFile(fileName) {
  return fileName
    .replace(/\.[^.]+$/, '')
    .replace(/^\s*\d{1,2}\s*[-_. ]\s*/, '') // optional "01 - " seed prefix
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
// Optional seed prefix in a file name: "01 Team Vitality.png" -> 1
export function seedFromFile(fileName) {
  const m = fileName.match(/^\s*(\d{1,2})\s*[-_. ]/);
  const n = m ? Number(m[1]) : NaN;
  return n >= 1 && n <= 16 ? n : null;
}

// A map only has a winner once a team reaches this many rounds (MR12; overtime finishes go higher, e.g. 16:14).
// Anything below, such as a live 10:5, is shown but stays undecided.
export const ROUNDS_TO_WIN = 13;
export const mapSide = m => (Math.max(m[0], m[1]) >= ROUNDS_TO_WIN && m[0] !== m[1]) ? (m[0] > m[1] ? 0 : 1) : null;

/**
 * Interpret a result for a given format. side: 0 = left won, 1 = right won, null = undecided.
 * maps: every map entered (decided or in progress), in order; display: the round score (Bo1) or series score (Bo3).
 */
export function readResult(result, bestOf) {
  const maps = (result?.maps || []).filter(m => Array.isArray(m) && isNum(m[0]) && isNum(m[1]));
  if (bestOf === 1) {
    const m = maps[0];
    if (!m) return { started: false, side: null, display: null, maps: [] };
    return { started: true, side: mapSide(m), display: [m[0], m[1]], maps: [m] };
  }
  const need = Math.ceil(bestOf / 2);
  const series = [0, 0];
  const used = [];
  for (const m of maps) {
    if (series[0] >= need || series[1] >= need || used.length >= bestOf) break;
    used.push(m);
    const s = mapSide(m);
    if (s !== null) series[s]++;
  }
  const side = series[0] >= need ? 0 : series[1] >= need ? 1 : null;
  return { started: used.length > 0, side, display: series, maps: used };
}
const isNum = v => typeof v === 'number' && Number.isFinite(v) && v >= 0;

// Valve Major rulebook pairing priority for a 6-team group (1-based seeds within the group).
const VALVE_6 = [
  [[1, 6], [2, 5], [3, 4]], [[1, 6], [2, 4], [3, 5]], [[1, 5], [2, 6], [3, 4]],
  [[1, 5], [2, 4], [3, 6]], [[1, 4], [2, 6], [3, 5]], [[1, 4], [2, 5], [3, 6]],
  [[1, 6], [2, 3], [4, 5]], [[1, 5], [2, 3], [4, 6]], [[1, 3], [2, 6], [4, 5]],
  [[1, 3], [2, 5], [4, 6]], [[1, 4], [2, 3], [5, 6]], [[1, 3], [2, 4], [5, 6]],
  [[1, 2], [3, 6], [4, 5]], [[1, 2], [3, 5], [4, 6]], [[1, 2], [3, 4], [5, 6]],
];

/** Pair a ranked list (best first) avoiding rematches. Returns [[a,b],...] or null. */
export function pairGroup(ranked, havePlayed) {
  const n = ranked.length;
  if (n === 6) {
    for (const row of VALVE_6) {
      const pairs = row.map(([i, j]) => [ranked[i - 1], ranked[j - 1]]);
      if (pairs.every(([a, b]) => !havePlayed(a, b))) return pairs;
    }
    return VALVE_6[0].map(([i, j]) => [ranked[i - 1], ranked[j - 1]]);
  }
  // General case (4 / 8 teams): highest remaining seed takes the lowest seed it hasn't played,
  // backtracking if that leaves the rest unpairable. For 4 teams this equals Valve's table.
  const solve = (pool) => {
    if (pool.length === 0) return [];
    const [top, ...rest] = pool;
    for (let k = rest.length - 1; k >= 0; k--) {
      const opp = rest[k];
      if (havePlayed(top, opp)) continue;
      const sub = solve(rest.filter((_, i) => i !== k));
      if (sub) return [[top, opp], ...sub];
    }
    return null;
  };
  const res = solve(ranked);
  if (res) return res;
  // Unavoidable rematch: fall back to plain high-vs-low.
  return Array.from({ length: n / 2 }, (_, i) => [ranked[i], ranked[n - 1 - i]]);
}

/**
 * Compute the full bracket from teams + results.
 * Returns frames (matches / team slots), per-team records, Buchholz, and orphaned result keys.
 */
export function compute(state) {
  const teams = [...(state.teams || [])].filter(t => t.seed >= 1 && t.seed <= 16).sort((a, b) => a.seed - b.seed);
  const byId = Object.fromEntries((state.teams || []).map(t => [t.id, t]));
  const seedOf = id => byId[id]?.seed ?? 99;
  const rec = {};
  for (const t of teams) rec[t.id] = { w: 0, l: 0, opp: [] };
  const played = (a, b) => rec[a]?.opp.includes(b);
  const buchholz = id => rec[id].opp.reduce((s, o) => s + (rec[o].w - rec[o].l), 0);

  const out = { frames: {}, records: rec, buchholz: {}, rounds: [], usedKeys: new Set(), complete: false, seeds: {} };
  // Snapshot of each team as it entered a frame: seed within that group, record, Buchholz and opponents then.
  const snapshot = (frameId, ranked) => {
    out.seeds[frameId] = Object.fromEntries(ranked.map((id, i) => [id, {
      seed: i + 1, w: rec[id].w, l: rec[id].l, buchholz: buchholz(id),
      opps: rec[id].opp.map(o => ({ id: o, w: rec[o].w, l: rec[o].l })),
    }]));
  };
  const frameSettings = id => ({ bestOf: defaultBestOf(id), date: '', ...(state.frames?.[id] || {}) });
  for (const f of FRAMES) {
    out.frames[f.id] = { ...f, matches: [], teams: [] };
    if (f.kind === 'match') Object.assign(out.frames[f.id], frameSettings(f.id));
  }

  const buildFrame = (frameId, pairs) => {
    const fs = frameSettings(frameId);
    const ov = state.overrides?.[frameId] || {};
    const matches = pairs.map(([a, b], i) => {
      const o = ov[i];
      if (o && o[0] && o[1] && byId[o[0]] && byId[o[1]] && o[0] !== o[1]) [a, b] = o;
      const key = matchKey(frameId, a, b);
      const r = readResult(state.results?.[key], fs.bestOf);
      out.usedKeys.add(key);
      return {
        index: i, key, frameId, bestOf: fs.bestOf, a, b,
        result: state.results?.[key] || null, ...r,
        winner: r.side === null ? null : (r.side === 0 ? a : b),
        loser: r.side === null ? null : (r.side === 0 ? b : a),
      };
    });
    Object.assign(out.frames[frameId], { matches, bestOf: fs.bestOf, date: fs.date });
    return matches;
  };

  // Round 1: 1v9, 2v10 ... 8v16
  let pending = null;
  if (teams.length === 16) {
    pending = [{ id: '0-0', pairs: Array.from({ length: 8 }, (_, i) => [teams[i].id, teams[i + 8].id]) }];
    snapshot('0-0', teams.map(t => t.id));
  } else {
    // Partial setup: show whatever seeds exist in round 1 so the page still renders.
    const at = s => teams.find(t => t.seed === s)?.id || null;
    out.frames['0-0'].bestOf = frameSettings('0-0').bestOf;
    out.frames['0-0'].date = frameSettings('0-0').date;
    out.frames['0-0'].matches = Array.from({ length: 8 }, (_, i) => ({
      index: i, key: null, frameId: '0-0', bestOf: frameSettings('0-0').bestOf, a: at(i + 1), b: at(i + 9),
      started: false, side: null, display: null, winner: null, loser: null, maps: [],
    }));
  }

  for (let round = 1; pending && round <= 5; round++) {
    const all = pending.flatMap(g => buildFrame(g.id, g.pairs));
    const done = all.every(m => m.winner);
    out.rounds.push({ round, complete: done, frames: pending.map(g => g.id) });
    if (!done) { pending = null; break; }
    for (const m of all) {
      rec[m.winner].w++; rec[m.loser].l++;
      rec[m.a].opp.push(m.b); rec[m.b].opp.push(m.a);
    }
    if (round === 5) { pending = null; break; }
    // Group the teams still alive by record.
    const groups = {};
    for (const t of teams) {
      const r = rec[t.id];
      if (r.w >= WIN_TARGET || r.l >= WIN_TARGET) continue;
      (groups[`${r.w}-${r.l}`] ||= []).push(t.id);
    }
    const next = round + 1;
    pending = Object.entries(groups)
      .sort(([a], [b]) => FRAMES.findIndex(f => f.id === a) - FRAMES.findIndex(f => f.id === b))
      .map(([id, ids]) => {
        const ranked = next === 2
          ? [...ids].sort((a, b) => seedOf(a) - seedOf(b))
          : [...ids].sort((a, b) => (buchholz(b) - buchholz(a)) || (seedOf(a) - seedOf(b)));
        const pairs = next === 2
          ? ranked.slice(0, ranked.length / 2).map((a, i) => [a, ranked[ranked.length - 1 - i]])
          : pairGroup(ranked, played);
        snapshot(id, ranked);
        return { id, pairs };
      });
  }

  // Advanced / eliminated slots, ordered by initial seed.
  for (const t of teams) {
    const r = rec[t.id];
    if (r.w >= WIN_TARGET) out.frames[`${WIN_TARGET}-${r.l}`]?.teams.push(t.id);
    else if (r.l >= WIN_TARGET) out.frames[`${r.w}-${WIN_TARGET}`]?.teams.push(t.id);
  }
  for (const f of FRAMES) if (f.kind !== 'match') {
    out.frames[f.id].teams.sort((a, b) => seedOf(a) - seedOf(b));
    // Final standing inside an Advanced / Eliminated frame
    if (out.frames[f.id].teams.length)
      snapshot(f.id, [...out.frames[f.id].teams].sort((a, b) => (buchholz(b) - buchholz(a)) || (seedOf(a) - seedOf(b))));
  }
  for (const t of teams) out.buchholz[t.id] = buchholz(t.id);

  out.orphans = Object.keys(state.results || {}).filter(k => !out.usedKeys.has(k));
  out.complete = out.rounds.length === 5 && out.rounds[4].complete;
  return out;
}

/** What a save would change downstream: results that would be discarded and frames whose pairings move. */
export function diffForSave(before, after) {
  const A = compute(before), B = compute(after);
  const cleared = B.orphans.filter(k => after.results[k] && A.usedKeys.has(k));
  const changedFrames = MATCH_FRAMES.map(f => f.id).filter(id => {
    const pa = A.frames[id].matches.map(m => `${m.a}|${m.b}`).join(',');
    const pb = B.frames[id].matches.map(m => `${m.a}|${m.b}`).join(',');
    return pa !== pb && A.frames[id].matches.some(m => m.key);
  });
  return { cleared, changedFrames, after: B };
}

/** Drop results that no longer belong to any match (call after confirming a save). */
export function pruneOrphans(state) {
  const { orphans } = compute(state);
  const results = { ...state.results };
  for (const k of orphans) delete results[k];
  return { ...state, results };
}

/** Helper for automation: set a match result by the two team ids, wherever that match currently is. */
export function setResultByTeams(state, teamA, teamB, maps) {
  const c = compute(state);
  for (const f of MATCH_FRAMES) for (const m of c.frames[f.id].matches) {
    if (!m.key || m.winner) continue;
    if (m.a === teamA && m.b === teamB) return { ...state, results: { ...state.results, [m.key]: { maps } } };
    if (m.a === teamB && m.b === teamA) return { ...state, results: { ...state.results, [m.key]: { maps: maps.map(([x, y]) => [y, x]) } } };
  }
  throw new Error('No open match between those teams');
}
