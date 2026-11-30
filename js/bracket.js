// Public bracket page: renders the Swiss stage, drives hover/tap motion and the glass shader.
import { FRAMES, compute, mapSide } from './swiss.js';
import { createStore, normalizeStage } from './store.js';
import { loadIndex, stageDocId, headerFor, DEFAULT_MAJOR } from './majors.js';
import { createGlass } from './glass.js';

import { LAYOUT, MOTION, TOOLTIP, GLASS, LABELS, MOBILE } from './settings.js';

/* ---------------------------------------------------------------- constants (all tunables live in settings.js) */
const DESIGN_H = LAYOUT.designHeight;
const FRAME_W = 256;
const COLS = 6;
const { gapMin: GAP_MIN, gapMax: GAP_MAX, marginMin: MARGIN_MIN, edge: EDGE } = LAYOUT;
// Gaps close at gapRate × the rate the viewport narrows (margins absorb the rest), from W_FULL down to W_SCROLL.
const W_SCROLL = COLS * FRAME_W + (COLS - 1) * GAP_MIN + 2 * MARGIN_MIN;                 // narrower than this scrolls
const W_FULL = W_SCROLL + (COLS - 1) * (GAP_MAX - GAP_MIN) / LAYOUT.gapRate;              // full gap from here up
const SCALE_ACTIVE = MOTION.scale;
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
const DURATION = REDUCED ? 0 : MOTION.duration;
const { pushMax: PUSH_MAX, pushNear: PUSH_NEAR, pushFar: PUSH_FAR, dim: DIM_MAX } = MOTION;
const TIP_DELAY = TOOLTIP.delay;

// Exponential ease-out: with easeK 10.5, ~96% of the change lands in the first 30% of the duration, then a long tail.
const K = MOTION.easeK, KN = 1 - Math.exp(-K);
const ease = t => (t <= 0 ? 0 : t >= 1 ? 1 : (1 - Math.exp(-K * t)) / KN);

/* ---------------------------------------------------------------- DOM */
const $ = id => document.getElementById(id);
const page = $('page'), header = $('header'), tip = $('tooltip'), scroller = $('scroller'), canvas = $('glass');
const tipImg = tip.querySelector('img');
tip.style.transition = `opacity ${TOOLTIP.fade}ms linear`;
page.style.setProperty('--lift-blur', GLASS.liftBlur);
page.style.setProperty('--hl', TOOLTIP.highlight);
tip.style.setProperty('--tip-blur', TOOLTIP.blur);

// Full WebGL glass on desktops; the cheaper CSS glass on phones/tablets (or when WebGL is unavailable).
const BG_URL = new URL('../assets/bg.jpg', import.meta.url).href;
const IS_MOBILE = navigator.userAgentData?.mobile ?? (/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) ||
  (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent)));   // iPadOS reports as a Mac
const glassParam = new URLSearchParams(location.search).get('glass');
const CHEAP = glassParam ? glassParam === 'cheap' : MOBILE.mode === 'cheap' || (MOBILE.mode === 'auto' && IS_MOBILE);
let glass = null, bgSampler = null, frostSrc = null, dimEl = null;
if (!CHEAP) try { glass = createGlass(canvas, BG_URL); } catch (e) { console.warn(e); }
const CSS_GLASS = !glass;
if (CSS_GLASS) {
  const root = document.documentElement;
  root.classList.add('css-glass');
  if (MOBILE.liftBlur) root.classList.add('lift-blur');
  canvas.remove();
  page.style.setProperty('--bg-img', `url("${BG_URL}")`);
  page.style.setProperty('--tint', MOBILE.tint);
  page.style.setProperty('--stroke', MOBILE.stroke);
  page.style.setProperty('--title-color', MOBILE.titleColor);
  dimEl = document.createElement('div'); dimEl.id = 'dim'; page.appendChild(dimEl);
  const img = new Image();
  img.onload = () => { bgSampler = makeSampler(img); frostSrc = img; buildFrost(); updateGhosts(); };
  img.src = BG_URL;
} else glass.onReady = img => { bgSampler = makeSampler(img); updateGhosts(); requestRender(); };

