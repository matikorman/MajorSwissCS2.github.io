// Admin portal: majors → stages. Teams library (shared), each major's 32 teams, seeding, scores, frame settings.
import { createStore, normalizeStage } from './store.js';
import { compute, diffForSave, pruneOrphans, MATCH_FRAMES, nameFromFile, seedFromFile, readResult, nextStageSeeds, NEXT_STAGE_FIRST_SEED } from './swiss.js';
import { STAGES, TEAMS_PER_MAJOR, DEFAULT_MAJOR, stageDocId, autoHeader, loadIndex, newMajorId } from './majors.js';

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clone = o => JSON.parse(JSON.stringify(o));
const label = id => id.replace('-', ':');
const byName = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true });

let store, index, majorId, stageN, saved, draft, library = [], unsubscribe = null, unsubscribePrev = null, carried = null;
let showFilter = 'major', search = '';

/* ------------------------------------------------------------------ boot */
store = await createStore();
const modeEl = $('#mode');
modeEl.textContent = store.mode === 'demo' ? 'Demo mode — saved in this browser' : 'Live';
modeEl.className = `badge ${store.mode === 'demo' ? 'demo' : 'live'}`;

if (store.mode === 'supabase' && !(await store.auth.user())) {
  $('#login').hidden = false;
  $('#login-form').addEventListener('submit', async e => {
    e.preventDefault();
    const f = new FormData(e.target);
    try { await store.auth.signIn(f.get('email'), f.get('password')); $('#login').hidden = true; start(); }
    catch (err) { $('#login-error').textContent = err.message; }
  });
} else start();

async function start() {
  $('#app').hidden = false;
  if (store.mode === 'supabase') $('#signout').hidden = false;
  if (store.mode === 'demo') $('#reset-demo').hidden = false;
  index = await loadIndex(store, { migrate: true });
  library = (await store.listTeams()).sort(byName);
  const q = new URLSearchParams(location.search);
  majorId = index.majors.some(m => m.id === q.get('major')) ? q.get('major') : index.majors[0].id;
  stageN = Number(q.get('stage')) || major().activeStage || 1;
  store.subscribeDoc('majors', idx => { if (idx?.majors) { index = idx; renderTabs(); renderMajor(); } });
  await openStage();
}

const major = () => index.majors.find(m => m.id === majorId) || index.majors[0];
const docId = () => stageDocId(majorId, stageN);

async function openStage() {
  unsubscribe?.();
  saved = normalizeStage(await store.loadDoc(docId()));
  draft = clone(saved);
  unsubscribe = store.subscribeDoc(docId(), raw => {
    const s = normalizeStage(raw);
    if (!isDirty()) { saved = s; draft = clone(s); renderStage(); toast('Updated from another session'); }
    else { saved = s; toast('Someone else saved this stage — saving now will overwrite their changes'); }
  });
  history.replaceState(null, '', `?major=${encodeURIComponent(majorId)}&stage=${stageN}`);
  renderTabs(); renderMajor(); renderLibrary(); renderStage();
  await watchPreviousStage();
}

