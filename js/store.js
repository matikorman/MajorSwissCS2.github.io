// Data layer: Supabase when configured, otherwise a localStorage demo store with the same API.
import { SUPABASE_URL, SUPABASE_ANON_KEY, STAGE_ID } from './config.js';
import { defaultState, compute, MATCH_FRAMES } from './swiss.js';

const DEMO_KEY = `swiss-bracket:v2:${STAGE_ID}`;
const LIB_KEY = 'swiss-bracket:v2:library';

export async function createStore() {
  if (SUPABASE_URL && SUPABASE_ANON_KEY) return supabaseStore();
  return demoStore();
}

const normalize = s => {
  const d = defaultState();
  return { ...d, ...(s || {}), header: { ...d.header, ...(s?.header || {}) }, frames: { ...d.frames, ...(s?.frames || {}) } };
};

/* ------------------------------------------------------------------ Supabase */
async function supabaseStore() {
  const { createClient } = await import('https://esm.sh/@supabase/supabase-js@2');
  const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

  return {
    mode: 'supabase',
    async load() {
      const { data, error } = await sb.from('stages').select('state').eq('id', STAGE_ID).maybeSingle();
      if (error) throw error;
      return normalize(data?.state);
    },
    async save(state) {
      const { error } = await sb.from('stages').upsert({ id: STAGE_ID, state, updated_at: new Date().toISOString() });
      if (error) throw error;
    },
    subscribe(cb) {
      const ch = sb.channel(`stage-${STAGE_ID}`)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'stages', filter: `id=eq.${STAGE_ID}` },
          payload => payload.new?.state && cb(normalize(payload.new.state)))
        .subscribe();
      return () => sb.removeChannel(ch);
    },
    // Team library (saved for future stages)
    async listTeams() {
      const { data, error } = await sb.from('teams').select('*').order('name');
      if (error) throw error;
      return data.map(t => ({ id: t.id, name: t.name, logo: t.logo_url }));
    },
    async addTeam(file, name) {
      const blob = await prepareLogo(file);
      const path = `${crypto.randomUUID()}.${extFor(blob)}`;
      const up = await sb.storage.from('logos').upload(path, blob, { contentType: blob.type });
      if (up.error) throw up.error;
      const logo = sb.storage.from('logos').getPublicUrl(path).data.publicUrl;
      const { data, error } = await sb.from('teams').insert({ name, logo_url: logo }).select().single();
      if (error) throw error;
      return { id: data.id, name: data.name, logo: data.logo_url };
    },
    async updateTeam(id, patch) {
      const row = {};
      if ('name' in patch) row.name = patch.name;
      if (patch.file) {
        const blob = await prepareLogo(patch.file);
        const path = `${crypto.randomUUID()}.${extFor(blob)}`;
        const up = await sb.storage.from('logos').upload(path, blob, { contentType: blob.type });
        if (up.error) throw up.error;
        row.logo_url = sb.storage.from('logos').getPublicUrl(path).data.publicUrl;
      }
      const { data, error } = await sb.from('teams').update(row).eq('id', id).select().single();
      if (error) throw error;
      return { id: data.id, name: data.name, logo: data.logo_url };
    },
    async deleteTeam(id) {
      const { error } = await sb.from('teams').delete().eq('id', id);
      if (error) throw error;
    },
    auth: {
      async user() { return (await sb.auth.getUser()).data.user; },
      async signIn(email, password) {
        const { error } = await sb.auth.signInWithPassword({ email, password });
        if (error) throw error;
      },
      async signOut() { await sb.auth.signOut(); },
    },
  };
}