// Cheap frost: the background, cover-fitted to the page, shrunk so one pixel ≈ half the blur radius
// (the browser's smooth upscaling does the blurring), with brightness/saturation baked in.
function buildFrost() {
  if (!frostSrc || !L.pageW) return;
  const step = Math.max(1, MOBILE.frost * L.dp / 2);
  const w = Math.max(8, Math.round(L.pageW / step)), h = Math.max(8, Math.round(L.pageH / step));
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d', { willReadFrequently: true });
  x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high';
  const s = Math.max(w / frostSrc.naturalWidth, h / frostSrc.naturalHeight);
  const dw = frostSrc.naturalWidth * s, dh = frostSrc.naturalHeight * s;
  x.drawImage(frostSrc, (w - dw) / 2, (h - dh) / 2, dw, dh);
  const d = x.getImageData(0, 0, w, h), px = d.data, br = MOBILE.brightness, sat = MOBILE.saturation;
  for (let i = 0; i < px.length; i += 4) {
    const l = 0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2];
    for (let k = 0; k < 3; k++) px[i + k] = Math.min(255, (l + (px[i + k] - l) * sat) * br);
  }
  x.putImageData(d, 0, 0);
  page.style.setProperty('--frost-img', `url(${c.toDataURL('image/png')})`);
  page.style.setProperty('--pw', `${L.pageW}px`);
  page.style.setProperty('--ph', `${L.pageH}px`);
}

/* ---------------------------------------------------------------- tweens */
class Tween {
  constructor(v) { this.from = v; this.to = v; this.t0 = 0; this.delay = 0; this.dur = 0; }
  value(now) {
    if (!this.dur) return now >= this.t0 + this.delay ? this.to : this.from;
    return this.from + (this.to - this.from) * ease((now - this.t0 - this.delay) / this.dur);
  }
  set(to, now, delay = 0, dur = DURATION) {
    if (to === this.to) return false;          // same target: never restart a running animation
    this.from = this.value(now); this.to = to; this.t0 = now; this.delay = delay; this.dur = dur;
    return true;
  }
  done(now) { return now >= this.t0 + this.delay + this.dur; }
}

const els = {}, mot = {};
for (const f of FRAMES) {
  const el = document.createElement('section');
  el.className = `frame ${f.kind}`;
  el.dataset.frame = f.id;
  el.setAttribute('aria-label', f.kind === 'match' ? `${f.id} matches` : `${f.kind} ${f.id}`);
  page.appendChild(el);
  els[f.id] = el;
  mot[f.id] = { s: new Tween(1), dx: new Tween(0), dy: new Tween(0), css: '' };
}
const dim = new Tween(0);

/* ---------------------------------------------------------------- data → DOM */
let state = null, teamById = {}, lit = new Set(), bracket = null, major = DEFAULT_MAJOR, stageN = 1;

function render() {
  bracket = compute(state);
  teamById = Object.fromEntries(state.teams.map(t => [t.id, t]));
  const head = headerFor(state, major, stageN);
  $('h-l1').textContent = head.line1;
  $('h-l2').textContent = head.line2;
  $('h-stage').textContent = head.stage;
  if (L.pageW) buildTitle();
  document.title = [head.line1, head.line2].filter(Boolean).join(' ') + (head.stage ? ` — ${head.stage}` : '');
  // "Lit" frames get the neon glow: the round being played now, plus any occupied Advanced/Eliminated frame.
  const current = bracket.rounds.find(r => !r.complete);
  lit = new Set(current ? current.frames : []);
  for (const f of FRAMES) {
    els[f.id].innerHTML = f.kind === 'match' ? matchFrameHTML(f, bracket.frames[f.id]) : slotFrameHTML(f, bracket.frames[f.id]);
    if (f.kind !== 'match' && bracket.frames[f.id].teams.length) lit.add(f.id);
    els[f.id].classList.toggle('lit', lit.has(f.id));
  }
  if (tipTarget && !document.contains(tipTarget)) hideTip();
  mapsOpen = null;
}

const logoHTML = (teamId, cls, style = '') => {
  const t = teamId && teamById[teamId];
  if (!t) return `<div class="${cls} empty" style="${style}"></div>`;
  return `<div class="${cls}" style="${style}" data-team="${esc(t.id)}"><img src="${esc(t.logo)}" alt="${esc(t.name)}" draggable="false" decoding="async"></div>`;
};