/* ------------------------------------------------------------------ seeds 9-16 from the previous stage */
// The 8 teams advancing from stage n-1 take seeds 9-16 here, in standing order (#1 of 3-0 … #3 of 3-2).
// Empty seeds fill in automatically once that stage is finished; anything already seeded is only replaced on request,
// since the order can still change if a late result moves someone's Buchholz.
async function watchPreviousStage() {
  unsubscribePrev?.(); unsubscribePrev = null; carried = null;
  if (stageN <= 1) { renderCarry(); return; }
  const prevId = stageDocId(majorId, stageN - 1);
  const m = majorId, n = stageN;
  const update = raw => { if (majorId !== m || stageN !== n) return; carried = { stage: stageN - 1, seeds: raw ? nextStageSeeds(normalizeStage(raw)) : null }; autoCarry(); renderCarry(); };
  update(await store.loadDoc(prevId));
  unsubscribePrev = store.subscribeDoc(prevId, update);
}
const carrySlots = () => draft.teams.filter(t => t.seed >= NEXT_STAGE_FIRST_SEED);
const carryMatches = () => carried?.seeds && carried.seeds.every(c => draft.teams.some(t => t.id === c.id && t.seed === c.seed));
function applyCarry() {
  const ids = new Set(carried.seeds.map(t => t.id));
  const clashes = draft.teams.filter(t => ids.has(t.id) && t.seed < NEXT_STAGE_FIRST_SEED);
  draft.teams = [
    ...draft.teams.filter(t => !ids.has(t.id) && t.seed < NEXT_STAGE_FIRST_SEED),
    ...carried.seeds.map(t => { const lib = library.find(l => l.id === t.id); return { id: t.id, name: lib?.name || t.name, logo: lib?.logo || t.logo, seed: t.seed }; }),
  ].sort((a, b) => a.seed - b.seed);
  const added = carried.seeds.map(t => t.id).filter(id => !major().teams.includes(id));
  if (added.length) { major().teams.push(...added); saveIndex(); renderMajor(); }
  changed({ seeds: true });
  if (clashes.length) toast(`${clashes.map(t => t.name).join(', ')} moved from seed ${clashes.map(t => t.seed).join(', ')} to 9–16`);
}
function autoCarry() {
  if (carried?.seeds && carrySlots().length === 0) {
    applyCarry();
    toast(`Seeds 9–16 filled from Stage ${carried.stage} results — save to keep them`);
  }
}
function renderCarry() {
  const el = $('#carry');
  el.hidden = !carried;
  if (!carried) return;
  const n = carried.stage;
  if (!carried.seeds) {
    el.className = 'carry';
    el.innerHTML = `Seeds 9–16 fill in from Stage ${n} once its last match is decided (#1 of 3-0, #2 of 3-0, #1 of 3-1 … #3 of 3-2).`;
  } else if (carryMatches()) {
    el.className = 'carry ok';
    el.innerHTML = `Seeds 9–16 are Stage ${n}'s advancing teams, in standing order.`;
  } else {
    el.className = 'carry warn';
    el.innerHTML = `Seeds 9–16 don't match Stage ${n}'s final standings.<button class="ghost" id="carry-apply">Use Stage ${n} standings</button>`;
  }
  const ids = new Set((carried.seeds || []).map(t => `${t.id}@${t.seed}`));
  document.querySelectorAll('#seeds .seed-row').forEach(r => {
    const t = draft.teams.find(x => x.seed === Number(r.dataset.seed));
    r.classList.toggle('carried', !!t && ids.has(`${t.id}@${t.seed}`));
  });
}
$('#carry').addEventListener('click', e => { if (e.target.closest('#carry-apply')) applyCarry(); });

async function switchTo(m, n) {
  if (isDirty() && !confirm('You have unsaved changes on this stage. Discard them?')) return;
  majorId = m; stageN = n;
  await openStage();
}

async function saveIndex() {
  try { await store.saveDoc('majors', index); }
  catch (err) { toast(`Could not save: ${err.message}`); }
}

/* ------------------------------------------------------------------ tabs */
function renderTabs() {
  $('#major-tabs').innerHTML = index.majors.map(m =>
    `<button class="tab ${m.id === majorId ? 'on' : ''}" data-major="${esc(m.id)}">${esc(m.name || 'Untitled major')}</button>`).join('') +
    `<button class="tab add" id="add-major" title="Add a major">+ New major</button>`;
  $('#stage-tabs').innerHTML = STAGES.map(n =>
    `<button class="tab ${n === stageN ? 'on' : ''}" data-stage="${n}">Stage ${n}${major().activeStage === n ? ' <span class="live-dot" title="Shown on the public page"></span>' : ''}</button>`).join('');
  $('#view-link').href = `singapore26.html?major=${encodeURIComponent(majorId)}&stage=${stageN}`;
}
$('#major-tabs').addEventListener('click', async e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.id === 'add-major') {
    if (isDirty() && !confirm('You have unsaved changes on this stage. Discard them?')) return;
    const m = { id: newMajorId(), name: 'New Major', teams: [], activeStage: 1 };
    index.majors.push(m); await saveIndex();
    majorId = m.id; stageN = 1; await openStage();
    $('#major-name').select();
    return;
  }
  if (b.dataset.major && b.dataset.major !== majorId) switchTo(b.dataset.major, major().activeStage || 1);
});
$('#stage-tabs').addEventListener('click', e => {
  const b = e.target.closest('button[data-stage]');
  if (b && Number(b.dataset.stage) !== stageN) switchTo(majorId, Number(b.dataset.stage));
});

