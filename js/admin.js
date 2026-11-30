// Admin portal: teams library, seeding, scores, frame settings. Writes go to the same store the bracket reads.
import { createStore } from './store.js';
import { compute, diffForSave, pruneOrphans, MATCH_FRAMES, FRAME_BY_ID, nameFromFile, seedFromFile, defaultState, readResult } from './swiss.js';
import { STAGE_ID } from './config.js';

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clone = o => JSON.parse(JSON.stringify(o));
const label = id => id.replace('-', ':');

let store, saved, draft, library = [];

/* ------------------------------------------------------------------ boot */
store = await createStore();
const modeEl = $('#mode');
modeEl.textContent = store.mode === 'demo' ? 'Demo mode — saved in this browser' : `Live · ${STAGE_ID}`;
modeEl.className = `badge ${store.mode === 'demo' ? 'demo' : 'live'}`;
$('#view-link').href = `index.html${STAGE_ID !== 'stage-1' ? `?stage=${STAGE_ID}` : ''}`;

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
  saved = await store.load();
  draft = clone(saved);
  library = (await store.listTeams()).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  renderAll();
  store.subscribe(s => {
    if (!isDirty()) { saved = s; draft = clone(s); renderAll(); toast('Updated from another session'); }
    else { saved = s; toast('Someone else saved changes — saving now will overwrite them'); }
  });
}

/* ------------------------------------------------------------------ state helpers */
const isDirty = () => JSON.stringify(saved) !== JSON.stringify(draft);
function changed({ teams = false, seeds = false, matches = true } = {}) {
  if (teams) renderLibrary();
  if (seeds) renderSeeds();
  if (matches) renderRounds();
  $('#savebar').hidden = !isDirty();
}
function renderAll() { renderLibrary(); renderSeeds(); renderRounds(); renderHeader(); $('#savebar').hidden = !isDirty(); }

function assignSeed(seed, teamId) {
  const teams = draft.teams.filter(t => t.seed !== seed);
  const occupant = draft.teams.find(t => t.seed === seed);
  if (teamId) {
    const lib = library.find(t => t.id === teamId);
    const existing = teams.find(t => t.id === teamId);
    if (existing) {
      // Swap: the previous occupant of `seed` takes this team's old seed.
      if (occupant) teams.push({ ...occupant, seed: existing.seed });
      existing.seed = seed;
    } else if (lib) teams.push({ id: lib.id, name: lib.name, logo: lib.logo, seed });
  }
  draft.teams = teams.sort((a, b) => a.seed - b.seed);
}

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
      const seed = seedFromFile(file.name);
      if (seed) { assignSeed(seed, team.id); seeded++; }
    } catch (err) { toast(`${file.name}: ${err.message}`); }
  }
  library.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  changed({ teams: true, seeds: true });
  toast(`Added ${files.length} team${files.length > 1 ? 's' : ''}${seeded ? `, seeded ${seeded}` : ''}`);
}

// Keep the stage's copy of a team's name/logo in step with the library.
function syncTeam(team) {
  for (const t of draft.teams) if (t.id === team.id) { t.name = team.name; t.logo = team.logo; }
}

function renderLibrary() {
  const seedOf = id => draft.teams.find(t => t.id === id)?.seed;
  $('#library').innerHTML = library.length ? library.map(t => `
    <div class="team-card" draggable="true" data-id="${esc(t.id)}">
      <label class="logo-btn" title="Replace logo"><img src="${esc(t.logo)}" alt=""><input type="file" accept="image/*" hidden data-replace="${esc(t.id)}"></label>
      <input value="${esc(t.name)}" data-rename="${esc(t.id)}" aria-label="Team name">
      <button class="x" data-delete="${esc(t.id)}" title="Remove from library">×</button>
      ${seedOf(t.id) ? `<span class="seed-tag">Seed ${seedOf(t.id)}</span>` : ''}
    </div>`).join('') : `<p class="empty-note">No teams yet.</p>`;
}

$('#library').addEventListener('change', async e => {
  const id = e.target.dataset.rename || e.target.dataset.replace;
  if (!id) return;
  try {
    const patch = e.target.dataset.rename ? { name: e.target.value.trim() } : { file: e.target.files[0] };
    if ('name' in patch && !patch.name) return renderLibrary();
    const team = await store.updateTeam(id, patch);
    library = library.map(t => t.id === id ? team : t);
    syncTeam(team);
    changed({ teams: !!patch.file, seeds: true });
  } catch (err) { toast(err.message); }
});
$('#library').addEventListener('click', async e => {
  const id = e.target.dataset.delete;
  if (!id) return;
  if (!confirm('Remove this team from the library? It stays in any stage it is already seeded in.')) return;
  await store.deleteTeam(id);
  library = library.filter(t => t.id !== id);
  renderLibrary(); renderSeeds();
});
$('#library').addEventListener('dragstart', e => {
  const card = e.target.closest('.team-card');
  if (card) e.dataTransfer.setData('text/team', card.dataset.id);
});