function matchFrameHTML(f, data) {
  const rows = [];
  for (let i = 0; i < f.matches; i++) {
    const m = data.matches[i] || {};
    let l = ' ', sep = 'vs', r = ' ', lc = '', rc = '';
    if (m.started) {
      [l, r] = m.display;
      sep = m.bestOf === 1 ? ':' : '-';
      if (m.side !== null) { lc = m.side === 0 ? 'win' : 'lose'; rc = m.side === 1 ? 'win' : 'lose'; }
    }
    const lineup = m.bestOf > 1 ? (m.lineup || []).map(x => [x.name, x.m]) : [];
    const maps = lineup.length ? ` has-maps" data-row="${i}" data-maps="${esc(JSON.stringify(lineup))}` : '';
    rows.push(`<div class="matchup">${logoHTML(m.a, 'seed')}
      <div class="stats${maps}">${maps ? '<i class="hitbox" aria-hidden="true"></i>' : ''}<span class="score ${lc}">${l}</span><span class="sep">${sep}</span><span class="score ${rc}">${r}</span></div>
      ${logoHTML(m.b, 'seed')}</div>`);
  }
  return `<div class="contents">
    <div class="info"><span class="bo">Best of ${data.bestOf}</span><span class="ghost round-label">${f.id.replace('-', ':')}</span><span class="date">${esc(formatDate(data.date))}</span></div>
    ${rows.join('')}</div>`;
}

function slotFrameHTML(f, data) {
  const adv = f.kind === 'advanced', top0 = adv ? 32 : 85, slots = [];
  for (let i = 0; i < f.slots; i++) slots.push(logoHTML(data.teams[i], 'slot', `top:calc(${top0 + i * 160} * var(--u))`));
  return `${slots.join('')}
    <div class="ghost vertical-label" style="top:calc(${f.h / 2} * var(--u))">${adv ? 'ADVANCED<br>STAGE 2' : 'ELIMINATED'}</div>
    <div class="ghost count-label" style="top:calc(${adv ? f.h - 38 : 38} * var(--u))">${f.id.replace('-', ':')}</div>`;
}

function formatDate(d) {
  if (!d) return 'TBD';
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d);
  return m ? new Date(+m[1], +m[2] - 1, +m[3]).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : d;
}
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* ---------------------------------------------------------------- layout (dp → px) */
let L = { dp: 1, gap: 77, margin: 199, pageW: 0, pageH: 0 };
const portraitPhone = matchMedia('(orientation: portrait) and (pointer: coarse) and (max-width: 900px)');
const content = COLS * FRAME_W;

function layout() {
  for (let pass = 0; pass < 2; pass++) {       // second pass accounts for a horizontal scrollbar
    const dp = scroller.clientHeight / DESIGN_H;
    const Wd = scroller.clientWidth / dp;
    let gap, margin;
    if (portraitPhone.matches) { gap = GAP_MIN; margin = MARGIN_MIN; }
    else {
      gap = GAP_MIN + Math.min(Math.max(Wd - W_SCROLL, 0), W_FULL - W_SCROLL) * LAYOUT.gapRate / (COLS - 1);
      margin = Math.max(MARGIN_MIN, (Wd - content - (COLS - 1) * gap) / 2);
    }
    const pageWd = Math.max(Wd, content + (COLS - 1) * gap + 2 * margin);
    L = { dp, gap, margin, pageW: pageWd * dp, pageH: DESIGN_H * dp };
    page.style.width = `${L.pageW}px`;
    page.style.height = `${L.pageH}px`;
  }
  page.style.setProperty('--dp', L.dp);
  header.style.left = `${L.margin * L.dp}px`;
  header.style.top = `${45 * L.dp}px`;
  for (const f of FRAMES) f.x = L.margin + f.col * (FRAME_W + L.gap);
  for (const f of FRAMES) mot[f.id].css = '';   // force re-apply
  buildFrost();
  apply(performance.now());
  updateGhosts();
  buildTitle();
  requestRender();
}

// The title is drawn by the WebGL layer (white text, Vivid Light at 90% fill), so render it to a mask.
function buildTitle() {
  if (!glass) return;
  const dpr = Math.min(devicePixelRatio || 1, 2);
  const lines = [$('h-l1'), $('h-l2')];
  const pr = page.getBoundingClientRect();
  const rects = lines.map(l => l.getBoundingClientRect());
  const x0 = Math.min(...rects.map(r => r.left)) - pr.left - 4, y0 = Math.min(...rects.map(r => r.top)) - pr.top - 4;
  const x1 = Math.max(...rects.map(r => r.right)) - pr.left + 4, y1 = Math.max(...rects.map(r => r.bottom)) - pr.top + 4;
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil((x1 - x0) * dpr)); c.height = Math.max(1, Math.ceil((y1 - y0) * dpr));
  const ctx = c.getContext('2d');
  ctx.scale(dpr, dpr); ctx.fillStyle = '#fff';
  lines.forEach((l, i) => {
    const cs = getComputedStyle(l), r = rects[i];
    ctx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    const m = ctx.measureText(l.textContent);
    const asc = m.fontBoundingBoxAscent ?? parseFloat(cs.fontSize) * 0.8, desc = m.fontBoundingBoxDescent ?? parseFloat(cs.fontSize) * 0.2;
    const lh = parseFloat(cs.lineHeight) || r.height;
    const baseline = r.top - pr.top + (lh - (asc + desc)) / 2 + asc;   // CSS half-leading
    ctx.fillText(l.textContent, r.left - pr.left - x0, baseline - y0);
  });
  glass.setTitle(c, [x0, y0, x1 - x0, y1 - y0]);
  document.documentElement.classList.add('gl-title');
}