/* ------------------------------------------------------------------ major settings */
function renderMajor() {
  const m = major();
  if (document.activeElement !== $('#major-name')) $('#major-name').value = m.name || '';
  $('#major-active').innerHTML = STAGES.map(n => `<option value="${n}" ${m.activeStage === n ? 'selected' : ''}>Stage ${n}</option>`).join('');
  const n = (m.teams || []).length;
  $('#major-count').textContent = `${n} / ${TEAMS_PER_MAJOR}`;
  $('#major-count').classList.toggle('over', n > TEAMS_PER_MAJOR);
  renderHeader();
}
let nameTimer;
$('#major-name').addEventListener('input', e => {
  major().name = e.target.value;
  renderTabs(); renderHeader();
  clearTimeout(nameTimer); nameTimer = setTimeout(saveIndex, 500);
});
$('#major-active').addEventListener('change', async e => {
  major().activeStage = Number(e.target.value);
  await saveIndex(); renderTabs(); toast(`The public page now shows Stage ${e.target.value}`);
});

/* ------------------------------------------------------------------ state helpers */
const isDirty = () => draft && JSON.stringify(saved) !== JSON.stringify(draft);
function changed({ seeds = false, matches = true } = {}) {
  if (seeds) { renderSeeds(); renderLibrary(); renderCarry(); }
  if (matches) renderRounds();
  $('#savebar').hidden = !isDirty();
}
function renderStage() { renderSeeds(); renderRounds(); renderHeader(); renderLibrary(); renderCarry(); $('#savebar').hidden = !isDirty(); }

function assignSeed(seed, teamId) {
  const teams = draft.teams.filter(t => t.seed !== seed);
  const occupant = draft.teams.find(t => t.seed === seed);
  if (teamId) {
    const lib = library.find(t => t.id === teamId);
    const existing = teams.find(t => t.id === teamId);
    if (existing) {
      if (occupant) teams.push({ ...occupant, seed: existing.seed });   // swap
      existing.seed = seed;
    } else if (lib) teams.push({ id: lib.id, name: lib.name, logo: lib.logo, seed });
  }
  draft.teams = teams.sort((a, b) => a.seed - b.seed);
  // Seeding a team adds it to this major
  if (teamId && !major().teams.includes(teamId)) { major().teams.push(teamId); saveIndex(); renderMajor(); }
}
const matchesSearch = (t, q) => !q || t.name.toLowerCase().includes(q.toLowerCase());

/* ------------------------------------------------------------------ teams library */
const drop = $('#drop');
['dragenter', 'dragover'].forEach(t => drop.addEventListener(t, e => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); drop.classList.add('over'); } }));
['dragleave', 'drop'].forEach(t => drop.addEventListener(t, () => drop.classList.remove('over')));
drop.addEventListener('drop', e => { e.preventDefault(); uploadFiles([...e.dataTransfer.files]); });
$('#file-input').addEventListener('change', e => { uploadFiles([...e.target.files]); e.target.value = ''; });

async function uploadFiles(files) {
  files = files.filter(f => f.type.startsWith('image/') || /\.(png|webp|jpe?g|svg|avif|gif)$/i.test(f.name));
  if (!files.length) return;
  toast(`Uploading ${files.length} logo${files.length > 1 ? 's' : ''}…`);
  let seeded = 0;
  for (const file of files) {
    const name = nameFromFile(file.name);
    try {
      let team = library.find(t => t.name.toLowerCase() === name.toLowerCase());
      team = team ? await store.updateTeam(team.id, { file }) : await store.addTeam(file, name);
      library = [...library.filter(t => t.id !== team.id), team];
      syncTeam(team);
      if (!major().teams.includes(team.id)) major().teams.push(team.id);   // new uploads join the current major
      const seed = seedFromFile(file.name);
      if (seed) { assignSeed(seed, team.id); seeded++; }
    } catch (err) { toast(`${file.name}: ${err.message}`); }
  }
  library.sort(byName);
  await saveIndex();
  renderMajor(); changed({ seeds: true });
  toast(`Added ${files.length} team${files.length > 1 ? 's' : ''}${seeded ? `, seeded ${seeded}` : ''}`);
}
function syncTeam(team) { for (const t of draft.teams) if (t.id === team.id) { t.name = team.name; t.logo = team.logo; } }