/* ------------------------------------------------------------------ Demo */
function demoStore() {
  const read = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
  const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { alert('Browser storage is full — try smaller logo files.'); throw e; } };
  const chan = 'BroadcastChannel' in window ? new BroadcastChannel(DEMO_KEY) : null;

  if (!read(DEMO_KEY)) {
    const { state, library } = demoSeed();
    write(DEMO_KEY, state);
    if (!read(LIB_KEY)) write(LIB_KEY, library);
  }

  return {
    mode: 'demo',
    async load() { return normalize(read(DEMO_KEY)); },
    async save(state) { write(DEMO_KEY, state); chan?.postMessage('changed'); },
    subscribe(cb) {
      const fn = () => cb(normalize(read(DEMO_KEY)));
      const onStorage = e => e.key === DEMO_KEY && fn();
      window.addEventListener('storage', onStorage);
      chan?.addEventListener('message', fn);
      return () => { window.removeEventListener('storage', onStorage); chan?.removeEventListener('message', fn); };
    },
    async listTeams() { return (read(LIB_KEY) || []).sort((a, b) => a.name.localeCompare(b.name)); },
    async addTeam(file, name) {
      const logo = await blobToDataUrl(await prepareLogo(file));
      const t = { id: crypto.randomUUID(), name, logo };
      write(LIB_KEY, [...(read(LIB_KEY) || []), t]);
      return t;
    },
    async updateTeam(id, patch) {
      const lib = read(LIB_KEY) || [];
      const t = lib.find(x => x.id === id);
      if ('name' in patch) t.name = patch.name;
      if (patch.file) t.logo = await blobToDataUrl(await prepareLogo(patch.file));
      write(LIB_KEY, lib);
      return t;
    },
    async deleteTeam(id) { write(LIB_KEY, (read(LIB_KEY) || []).filter(t => t.id !== id)); },
    resetDemo() { localStorage.removeItem(DEMO_KEY); localStorage.removeItem(LIB_KEY); },
    auth: { async user() { return { email: 'demo mode' }; }, async signIn() {}, async signOut() {} },
  };
}

// Sample data: the four real logos supplied for the project, then 12 placeholder teams reusing them.
function demoSeed() {
  const base = new URL('../assets/logos/', import.meta.url).href;
  const real = [['Team Vitality', 'Team_Vitality.webp'], ['Team Spirit', 'Team_Spirit.webp'], ['MIBR', 'MIBR.png'], ['FaZe', 'FaZe.png']];
  const library = Array.from({ length: 16 }, (_, i) => ({
    id: `sample-${i + 1}`,
    name: i < 4 ? real[i][0] : `Sample Team ${i + 1}`,
    logo: base + real[i % 4][1],
  }));
  let state = defaultState();
  state.teams = library.map((t, i) => ({ ...t, seed: i + 1 }));
  for (const f of MATCH_FRAMES) state.frames[f.id].date = ['', '2026-11-20', '2026-11-21', '2026-11-22', '2026-11-23', '2026-11-24'][f.round];
  const scores = [[13, 10], [9, 13], [13, 7], [16, 14], [13, 11], [8, 13], [13, 4], [11, 13]];
  for (let round = 1; round <= 2; round++) {
    const c = compute(state);
    let k = 0;
    for (const f of MATCH_FRAMES.filter(f => f.round === round))
      for (const m of c.frames[f.id].matches) state.results[m.key] = { maps: [scores[k++ % scores.length]] };
  }
  return { state, library };
}

/* ------------------------------------------------------------------ images */
// Logos are kept at their original quality (PNG, WebP, SVG, AVIF…) so the page can downsample them
// crisply at any zoom. Only very large files are reduced, to 1024px lossless WebP/PNG.
const MAX_LOGO_PX = 1024, MAX_LOGO_BYTES = 1.5 * 1024 * 1024;
export async function prepareLogo(file) {
  if (file.type === 'image/svg+xml') return file;
  const dims = await imageSize(file);
  if (dims.w <= MAX_LOGO_PX && dims.h <= MAX_LOGO_PX && file.size <= MAX_LOGO_BYTES) return file;
  return resizeImage(file, MAX_LOGO_PX);
}
const extFor = b => ({ 'image/webp': 'webp', 'image/png': 'png', 'image/jpeg': 'jpg', 'image/svg+xml': 'svg', 'image/avif': 'avif', 'image/gif': 'gif' }[b.type] || 'png');
function imageSize(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve({ w: img.naturalWidth, h: img.naturalHeight }); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error(`Could not read ${file.name}`)); };
    img.src = url;
  });
}
export function resizeImage(file, max) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const s = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const w = Math.max(1, Math.round(img.naturalWidth * s)), h = Math.max(1, Math.round(img.naturalHeight * s));
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(img, 0, 0, w, h);
      URL.revokeObjectURL(url);
      // Lossless WebP where supported, PNG otherwise
      c.toBlob(b => b && b.type === 'image/webp' ? resolve(b)
        : c.toBlob(p => p ? resolve(p) : reject(new Error('Could not read image')), 'image/png'), 'image/webp', 1);
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error(`Could not read ${file.name}`)); };
    img.src = url;
  });
}
const blobToDataUrl = b => new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(b); });