// Position/size one frame for the current tween values. Sizes change for real (no CSS scale).
function geom(f, now) {
  const m = mot[f.id], s = m.s.value(now), k = L.dp * s;
  const cx = (f.x + FRAME_W / 2 + m.dx.value(now)) * L.dp, cy = (f.y + f.h / 2 + m.dy.value(now)) * L.dp;
  return { s, k, cx, cy, w: FRAME_W * k, h: f.h * k };
}
function apply(now) {
  for (const f of FRAMES) {
    const g = geom(f, now), m = mot[f.id];
    const left = g.cx - g.w / 2, top = g.cy - g.h / 2;
    let css = `left:${left.toFixed(2)}px;top:${top.toFixed(2)}px;width:${g.w.toFixed(2)}px;height:${g.h.toFixed(2)}px;--k:${g.k.toFixed(5)}`;
    if (CSS_GLASS) css += `;--bx:${(-left).toFixed(2)}px;--by:${(-top).toFixed(2)}px${m.glow || ''}`;
    if (css !== m.css) { els[f.id].style.cssText = css; m.css = css; }
    const lifted = f.id === active || g.s > 1.0005;
    els[f.id].classList.toggle('lifted', lifted && f.id !== active);
    els[f.id].classList.toggle('front', f.id === active);
  }
  if (CSS_GLASS) dimEl.style.opacity = (dim.value(now) / DIM_MAX * MOBILE.dim).toFixed(4);
  else page.style.setProperty('--dimb', (1 - dim.value(now)).toFixed(4));
}

/* ---------------------------------------------------------------- motion */
let active = null, running = false;
function setActive(id) {
  if (id === active) return;
  const prev = active && FRAMES.find(f => f.id === active);
  active = id;
  const A = id && FRAMES.find(f => f.id === id);
  const now = performance.now();
  let ax = 0, ay = 0, aw = 0, ah = 0, acx = 0, acy = 0;
  if (A) {
    // Edge resistance: keep the scaled frame EDGE dp inside the visible viewport.
    aw = FRAME_W * SCALE_ACTIVE / 2; ah = A.h * SCALE_ACTIVE / 2;
    const cx = A.x + FRAME_W / 2, cy = A.y + A.h / 2;
    const vl = scroller.scrollLeft / L.dp + EDGE, vr = (scroller.scrollLeft + scroller.clientWidth) / L.dp - EDGE;
    const vt = EDGE, vb = DESIGN_H - EDGE;
    ax = edgeShift(cx - aw, cx + aw, vl, vr);
    ay = edgeShift(cy - ah, cy + ah, vt, vb);
    acx = cx + ax; acy = cy + ay;
  }
  for (const f of FRAMES) {
    const m = mot[f.id];
    if (A && f === A) { m.s.set(SCALE_ACTIVE, now); m.dx.set(ax, now); m.dy.set(ay, now); continue; }
    m.s.set(1, now);
    let dx = 0, dy = 0, delay = 0;
    const ref = A ? { cx: acx, cy: acy } : prev ? { cx: prev.x + FRAME_W / 2, cy: prev.y + prev.h / 2 } : null;
    if (ref) {
      // Distance from the closest point of this frame to the centre of the scaled frame
      const qx = Math.min(Math.max(ref.cx, f.x), f.x + FRAME_W), qy = Math.min(Math.max(ref.cy, f.y), f.y + f.h);
      let vx = qx - ref.cx, vy = qy - ref.cy;
      const D = Math.hypot(vx, vy);
      const t = Math.min(Math.max((D - PUSH_NEAR) / (PUSH_FAR - PUSH_NEAR), 0), 1);
      delay = REDUCED ? 0 : MOTION.delayNear + (MOTION.delayFar - MOTION.delayNear) * t;
      if (A) {
        if (D < 1e-6) { vx = f.x + FRAME_W / 2 - ref.cx; vy = f.y + f.h / 2 - ref.cy; }
        const len = Math.hypot(vx, vy) || 1, push = PUSH_MAX * (1 - t);
        dx = vx / len * push; dy = vy / len * push;
      }
    }
    m.dx.set(dx, now, delay); m.dy.set(dy, now, delay);
  }
  dim.set(A ? DIM_MAX : 0, now);
  if (!A) hideTip();
  if (mapsOpen && mapsOpen.stats.closest('.frame')?.dataset.frame !== id) closeMaps();
  run();
}
// Shift needed to bring [lo, hi] inside [min, max] (centred if it can't fit)
function edgeShift(lo, hi, min, max) {
  if (hi - lo > max - min) return (min + max) / 2 - (lo + hi) / 2;
  if (lo < min) return min - lo;
  if (hi > max) return max - hi;
  return 0;
}