function renderLibrary() {
  if (!draft) return;
  const inMajor = new Set(major().teams || []);
  const seedOf = id => draft.teams.find(t => t.id === id)?.seed;
  const list = library.filter(t => (showFilter === 'all' || inMajor.has(t.id)) && matchesSearch(t, search));
  $('#library').innerHTML = list.length ? list.map(t => `
    <div class="team-card ${inMajor.has(t.id) ? 'in' : ''}" draggable="true" data-id="${esc(t.id)}">
      <label class="logo-btn" title="Replace logo"><img src="${esc(t.logo)}" alt=""><input type="file" accept="image/*" hidden data-replace="${esc(t.id)}"></label>
      <input value="${esc(t.name)}" data-rename="${esc(t.id)}" aria-label="Team name">
      <label class="pick" title="In this major"><input type="checkbox" data-member="${esc(t.id)}" ${inMajor.has(t.id) ? 'checked' : ''}><span></span></label>
      <span class="seed-tag">${seedOf(t.id) ? `Stage ${stageN} · seed ${seedOf(t.id)}` : ''}</span>
      <button class="x" data-delete="${esc(t.id)}" title="Delete from the library (every major)">×</button>
    </div>`).join('')
    : `<p class="empty-note">${search ? 'No teams match.' : showFilter === 'major' ? 'No teams in this major yet. Switch to “All teams” to pick them, or drop logos above.' : 'No teams yet.'}</p>`;
}
$('#team-search').addEventListener('input', e => { search = e.target.value.trim(); renderLibrary(); });
document.querySelectorAll('[data-show]').forEach(b => b.addEventListener('click', () => {
  showFilter = b.dataset.show;
  document.querySelectorAll('[data-show]').forEach(x => x.classList.toggle('on', x === b));
  renderLibrary();
}));
$('#library').addEventListener('change', async e => {
  const el = e.target;
  if (el.dataset.member) {
    const id = el.dataset.member, m = major();
    if (el.checked) { if (!m.teams.includes(id)) m.teams.push(id); }
    else m.teams = m.teams.filter(x => x !== id);
    if (m.teams.length > TEAMS_PER_MAJOR) toast(`That's ${m.teams.length} teams — a major has ${TEAMS_PER_MAJOR}`);
    await saveIndex(); renderMajor(); renderLibrary();
    return;
  }
  const id = el.dataset.rename || el.dataset.replace;
  if (!id) return;
  try {
    const patch = el.dataset.rename ? { name: el.value.trim() } : { file: el.files[0] };
    if ('name' in patch && !patch.name) return renderLibrary();
    const team = await store.updateTeam(id, patch);
    library = library.map(t => t.id === id ? team : t);
    syncTeam(team);
    changed({ seeds: true });
  } catch (err) { toast(err.message); }
});
$('#library').addEventListener('click', async e => {
  const id = e.target.dataset.delete;
  if (!id) return;
  if (!confirm('Delete this team from the shared library? It stays in any stage it is already seeded in.')) return;
  await store.deleteTeam(id);
  library = library.filter(t => t.id !== id);
  for (const m of index.majors) m.teams = (m.teams || []).filter(x => x !== id);
  await saveIndex(); renderMajor(); renderLibrary(); renderSeeds();
});
$('#library').addEventListener('dragstart', e => {
  const card = e.target.closest('.team-card');
  if (card) e.dataTransfer.setData('text/team', card.dataset.id);
});