/* ------------------------------------------------------------------ seeding */
function renderSeeds() {
  const options = id => `<option value="">— empty —</option>` + library.map(t =>
    `<option value="${esc(t.id)}" ${t.id === id ? 'selected' : ''}>${esc(t.name)}</option>`).join('');
  const rows = [];
  for (let s = 1; s <= 16; s++) {
    const t = draft.teams.find(x => x.seed === s);
    // A seeded team that was deleted from the library still needs to show.
    const extra = t && !library.some(l => l.id === t.id) ? `<option value="${esc(t.id)}" selected>${esc(t.name)}</option>` : '';
    rows.push(`<div class="seed-row" data-seed="${s}">
      <span class="num">${s}</span>
      ${t ? `<img class="logo" src="${esc(t.logo)}" alt="">` : '<span></span>'}
      <select data-seed-select="${s}" aria-label="Seed ${s}">${options(t?.id)}${extra}</select>
    </div>`);
  }
  $('#seeds').innerHTML = rows.join('');
}
$('#seeds').addEventListener('change', e => {
  const s = Number(e.target.dataset.seedSelect);
  if (!s) return;
  assignSeed(s, e.target.value);
  changed({ teams: true, seeds: true });
});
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
  changed({ teams: true, seeds: true });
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
    html.push(`<div class="round"><h3>Round ${round} ${status}</h3><div class="frames">${frames.join('')}</div></div>`);
  }
  if (draft.teams.length < 16) html.unshift(`<p class="pending">Seed all 16 teams to start round 1 (${draft.teams.length}/16 seeded).</p>`);
  $('#rounds').innerHTML = html.join('');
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
    const res = draft.results[m.key]?.maps || [];
    const cls = side => m.side === null ? '' : (m.side === side ? 'win' : 'lose');
    const maps = [];
    for (let i = 0; i < m.bestOf; i++) {
      const mp = res[i] || [];
      const r = readResult({ maps: [mp] }, 1);
      const mc = side => r.side === null ? '' : (r.side === side ? 'win' : 'lose');
      maps.push(`<div class="map">
        <span class="mlabel">${m.bestOf > 1 ? `Map ${i + 1}` : 'Score'}</span>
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

$('#rounds').addEventListener('change', e => {
  const el = e.target;
  if (el.dataset.k) {
    const { k, map, side } = el.dataset;
    const r = draft.results[k] ||= { maps: [] };
    while (r.maps.length <= map) r.maps.push([null, null]);
    const v = el.value === '' ? null : Math.max(0, Math.round(Number(el.value)));
    r.maps[map][side] = Number.isFinite(v) ? v : null;
    // tidy: drop trailing empty maps / empty results
    while (r.maps.length && r.maps.at(-1).every(x => x === null)) r.maps.pop();
    if (!r.maps.length) delete draft.results[k];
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
  document.querySelectorAll('[data-header]').forEach(i => { i.value = draft.header[i.dataset.header] || ''; });
}
document.querySelectorAll('[data-header]').forEach(i => i.addEventListener('input', () => {
  draft.header[i.dataset.header] = i.value; changed({ matches: false });
}));

/* ------------------------------------------------------------------ save */
$('#discard').addEventListener('click', () => { draft = clone(saved); renderAll(); });
$('#save').addEventListener('click', async () => {
  const d = diffForSave(saved, draft);
  if (d.cleared.length || d.changedFrames.length) {
    const names = Object.fromEntries(draft.teams.map(t => [t.id, t.name]));
    const describe = k => {
      const [fid, a, b] = k.split('|');
      const r = readResult(draft.results[k], draft.frames[fid]?.bestOf || 1);
      return `<li>${label(fid)}: ${esc(names[a] || a)} vs ${esc(names[b] || b)}${r.started ? ` (${r.display.join(r.maps.length > 1 || draft.frames[fid]?.bestOf === 3 ? '-' : ':')})` : ''}</li>`;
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
    await store.save(draft);
    saved = clone(draft);
    renderAll();
    toast('Saved — the bracket is updated');
  } catch (err) { toast(`Save failed: ${err.message}`); }
  finally { btn.disabled = false; }
});

/* ------------------------------------------------------------------ data tools */
$('#export').addEventListener('click', () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(draft, null, 2)], { type: 'application/json' }));
  a.download = `${STAGE_ID}.json`; a.click();
});
$('#import').addEventListener('change', async e => {
  try {
    const s = JSON.parse(await e.target.files[0].text());
    const d = defaultState();
    draft = { ...d, ...s, header: { ...d.header, ...s.header }, frames: { ...d.frames, ...s.frames } };
    renderAll(); toast('Imported — review and save');
  } catch { toast('That file is not a valid bracket export'); }
  e.target.value = '';
});
$('#reset-results').addEventListener('click', () => {
  if (!confirm('Clear every score and manual matchup? Teams and seeds stay.')) return;
  draft.results = {}; draft.overrides = {}; changed();
});
$('#reset-demo').addEventListener('click', () => {
  if (!confirm('Reset the demo to its sample data?')) return;
  store.resetDemo(); location.reload();
});
$('#signout').addEventListener('click', async () => { await store.auth.signOut(); location.reload(); });
addEventListener('beforeunload', e => { if (draft && isDirty()) e.preventDefault(); });

let toastTimer;
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
}