function run() { if (!running) { running = true; requestAnimationFrame(tick); } }
function tick(now) {
  apply(now);
  draw(now);
  const busy = dim.done(now) === false || FRAMES.some(f => { const m = mot[f.id]; return !m.s.done(now) || !m.dx.done(now) || !m.dy.done(now); });
  if (busy) requestAnimationFrame(tick);
  else { running = false; updateGhosts(); }
}

/* ---------------------------------------------------------------- tooltip */
let tipTarget = null, tipTimer = 0;
function scheduleTip(el) {
  if (tipTarget === el) return;
  clearTimeout(tipTimer);
  if (tipTarget) hideTip();
  tipTimer = setTimeout(() => showTip(el), TIP_DELAY);
}
function showTip(el) {
  const t = teamById[el.dataset.team];
  if (!t || !document.contains(el)) return;
  if (tipTarget && tipTarget !== el) hideTip();   // restore the previous logo and highlights first
  tipTarget = el;
  tipImg.src = t.logo; tipImg.alt = '';
  fillTip(t);
  placeTip();
  tip.classList.add('show');
  // The bubble's copy replaces the logo underneath (opacity keeps the hover; visibility would drop it)
  el.style.transition = `opacity ${TOOLTIP.logoFade}ms linear ${TOOLTIP.logoFadeDelay}ms`;
  el.style.opacity = '0';
  highlightTeam(t.id);
}

// Record, seed within the current record group, Buchholz (difficulty) score and each opponent's contribution.
// Stats as of the round the hovered logo belongs to (seed, record, difficulty and opponents at that draw).
function teamStats(id, frameId) {
  const snap = bracket.seeds?.[frameId]?.[id];
  if (snap) return {
    record: `${snap.w}-${snap.l}`, seed: snap.seed, buchholz: snap.buchholz,
    opponents: snap.opps.map(o => ({ name: teamById[o.id]?.name || '?', record: `${o.w}-${o.l}`, mod: o.w - o.l })),
  };
  const rec = bracket.records[id] || { w: 0, l: 0, opp: [] };
  const group = Object.keys(bracket.records).filter(o => bracket.records[o].w === rec.w && bracket.records[o].l === rec.l)
    .sort((a, b) => (bracket.buchholz[b] - bracket.buchholz[a]) || (teamById[a].seed - teamById[b].seed));
  return {
    record: `${rec.w}-${rec.l}`,
    seed: group.indexOf(id) + 1,
    buchholz: bracket.buchholz[id] ?? 0,
    opponents: rec.opp.map(o => { const r = bracket.records[o]; return { name: teamById[o]?.name || '?', record: `${r.w}-${r.l}`, mod: r.w - r.l }; }),
  };
}
const signed = n => (n > 0 ? `+${n}` : n === 0 ? '+0' : `−${-n}`);
const minus = n => (n < 0 ? `−${-n}` : `${n}`);
function fillTip(t) {
  const st = teamStats(t.id, tipTarget?.closest('.frame')?.dataset.frame);
  tip.querySelector('.tt-name').textContent = t.name;
  tip.querySelector('.tt-rec').textContent = st.record;
  tip.querySelector('.tt-seed').textContent = `#${st.seed} Seed`;
  tip.querySelector('.tt-bh').textContent = minus(st.buchholz);
  tip.querySelector('.tt-opps').innerHTML = st.opponents.map(o =>
    `<span>${esc(o.name)}</span><span>${esc(o.record)}</span><span>${signed(o.mod)}</span>`).join('');
  tip.querySelector('.tt-opps').hidden = !st.opponents.length;
}