/* ------------------------------------------------------------------ seeding (searchable picker) */
function renderSeeds() {
  const rows = [];
  for (let s = 1; s <= 16; s++) {
    const t = draft.teams.find(x => x.seed === s);
    rows.push(`<div class="seed-row" data-seed="${s}">
      <span class="num">${s}</span>
      <button class="seed-pick" data-pick="${s}">
        ${t ? `<img class="logo" src="${esc(t.logo)}" alt=""><span>${esc(t.name)}</span>` : '<span class="muted">Choose a team…</span>'}
      </button>
    </div>`);
  }
  $('#seeds').innerHTML = rows.join('');
}
const picker = $('#picker'), pickerSearch = $('#picker-search'), pickerList = $('#picker-list');
let pickSeed = null;
function openPicker(btn) {
  pickSeed = Number(btn.dataset.pick);
  const r = btn.getBoundingClientRect();
  picker.hidden = false;
  picker.style.left = `${Math.min(r.left, innerWidth - picker.offsetWidth - 12)}px`;
  picker.style.top = `${r.bottom + 6 + scrollY}px`;
  pickerSearch.value = '';
  renderPicker();
  pickerSearch.focus();
}
function renderPicker() {
  const q = pickerSearch.value.trim();
  const inMajor = new Set(major().teams || []);
  const pool = inMajor.size ? library.filter(t => inMajor.has(t.id)) : library;
  const seedOf = id => draft.teams.find(t => t.id === id)?.seed;
  const list = pool.filter(t => matchesSearch(t, q));
  pickerList.innerHTML = `<button class="pick-item" data-choose="">— empty —</button>` + list.map(t =>
    `<button class="pick-item" data-choose="${esc(t.id)}"><img src="${esc(t.logo)}" alt=""><span>${esc(t.name)}</span>${seedOf(t.id) ? `<em>seed ${seedOf(t.id)}</em>` : ''}</button>`).join('') +
    (!list.length ? `<p class="empty-note">No match${inMajor.size ? ' in this major' : ''}.</p>` : '');
}
pickerSearch.addEventListener('input', renderPicker);
pickerSearch.addEventListener('keydown', e => {
  if (e.key === 'Enter') { pickerList.querySelector('.pick-item:not([data-choose=""])')?.click(); }
  if (e.key === 'Escape') picker.hidden = true;
});
pickerList.addEventListener('click', e => {
  const b = e.target.closest('[data-choose]'); if (!b) return;
  assignSeed(pickSeed, b.dataset.choose);
  picker.hidden = true;
  changed({ seeds: true });
});
$('#seeds').addEventListener('click', e => { const b = e.target.closest('[data-pick]'); if (b) openPicker(b); });
document.addEventListener('pointerdown', e => { if (!picker.hidden && !picker.contains(e.target) && !e.target.closest('[data-pick]')) picker.hidden = true; });
$('#seeds').addEventListener('dragover', e => {
  const row = e.target.closest('.seed-row');
  if (row && e.dataTransfer.types.includes('text/team')) { e.preventDefault(); document.querySelectorAll('.seed-row.over').forEach(r => r.classList.remove('over')); row.classList.add('over'); }
});
$('#seeds').addEventListener('dragleave', e => e.target.closest('.seed-row')?.classList.remove('over'));
$('#seeds').addEventListener('drop', e => {
  const row = e.target.closest('.seed-row');
  const id = e.dataTransfer.getData('text/team');
  if (!row || !id) return;
  e.preventDefault();
  assignSeed(Number(row.dataset.seed), id);
  changed({ seeds: true });
});