// Keep every match (and Advanced/Eliminated slot) involving this team at full brightness.
let highlighted = [];
function highlightTeam(teamId) {
  highlighted.forEach(e => e.classList.remove('hl'));
  highlighted = teamId ? [...page.querySelectorAll(`[data-team="${CSS.escape(teamId)}"]`)].map(e => e.closest('.matchup') || e) : [];
  highlighted.forEach(e => e.classList.add('hl'));
  requestRender();
}
function hideTip() {
  clearTimeout(tipTimer);
  if (tipTarget) { tipTarget.style.transition = ''; tipTarget.style.opacity = ''; }
  tipTarget = null;
  tip.classList.remove('show');
  if (highlighted.length) highlightTeam(null);
}
// The bubble's logo sits exactly over the hovered logo (same image, size, position); the glass forms around it.
function placeTip() {
  if (!tipTarget) return;
  const r = tipTarget.getBoundingClientRect();
  const k = parseFloat(tipTarget.closest('.frame').style.getPropertyValue('--k')) || L.dp;
  tip.style.setProperty('--u', `${k}px`);
  tipImg.style.width = `${r.width}px`; tipImg.style.height = `${r.height}px`;
  tip.classList.remove('flip');
  const padX = 15 * k + 1;   // + 1px border
  const w = tip.offsetWidth, h = tip.offsetHeight;
  let x = r.left - padX;
  if (x + w > document.documentElement.clientWidth - 8 && r.right + padX - w >= 8) { tip.classList.add('flip'); x = r.right + padX - w; }
  const y = r.top - (h - r.height) / 2;
  tip.style.transform = `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px)`;
}

/* ---------------------------------------------------------------- shader + ghost labels */
let queued = false;
function requestRender() {
  if (queued || running) return;
  queued = true;
  requestAnimationFrame(now => { queued = false; draw(now); });
}
function draw(now = performance.now()) {
  if (tipTarget) placeTip();
  if (!glass) return;
  const sx = scroller.scrollLeft, sy = scroller.scrollTop;
  const z = id => (id === active ? 2 : els[id].classList.contains('lifted') ? 1 : 0);
  const panels = [...FRAMES].sort((a, b) => z(a.id) - z(b.id)).map(f => {
    const g = geom(f, now);
    return { cx: g.cx - sx, cy: g.cy - sy, hw: g.w / 2, hh: g.h / 2, r: 32 * g.k, unit: g.k, lit: lit.has(f.id) ? 1 : 0, prog: Math.max(0, (g.s - 1) / (SCALE_ACTIVE - 1)) };
  });
  // Areas that stay at full brightness while dimmed: the active frame and highlighted matches
  const exempt = [];
  if (active) { const g = geom(FRAMES.find(f => f.id === active), now); exempt.push({ cx: g.cx - sx, cy: g.cy - sy, hw: g.w / 2, hh: g.h / 2, r: 32 * g.k }); }
  for (const e of highlighted) {
    const r = e.getBoundingClientRect(), pad = 6 * L.dp;
    exempt.push({ cx: r.left + r.width / 2, cy: r.top + r.height / 2, hw: r.width / 2 + pad, hh: r.height / 2 + pad, r: 16 * L.dp, gain: TOOLTIP.highlight });
  }
  glass.render({ panels, exempt, scrollX: sx, scrollY: sy, pageW: L.pageW, pageH: L.pageH, dim: dim.value(now) });
}

// Figma draws the big "0:0" style labels with a lighten blend over the glass. Blend modes can't reach
// the WebGL layer, so each label gets the colour-dodged colour of the glass behind it.
function makeSampler(img) {
  const c = document.createElement('canvas'); c.width = 232; c.height = Math.round(232 * img.naturalHeight / img.naturalWidth);
  const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0, c.width, c.height);
  const data = x.getImageData(0, 0, c.width, c.height).data;
  return { w: c.width, h: c.height, iw: img.naturalWidth, ih: img.naturalHeight, data };
}
function updateGhosts() {
  if (!bgSampler) return;
  updateGlowColors();
  const S = bgSampler, sx = scroller.scrollLeft, sy = scroller.scrollTop;
  const scale = Math.max(L.pageW / S.iw, L.pageH / S.ih);
  const ox = (L.pageW - S.iw * scale) / 2, oy = (L.pageH - S.ih * scale) / 2;
  for (const el of page.querySelectorAll('.ghost')) {
    const r = el.getBoundingClientRect();
    const px = r.left + r.width / 2 + sx, py = r.top + r.height / 2 + sy;
    const u = (px - ox) / (S.iw * scale) * S.w, v = (py - oy) / (S.ih * scale) * S.h;
    let R = 0, G = 0, B = 0, n = 0;
    for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) {
      const xi = Math.min(S.w - 1, Math.max(0, Math.round(u + i))), yi = Math.min(S.h - 1, Math.max(0, Math.round(v + j)));
      const o = (yi * S.w + xi) * 4; R += S.data[o]; G += S.data[o + 1]; B += S.data[o + 2]; n++;
    }
    const boost = lit.has(el.closest(".frame")?.dataset.frame) ? LABELS.litBoost : 1.12;   // neon drop-shadow lift
    const glassC = [R / n, G / n, B / n].map((c, i) => (c * boost + 6) * 0.95 + [184, 255, 197][i] * 0.05);
    el.style.setProperty('--ghost', `rgb(${glassC.map(c => Math.min(255, Math.round(c * LABELS.dodge))).join(',')})`);
  }
}