/* ------------------------------------------------------------------ matches */
function renderRounds() {
  const focus = document.activeElement?.dataset?.fid;
  const c = compute(draft);
  const teamById = Object.fromEntries(draft.teams.map(t => [t.id, t]));
  const html = [];
  for (let round = 1; round <= 5; round++) {
    const info = c.rounds[round - 1];
    const status = !info ? `<span class="status">Waiting for round ${round - 1}</span>`
      : info.complete ? '<span class="status done">Complete</span>' : '<span class="status">In progress</span>';
    const frames = MATCH_FRAMES.filter(f => f.round === round).map(f => frameCard(f, c.frames[f.id], teamById, !!info));
    html.push(`<div class="round" id="round-${round}"><h3>Round ${round} ${status}</h3><div class="frames">${frames.join('')}</div></div>`);
  }
  if (draft.teams.length < 16) html.unshift(`<p class="pending">Seed all 16 teams to start round 1 (${draft.teams.length}/16 seeded).</p>`);
  $('#rounds').innerHTML = html.join('');
  // Top-bar jump: the round being played (the last one once the stage is finished)
  const live = c.rounds.find(r => !r.complete) || c.rounds[c.rounds.length - 1];
  const jump = $('#jump-round');
  jump.hidden = !live;
  if (live) { jump.dataset.round = live.round; jump.textContent = `${live.complete ? 'Final' : 'Current'} round · ${live.round} ↓`; }
  if (focus) document.querySelector(`[data-fid="${CSS.escape(focus)}"]`)?.focus();
}

function frameCard(f, data, teamById, live) {
  const fs = draft.frames[f.id];
  const head = `<div class="fhead">
    <span class="label">${label(f.id)}</span>
    <span class="seg" role="group" aria-label="Format">
      <button data-bo="${f.id}" data-v="1" class="${fs.bestOf === 1 ? 'on' : ''}">Bo1</button>
      <button data-bo="${f.id}" data-v="3" class="${fs.bestOf === 3 ? 'on' : ''}">Bo3</button>
    </span>
    <input type="date" value="${esc(fs.date)}" data-date="${f.id}" aria-label="Date for ${label(f.id)}">
  </div>`;
  if (!live || !data.matches.length || !data.matches[0].key)
    return `<div class="fcard">${head}<p class="pending">Matchups appear when the previous round is finished.</p></div>`;

  const groupTeams = data.matches.flatMap(m => [m.a, m.b]);
  const ov = draft.overrides?.[f.id] || {};
  const body = data.matches.map(m => {
    const A = teamById[m.a], B = teamById[m.b];
    const res = draft.results[m.key]?.maps || [], names = draft.results[m.key]?.names || [];
    const cls = side => m.side === null ? '' : (m.side === side ? 'win' : 'lose');
    const maps = [];
    for (let i = 0; i < m.bestOf; i++) {
      const mp = res[i] || [];
      const r = readResult({ maps: [mp] }, 1);
      const mc = side => r.side === null ? '' : (r.side === side ? 'win' : 'lose');
      maps.push(`<div class="map">
        <span class="mlabel">${m.bestOf > 1 ? `Map ${i + 1}` : 'Score'}</span>
        <input class="mname" maxlength="4" value="${esc(names[i] ?? '')}" placeholder="Map" data-fid="${esc(m.key)}#${i}#n" data-kn="${esc(m.key)}" data-map="${i}" aria-label="Map ${i + 1} name (4 letters)" autocapitalize="none" spellcheck="false">
        <input inputmode="numeric" type="number" min="0" max="99" value="${mp[0] ?? ''}" class="${mc(0)}" data-fid="${esc(m.key)}#${i}#0" data-k="${esc(m.key)}" data-map="${i}" data-side="0" aria-label="${esc(A?.name)} map ${i + 1}">
        <span class="sep">:</span>
        <input inputmode="numeric" type="number" min="0" max="99" value="${mp[1] ?? ''}" class="${mc(1)}" data-fid="${esc(m.key)}#${i}#1" data-k="${esc(m.key)}" data-map="${i}" data-side="1" aria-label="${esc(B?.name)} map ${i + 1}">
        <span></span>
      </div>`);
    }
    const series = m.started ? `${m.display[0]}${m.bestOf === 1 ? ':' : '-'}${m.display[1]}` : 'vs';
    const opts = sel => groupTeams.map(id => `<option value="${esc(id)}" ${id === sel ? 'selected' : ''}>${esc(teamById[id]?.name)}</option>`).join('');
    return `<div class="match">
      <div class="teams">
        <div class="side ${cls(0)}"><img class="logo" src="${esc(A?.logo)}" alt=""><span class="name">${esc(A?.name)}</span></div>
        <span class="series">${series}</span>
        <div class="side right ${cls(1)}"><img class="logo" src="${esc(B?.logo)}" alt=""><span class="name">${esc(B?.name)}</span></div>
      </div>
      <div class="maps">${maps.join('')}</div>
      <button class="override-toggle" data-ovt="${f.id}#${m.index}">${ov[m.index] ? 'Teams set manually · edit' : 'Change teams'}</button>
      <div class="override" hidden data-ov="${f.id}#${m.index}">
        <select data-ovs="${f.id}#${m.index}#0">${opts(m.a)}</select>
        <select data-ovs="${f.id}#${m.index}#1">${opts(m.b)}</select>
        <button class="ghost" data-ovclear="${f.id}">Auto</button>
      </div>
    </div>`;
  }).join('');
  return `<div class="fcard">${head}${body}</div>`;
}

// Drop trailing maps with neither a score nor a name; drop the result if nothing is left
function tidyResult(k) {
  const r = draft.results[k];
  if (!r) return;
  r.maps ||= []; r.names ||= [];
  const empty = i => (!r.maps[i] || r.maps[i].every(x => x === null)) && !r.names[i];
  let n = Math.max(r.maps.length, r.names.length);
  while (n > 0 && empty(n - 1)) n--;
  r.maps = r.maps.slice(0, n).map(m => m || [null, null]);
  r.names = r.names.slice(0, n).map(x => x || '');
  if (!r.names.some(Boolean)) delete r.names;
  if (!n) delete draft.results[k];
}
$('#rounds').addEventListener('change', e => {
  const el = e.target;
  if (el.dataset.k) {
    const { k, map, side } = el.dataset;
    const r = draft.results[k] ||= { maps: [] };
    while (r.maps.length <= map) r.maps.push([null, null]);
    const v = el.value === '' ? null : Math.max(0, Math.round(Number(el.value)));
    r.maps[map][side] = Number.isFinite(v) ? v : null;
    // tidy: drop trailing empty maps / empty results
    tidyResult(k);
    return changed();
  }
  if (el.dataset.kn) {
    const k = el.dataset.kn, i = +el.dataset.map;
    const r = draft.results[k] ||= { maps: [] };
    r.names ||= [];
    while (r.names.length <= i) r.names.push('');
    r.names[i] = el.value.trim().slice(0, 4).toLowerCase();
    el.value = r.names[i];
    tidyResult(k);
    return changed();
  }
  if (el.dataset.date) { draft.frames[el.dataset.date].date = el.value; return changed({ matches: false }); }
  if (el.dataset.ovs) {
    const [fid, idx, side] = el.dataset.ovs.split('#');
    const c = compute(draft);
    const pairs = c.frames[fid].matches.map(m => [m.a, m.b]);
    const i = +idx, s = +side, X = el.value, old = pairs[i][s];
    // Swap X out of whichever match currently has it
    pairs.forEach((p, j) => { if (j !== i) p.forEach((t, q) => { if (t === X) p[q] = old; }); });
    pairs[i][s] = X;
    if (pairs[i][0] === pairs[i][1]) pairs[i][1 - s] = old;
    draft.overrides ||= {};
    draft.overrides[fid] = Object.fromEntries(pairs.map((p, j) => [j, p]));
    return changed();
  }
});
$('#rounds').addEventListener('input', e => {
  if (e.target.dataset.kn) e.target.value = e.target.value.replace(/[^a-z0-9]/gi, '').slice(0, 4).toLowerCase();
});
$('#rounds').addEventListener('click', e => {
  const el = e.target;
  if (el.dataset.bo) {
    draft.frames[el.dataset.bo].bestOf = Number(el.dataset.v);
    return changed();
  }
  if (el.dataset.ovt) {
    const box = document.querySelector(`[data-ov="${el.dataset.ovt}"]`);
    box.hidden = !box.hidden;
  }
  if (el.dataset.ovclear) { delete draft.overrides[el.dataset.ovclear]; changed(); }
});