// CSS neon (cheap glass): tint each lit frame's glow with the background behind it, brightened like Vivid Light.
function updateGlowColors() {
  if (!CSS_GLASS || !bgSampler || !L.pageW) return;
  const S = bgSampler;
  const scale = Math.max(L.pageW / S.iw, L.pageH / S.ih);
  const ox = (L.pageW - S.iw * scale) / 2, oy = (L.pageH - S.ih * scale) / 2;
  const a = Math.max(0, Math.min(2, MOBILE.glowStrength));
  for (const f of FRAMES) {
    const m = mot[f.id];
    if (!MOBILE.glow || !lit.has(f.id)) { if (m.glow) { m.glow = ''; m.css = ''; } continue; }
    const px = (f.x + FRAME_W / 2) * L.dp, py = (f.y + f.h / 2) * L.dp;
    const u = (px - ox) / (S.iw * scale) * S.w, v = (py - oy) / (S.ih * scale) * S.h;
    let R = 0, G = 0, B = 0, n = 0;
    for (let j = -6; j <= 6; j += 2) for (let i = -6; i <= 6; i += 2) {
      const xi = Math.min(S.w - 1, Math.max(0, Math.round(u + i))), yi = Math.min(S.h - 1, Math.max(0, Math.round(v + j)));
      const o = (yi * S.w + xi) * 4; R += S.data[o]; G += S.data[o + 1]; B += S.data[o + 2]; n++;
    }
    const c = [R / n, G / n, B / n].map(x => Math.min(255, Math.round(x * 7 + 25)));
    const rgba = al => `rgba(${c.join(',')},${(al * a).toFixed(3)})`;
    m.glow = `;--glow:${rgba(0.9)};--glow-soft:${rgba(0.3)};--glow-faint:${rgba(0.14)}`;
    m.css = '';
  }
  apply(performance.now());
}

/* ---------------------------------------------------------------- input */
const frameOf = el => el?.closest?.('.frame')?.dataset.frame || null;
const canHover = matchMedia('(hover: hover) and (pointer: fine)');
const isHover = e => e.pointerType === 'mouse' && canHover.matches;

/* ---------------------------------------------------------------- map scores on hover
   Hovering a Bo3 series score crossfades it into the individual map scores, stacked vertically and
   centred on that matchup row. They fly out from the series score with the same easing/timing as the scaling. */
let mapsOpen = null;   // { stats, layer, lines }
const EASE_CSS = (() => {
  const pts = Array.from({ length: 41 }, (_, i) => ease(i / 40).toFixed(4)).join(', ');
  return CSS.supports('transition-timing-function', `linear(${pts})`) ? `linear(${pts})` : 'cubic-bezier(0.05, 0.7, 0.1, 1)';
})();
const LINE_H = 20;   // dp between stacked map rows (3 maps fit the 64dp matchup)

// Each row: map name (left-aligned) | score (centred); the two columns are centred in the 80×80dp score box.
function openMaps(stats) {
  if (mapsOpen?.stats === stats) return;
  closeMaps();
  const lineup = JSON.parse(stats.dataset.maps || '[]');   // [[name, [l, r] | null], …]
  if (!lineup.length) return;
  const layer = document.createElement('div');
  layer.className = 'map-layer';
  const tr = `transform ${DURATION}ms ${EASE_CSS}, opacity ${DURATION}ms ${EASE_CSS}`;
  const hasNames = lineup.some(([n]) => n);
  const lines = lineup.map(([name, m], j) => {
    const side = m ? mapSide(m) : null;
    const el = document.createElement('div');
    el.className = `map-line${hasNames ? '' : ' no-names'}`;
    const score = m
      ? `<span class="score ${side === null ? '' : side === 0 ? 'win' : 'lose'}">${m[0]}</span><span class="sep">:</span><span class="score ${side === null ? '' : side === 1 ? 'win' : 'lose'}">${m[1]}</span>`
      : `<span class="sep tbd">–</span>`;
    el.innerHTML = `${hasNames ? `<span class="map-name">${esc(name)}</span>` : ''}<span class="map-score">${score}</span>`;
    el.style.transition = tr;
    layer.appendChild(el);
    return { el, to: (j - (lineup.length - 1) / 2) * LINE_H };   // dp offset from the matchup's centre
  });
  stats.style.setProperty('--fade', `${DURATION}ms ${EASE_CSS}`);
  stats.appendChild(layer);
  stats.classList.add('maps-open');      // 80×80dp hover target + highlight, series score fades out
  layer.getBoundingClientRect();         // commit the start positions (all at the centre) before animating
  for (const l of lines) { l.el.style.transform = `translate(-50%, calc(-50% + ${l.to} * var(--u)))`; l.el.style.opacity = '1'; }
  mapsOpen = { stats, layer, lines };
}
function closeMaps() {
  if (!mapsOpen) return;
  const { stats, layer, lines } = mapsOpen;
  mapsOpen = null;
  for (const l of lines) { l.el.style.transform = ''; l.el.style.opacity = '0'; }
  stats.classList.remove('maps-open');
  setTimeout(() => layer.remove(), DURATION);
}

page.addEventListener('pointerover', e => {
  if (!isHover(e)) return;
  const id = frameOf(e.target);
  if (id) setActive(id);
  const stats = e.target.closest('.stats.has-maps');
  if (stats) openMaps(stats); else closeMaps();
  const team = e.target.closest('[data-team]');
  if (team && id) scheduleTip(team);
  else if (!team) hideTip();
});
page.addEventListener('pointerout', e => {
  if (!isHover(e)) return;
  if (e.target.closest('[data-team]') && !e.relatedTarget?.closest?.('[data-team]')) hideTip();
  if (!frameOf(e.relatedTarget)) { closeMaps(); setActive(null); }
});

// Touch: tap a frame to scale it, tap a logo inside the active frame for its name, tap elsewhere to close.
page.addEventListener('click', e => {
  if (canHover.matches && e.pointerType !== 'touch' && e.pointerType !== 'pen') return;
  const id = frameOf(e.target);
  if (!id) { setActive(null); return; }
  if (id !== active) { setActive(id); return; }
  const team = e.target.closest('[data-team]');
  const stats = e.target.closest('.stats.has-maps');
  if (team) (tipTarget === team ? hideTip() : showTip(team));
  else if (stats) (mapsOpen?.stats === stats ? closeMaps() : openMaps(stats));
  else { closeMaps(); setActive(null); }
});

scroller.addEventListener('scroll', () => { requestRender(); }, { passive: true });
addEventListener('resize', layout);
// Phones: the URL bar showing/hiding and rotation change the visible size without always firing window resize
window.visualViewport?.addEventListener('resize', () => { if (Math.abs(scroller.clientHeight / DESIGN_H - L.dp) > 1e-4) layout(); else requestRender(); });
portraitPhone.addEventListener?.('change', layout);

/* ---------------------------------------------------------------- boot */
// Which major / stage: ?major= overrides the page's <meta name="major">; ?stage= overrides the major's public stage.
const params = new URLSearchParams(location.search);
const majorId = params.get('major') || document.querySelector('meta[name="major"]')?.content || DEFAULT_MAJOR.id;
const store = await createStore();
const index = await loadIndex(store);
major = index.majors.find(m => m.id === majorId) || { ...DEFAULT_MAJOR, id: majorId };
stageN = Number(params.get('stage')) || major.activeStage || 1;
const docId = stageDocId(major.id, stageN);
let raw = await store.loadDoc(docId);
if (!raw && index.legacy?.stage === stageN) raw = index.legacy.state;   // not yet migrated by the admin
state = normalizeStage(raw);
render();
layout();
store.subscribeDoc(docId, s => { state = normalizeStage(s); render(); updateGhosts(); requestRender(); });
// If the admin switches which stage this page shows, follow it (unless a stage was asked for in the URL)
if (!params.get('stage')) store.subscribeDoc('majors', idx => {
  const m = idx?.majors?.find(x => x.id === major.id);
  if (m && m.activeStage !== stageN) location.reload();
});
document.fonts?.ready.then(() => { updateGhosts(); buildTitle(); requestRender(); });