/* ------------------------------------------------------------------ header text */
function renderHeader() {
  if (!draft) return;
  const auto = autoHeader(major(), stageN);
  document.querySelectorAll('[data-header]').forEach(i => {
    i.placeholder = auto[i.dataset.header] || '';
    if (document.activeElement !== i) i.value = draft.header[i.dataset.header] || '';
  });
}
document.querySelectorAll('[data-header]').forEach(i => i.addEventListener('input', () => {
  draft.header[i.dataset.header] = i.value; changed({ matches: false });
}));

/* ------------------------------------------------------------------ save */
$('#discard').addEventListener('click', () => { draft = clone(saved); renderStage(); });
$('#save').addEventListener('click', async () => {
  const d = diffForSave(saved, draft);
  if (d.cleared.length || d.changedFrames.length) {
    const names = Object.fromEntries(draft.teams.map(t => [t.id, t.name]));
    const describe = k => {
      const [fid, a, b] = k.split('|');
      const bo = draft.frames[fid]?.bestOf || 1;
      const r = readResult(draft.results[k], bo);
      return `<li>${label(fid)}: ${esc(names[a] || a)} vs ${esc(names[b] || b)}${r.started ? ` (${r.display.join(bo === 1 ? ':' : '-')})` : ''}</li>`;
    };
    $('#confirm-body').innerHTML = `
      ${d.changedFrames.length ? `<p>New matchups will be drawn in: <strong>${d.changedFrames.map(label).join(', ')}</strong>.</p>` : ''}
      ${d.cleared.length ? `<p>These scores no longer match a fixture and will be cleared:</p><ul>${d.cleared.map(describe).join('')}</ul>` : ''}`;
    const dlg = $('#confirm');
    dlg.showModal();
    const ok = await new Promise(r => dlg.addEventListener('close', () => r(dlg.returnValue === 'ok'), { once: true }));
    if (!ok) return;
  }
  const btn = $('#save'); btn.disabled = true;
  try {
    draft = pruneOrphans(draft);
    await store.saveDoc(docId(), draft);
    saved = clone(draft);
    renderStage();
    toast(`Saved ${major().name} · Stage ${stageN}`);
  } catch (err) { toast(`Save failed: ${err.message}`); }
  finally { btn.disabled = false; }
});

/* ------------------------------------------------------------------ data tools */
$('#export').addEventListener('click', () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(draft, null, 2)], { type: 'application/json' }));
  a.download = `${majorId}-stage-${stageN}.json`; a.click();
});
$('#import').addEventListener('change', async e => {
  try {
    draft = normalizeStage(JSON.parse(await e.target.files[0].text()));
    renderStage(); toast('Imported — review and save');
  } catch { toast('That file is not a valid bracket export'); }
  e.target.value = '';
});
$('#reset-results').addEventListener('click', () => {
  if (!confirm(`Clear every score and manual matchup in Stage ${stageN}? Teams and seeds stay.`)) return;
  draft.results = {}; draft.overrides = {}; changed();
});
$('#reset-demo').addEventListener('click', () => {
  if (!confirm('Reset the demo to its sample data?')) return;
  store.resetDemo(); location.href = 'admin.html';
});
$('#signout').addEventListener('click', async () => { await store.auth.signOut(); location.reload(); });
addEventListener('beforeunload', e => { if (isDirty()) e.preventDefault(); });

let toastTimer;
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
}

/* ------------------------------------------------------------------ collapsible Teams card, jump to round */
const TEAMS_KEY = 'swiss-admin:teams-collapsed';
function setTeamsCollapsed(on) {
  $('#teams-card').classList.toggle('collapsed', on);
  $('#teams-toggle').setAttribute('aria-expanded', String(!on));
  try { localStorage.setItem(TEAMS_KEY, on ? '1' : '0'); } catch {}
}
try { setTeamsCollapsed(localStorage.getItem(TEAMS_KEY) === '1'); } catch {}
$('#teams-toggle').addEventListener('click', () => setTeamsCollapsed(!$('#teams-card').classList.contains('collapsed')));
$('#jump-round').addEventListener('click', e => {
  document.getElementById(`round-${e.currentTarget.dataset.round}`)?.scrollIntoView({ behavior: 'instant', block: 'start' });
});
