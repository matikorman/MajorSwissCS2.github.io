// Public bracket page: renders the Swiss stage, drives hover/tap motion and the glass shader.
import { FRAMES, FRAME_BY_ID, MATCH_FRAMES, compute, mapSide } from './swiss.js';
import { createStore, normalizeStage } from './store.js';
import { loadIndex, stageDocId, headerFor, autoHeader, DEFAULT_MAJOR } from './majors.js';
import { createGlass } from './glass.js';

import { LAYOUT, MOTION, TOOLTIP, GLASS, LABELS, MOBILE, ROUND, STAGE_NAV, ARROWS, STAGE_TRANSITION as ST } from './settings.js';

/* ---------------------------------------------------------------- constants (all tunables live in settings.js) */
// Page height in dp: the Figma height, or taller if the round indicator needs ROUND.margin above and below it
// under the lowest frame (the 0:3 frame ends at 1709dp, so "ROUND 4" needs 1709 + 16 + 45 + 16 = 1786dp).
const DESIGN_H = Math.max(LAYOUT.designHeight, Math.max(...FRAMES.map(f => f.y + f.h)) + 2 * ROUND.margin + ROUND.fontSize);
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
} else {
  document.documentElement.classList.add('gl-arrows');   // the shader draws the arrows (true plus-lighter over the glow)
  glass.onReady = img => { bgSampler = makeSampler(img); updateGhosts(); requestRender(); };
}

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
  constructor(v) { this.from = v; this.to = v; this.t0 = 0; this.delay = 0; this.dur = 0; this.ez = ease; }
  value(now) {
    if (!this.dur) return now >= this.t0 + this.delay ? this.to : this.from;
    return this.from + (this.to - this.from) * this.ez((now - this.t0 - this.delay) / this.dur);
  }
  set(to, now, delay = 0, dur = DURATION, ez = ease) {
    if (to === this.to) return false;          // same target: never restart a running animation
    this.from = this.value(now); this.to = to; this.t0 = now; this.delay = delay; this.dur = dur; this.ez = ez;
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
  mot[f.id] = { s: new Tween(1), dx: new Tween(0), dy: new Tween(0), css: '', light: new Tween(0) };
}
const dim = new Tween(0);
for (const f of FRAMES) { f.w = FRAME_W; f.kind ||= 'match'; }

// Up/down arrows: one pair per match frame, pointing to where its winners / losers go next.
const arrowsEl = $('arrows');
const ARROW_SVG = `<svg viewBox="0 0 32 32"><path fill="currentColor" d="M12 5 L17 0 L32 0 L32 15 L27 20 L27 5 Z M1 16 L6 11 L21 11 L21 26 L16 31 L16 16 Z"/></svg>`;
const ARROW_LIST = [];
for (const f of MATCH_FRAMES) {
  const [w, l] = f.id.split('-').map(Number);
  for (const [kind, to] of [['up', `${w + 1}-${l}`], ['down', `${w}-${l + 1}`]]) {
    const target = FRAME_BY_ID[to];
    if (!target) continue;
    const a = { id: `arrow:${f.id}:${kind}`, kind: 'arrow', dir: kind, from: f, to: target, x: 0, y: 0, w: ARROWS.size, h: ARROWS.size };
    a.el = document.createElement('div');
    a.el.className = `arrow ${kind}`;
    a.el.style.color = kind === 'up' ? ARROWS.up : ARROWS.down;
    a.el.innerHTML = kind === 'up' ? ARROW_SVG : ARROW_SVG.replace('<path', '<path transform="rotate(90 16 16)"');
    arrowsEl.appendChild(a.el);
    mot[a.id] = { s: new Tween(1), dx: new Tween(0), dy: new Tween(0), css: '' };
    ARROW_LIST.push(a);
  }
}
const ITEMS = [...FRAMES, ...ARROW_LIST];   // everything the hover push moves

// Round indicator + stage navigation
const roundEl = $('round-ind');
let roundCol = 0, roundFrames = [];
page.style.setProperty('--round-opacity', ROUND.opacity);
page.style.setProperty('--nav-rest', STAGE_NAV.rest);
page.style.setProperty('--nav-hover', STAGE_NAV.hover);
page.style.setProperty('--nav-drop', STAGE_NAV.labelDrop);

/* ---------------------------------------------------------------- data → DOM */
let state = null, teamById = {}, lit = new Set(), bracket = null, major = DEFAULT_MAJOR, stageN = 1;

let roundText = '';
// New data: bracket, lit frames and round (no DOM changes yet)
function setData(st) {
  state = st;
  bracket = compute(state);
  teamById = Object.fromEntries(state.teams.map(t => [t.id, t]));
  // "Lit" frames get the neon glow: the round being played now, plus any occupied Advanced/Eliminated frame.
  const current = bracket.rounds.find(r => !r.complete);
  lit = new Set(current ? current.frames : []);
  for (const f of FRAMES) if (f.kind !== 'match' && bracket.frames[f.id].teams.length) lit.add(f.id);
  // Round indicator: the round being played, or FINAL once every match is done
  const roundNo = current ? current.round : bracket.rounds.length ? 5 : 1;
  roundFrames = MATCH_FRAMES.filter(f => f.round === roundNo);
  roundCol = roundFrames[0].col;
  roundText = bracket.complete ? 'FINAL' : `ROUND ${roundNo}`;
}
function setHeader({ stageText = true } = {}) {
  const head = headerFor(state, major, stageN);
  const changed = $('h-l1').textContent !== head.line1 || $('h-l2').textContent !== head.line2;
  $('h-l1').textContent = head.line1;
  $('h-l2').textContent = head.line2;
  if (stageText) $('h-stage').textContent = head.stage;
  if (L.pageW && changed) buildTitle();
  document.title = [head.line1, head.line2].filter(Boolean).join(' ') + (head.stage ? ` — ${head.stage}` : '');
}
const frameHTML = (f, data) => f.kind === 'match' ? matchFrameHTML(f, data) : slotFrameHTML(f, data);

// Everything at once, no animation (live score updates, the end of a stage change, reduced motion)
function render() {
  setData(state);
  setHeader();
  const now = performance.now();
  for (const f of FRAMES) {
    els[f.id].innerHTML = frameHTML(f, bracket.frames[f.id]);
    mot[f.id].light.set(lit.has(f.id) ? 1 : 0, now, 0, 0);
  }
  roundEl.textContent = roundText;
  if (L.pageW) { placeRound(); apply(now); }
  if (tipTarget && !document.contains(tipTarget)) hideTip();
  mapsOpen = null;
}

const logoHTML = (teamId, cls, style = '') => {
  const t = teamId && teamById[teamId];
  const ph = cls === 'seed' ? '<i class="ph"></i>' : '';   // placeholder shape logos shrink into / grow out of
  if (!t) return `<div class="${cls} empty" style="${style}">${ph}</div>`;
  return `<div class="${cls}" style="${style}" data-team="${esc(t.id)}">${ph}<img src="${esc(t.logo)}" alt="${esc(t.name)}" draggable="false" decoding="async"></div>`;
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
    <div class="ghost vertical-label" style="top:calc(${f.h / 2} * var(--u))">${adv ? `ADVANCED<br>${stageN >= 3 ? 'PLAYOFFS' : `STAGE ${stageN + 1}`}` : 'ELIMINATED'}</div>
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
  positionHeader();
  for (const f of FRAMES) f.x = L.margin + f.col * (FRAME_W + L.gap);
  placeArrows();
  for (const it of ITEMS) mot[it.id].css = '';   // force re-apply
  placeRound();
  buildFrost();
  apply(performance.now());
  updateGhosts();
  buildTitle();
  requestRender();
}

// Keep room for the previous-stage button (68dp + 6dp) to the left of "STAGE X" on narrow screens
function positionHeader() {
  const prevShown = !document.getElementById('stage-prev').hidden;
  header.style.left = `${Math.max(L.margin, prevShown ? 80 : 0) * L.dp}px`;
  header.style.top = `${45 * L.dp}px`;
}

// Arrows sit in the gap to the right of their frame: 20dp | 32dp arrow | 25dp at the Figma gap (77dp),
// both margins shrinking to 0 as the gap closes to 32dp; the arrows themselves never rescale.
function placeArrows() {
  const extra = Math.max(0, L.gap - ARROWS.size);
  const left = extra * ARROWS.marginLeft / (ARROWS.marginLeft + ARROWS.marginRight);
  const half = ARROWS.size / 2, clear = ARROWS.cornerClear;
  for (const a of ARROW_LIST) {
    a.x = a.from.x + FRAME_W + left;
    // Vertical: inside the overlap of the two frames, kept clear of their rounded corners,
    // leaning toward the other arrow of the same frame (up arrows low, down arrows high).
    const lo = Math.max(a.from.y, a.to.y), hi = Math.min(a.from.y + a.from.h, a.to.y + a.to.h);
    let min = lo + clear, max = hi - clear;
    if (min > max) min = max = (lo + hi) / 2;
    a.range = [min, max];
    a.cy = a.dir === 'up' ? max - (clear - half) : min + (clear - half);
    a.cy = Math.min(Math.max(a.cy, min), max);
  }
  // Line up arrows in neighbouring gaps that land close to each other, where both can move there
  for (const a of ARROW_LIST) for (const b of ARROW_LIST) {
    if (b.from.col !== a.from.col + 1 || Math.abs(a.cy - b.cy) >= ARROWS.alignWithin) continue;
    const lo = Math.max(a.range[0], b.range[0]), hi = Math.min(a.range[1], b.range[1]);
    if (lo > hi) continue;
    const y = Math.min(Math.max((a.cy + b.cy) / 2, lo), hi);
    a.cy = b.cy = y;
  }
  for (const a of ARROW_LIST) a.y = a.cy - half;
}

// Round indicator: centred on the current round's column, ROUND.margin dp above the bottom of the page
// and at least that far below the lowest match frame in the column.
function roundSpot(col) {
  const lowest = Math.max(...FRAMES.filter(f => f.col === col).map(f => f.y + f.h));   // any frame in the column
  return { cx: L.margin + col * (FRAME_W + L.gap) + FRAME_W / 2, top: Math.max(lowest + ROUND.margin, DESIGN_H - ROUND.margin - ROUND.fontSize) };
}
let roundSlide = null;   // { from: col, to: col, t0 } while it slides to a new column
function placeRound(now = performance.now()) {
  if (!roundFrames.length || !L.pageW) return;
  const fs = ROUND.fontSize;
  let { cx, top } = roundSpot(roundCol);
  if (roundSlide) {
    const a = roundSpot(roundSlide.from), p = expInOut((now - roundSlide.t0) / ST.roundSlide, ST.roundDecay);
    cx = a.cx + (cx - a.cx) * p; top = a.top + (top - a.top) * p;
  }
  roundEl.style.cssText = `left:${(cx * L.dp).toFixed(2)}px;top:${(top * L.dp).toFixed(2)}px;` +
    `font-size:${(fs * L.dp).toFixed(2)}px;letter-spacing:${ROUND.letterSpacing}em`;
  buildRoundMask();
}

// Draw a DOM text element into a white-on-transparent mask (letter-spacing included), page-anchored.
function textMask(elsToDraw, pad = 4) {
  const dpr = Math.min(devicePixelRatio || 1, 2);
  const pr = page.getBoundingClientRect();
  const rects = elsToDraw.map(l => l.getBoundingClientRect());
  const x0 = Math.min(...rects.map(r => r.left)) - pr.left - pad, y0 = Math.min(...rects.map(r => r.top)) - pr.top - pad;
  const x1 = Math.max(...rects.map(r => r.right)) - pr.left + pad, y1 = Math.max(...rects.map(r => r.bottom)) - pr.top + pad;
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil((x1 - x0) * dpr)); c.height = Math.max(1, Math.ceil((y1 - y0) * dpr));
  const ctx = c.getContext('2d');
  ctx.scale(dpr, dpr); ctx.fillStyle = '#fff';
  elsToDraw.forEach((l, i) => {
    const cs = getComputedStyle(l), r = rects[i], text = l.textContent;
    ctx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    const m = ctx.measureText(text);
    const asc = m.fontBoundingBoxAscent ?? parseFloat(cs.fontSize) * 0.8, desc = m.fontBoundingBoxDescent ?? parseFloat(cs.fontSize) * 0.2;
    const lh = parseFloat(cs.lineHeight) || r.height;
    const baseline = r.top - pr.top + (lh - (asc + desc)) / 2 + asc - y0;   // CSS half-leading
    const ls = parseFloat(cs.letterSpacing) || 0;
    if (!ls) { ctx.fillText(text, r.left - pr.left - x0, baseline); return; }
    let x = r.left - pr.left - x0;
    for (const ch of text) { ctx.fillText(ch, x, baseline); x += ctx.measureText(ch).width + ls; }
  });
  return { canvas: c, rect: [x0, y0, x1 - x0, y1 - y0] };
}
function buildRoundMask() {
  if (!glass || !roundEl.textContent) return;
  const { canvas: c, rect } = textMask([roundEl]);
  glass.setText2(c, rect, ROUND.fill, ROUND.opacity);
  document.documentElement.classList.add('gl-round');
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

// Position/size one item (frame or arrow) for the current tween values. Frames change size for real (no CSS scale).
function geom(f, now) {
  const m = mot[f.id], s = f.kind === 'arrow' ? 1 : m.s.value(now), k = L.dp * s;
  const cx = (f.x + f.w / 2 + m.dx.value(now)) * L.dp, cy = (f.y + f.h / 2 + m.dy.value(now)) * L.dp;
  return { s, k, cx, cy, w: f.w * k, h: f.h * k };
}
function apply(now) {
  for (const f of FRAMES) {
    const g = geom(f, now), m = mot[f.id];
    const left = g.cx - g.w / 2, top = g.cy - g.h / 2;
    let css = `left:${left.toFixed(2)}px;top:${top.toFixed(2)}px;width:${g.w.toFixed(2)}px;height:${g.h.toFixed(2)}px;--k:${g.k.toFixed(5)}`;
    const light = m.light.value(now);
    if (CSS_GLASS) css += `;--bx:${(-left).toFixed(2)}px;--by:${(-top).toFixed(2)}px;--light:${light.toFixed(4)}${m.glow || ''}`;
    if (css !== m.css) { els[f.id].style.cssText = css; m.css = css; }
    els[f.id].classList.toggle('lit', light > 0.001);
    const isActive = activeIds.has(f.id);
    const lifted = isActive || g.s > 1.0005;
    els[f.id].classList.toggle('lifted', lifted && !isActive);
    els[f.id].classList.toggle('front', isActive);
  }
  for (const a of ARROW_LIST) {
    const g = geom(a, now), m = mot[a.id];
    const css = `left:${(g.cx - g.w / 2).toFixed(2)}px;top:${(g.cy - g.h / 2).toFixed(2)}px;width:${g.w.toFixed(2)}px;height:${g.h.toFixed(2)}px;color:${a.color || (a.dir === 'up' ? ARROWS.up : ARROWS.down)}`;
    if (css !== m.css) { a.el.style.cssText = css; m.css = css; }
  }
  if (CSS_GLASS) dimEl.style.opacity = (dim.value(now) / DIM_MAX * MOBILE.dim).toFixed(4);
  else page.style.setProperty('--dimb', (1 - dim.value(now)).toFixed(4));
}

/* ---------------------------------------------------------------- motion
   `active` is what is scaled: a frame id, 'round' (every match frame of the current round), or null. */
let active = null, activeIds = new Set(), running = false;
const groupFor = key => !key ? [] : key === 'round' ? roundFrames : [FRAME_BY_ID[key]].filter(Boolean);

function setActive(key) {
  if (key === active) return;
  const prevGroup = groupFor(active);
  active = key;
  const G = groupFor(key);
  activeIds = new Set(G.map(f => f.id));
  const now = performance.now();
  const s = SCALE_ACTIVE;
  // The group scales as one piece about its centre (so frames in it don't run into each other),
  // then slides back inside the viewport if it would come closer than EDGE dp to an edge.
  const targets = new Map();   // id -> centre after scaling (dp)
  if (G.length) {
    const x0 = Math.min(...G.map(f => f.x)), x1 = Math.max(...G.map(f => f.x + f.w));
    const y0 = Math.min(...G.map(f => f.y)), y1 = Math.max(...G.map(f => f.y + f.h));
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, hw = (x1 - x0) * s / 2, hh = (y1 - y0) * s / 2;
    const vl = scroller.scrollLeft / L.dp + EDGE, vr = (scroller.scrollLeft + scroller.clientWidth) / L.dp - EDGE;
    const ex = edgeShift(cx - hw, cx + hw, vl, vr), ey = edgeShift(cy - hh, cy + hh, EDGE, DESIGN_H - EDGE);
    // Frames in the same column restack with ROUND.groupGap between them (the gap closes in step with the scaling)
    const sorted = [...G].sort((a, b) => a.y - b.y);
    const stackH = sorted.reduce((h, f) => h + f.h * s, 0) + ROUND.groupGap * (sorted.length - 1);
    const sameCol = sorted.every(f => f.col === sorted[0].col);
    const ey2 = sameCol ? edgeShift(cy - stackH / 2, cy + stackH / 2, EDGE, DESIGN_H - EDGE) : ey;
    let yy = cy - stackH / 2;
    for (const f of sorted) {
      const fx = f.x + f.w / 2, fy = f.y + f.h / 2;
      const ty = sameCol ? yy + f.h * s / 2 + ey2 : cy + (fy - cy) * s + ey;
      targets.set(f.id, [cx + (fx - cx) * s + ex, ty]);
      yy += f.h * s + ROUND.groupGap;
    }
  }
  const refs = G.length ? [...targets.values()] : prevGroup.map(f => [f.x + f.w / 2, f.y + f.h / 2]);
  for (const f of ITEMS) {
    const m = mot[f.id];
    if (targets.has(f.id)) {
      const [tx, ty] = targets.get(f.id);
      m.s.set(s, now); m.dx.set(tx - (f.x + f.w / 2), now); m.dy.set(ty - (f.y + f.h / 2), now);
      continue;
    }
    m.s.set(1, now);
    let dx = 0, dy = 0, delay = 0;
    if (refs.length) {
      // Distance from the closest point of this item to the centre of the nearest scaled frame
      let best = null;
      for (const [rx, ry] of refs) {
        const qx = Math.min(Math.max(rx, f.x), f.x + f.w), qy = Math.min(Math.max(ry, f.y), f.y + f.h);
        const D = Math.hypot(qx - rx, qy - ry);
        if (!best || D < best.D) best = { D, vx: qx - rx, vy: qy - ry, rx, ry };
      }
      const t = Math.min(Math.max((best.D - PUSH_NEAR) / (PUSH_FAR - PUSH_NEAR), 0), 1);
      delay = REDUCED ? 0 : MOTION.delayNear + (MOTION.delayFar - MOTION.delayNear) * t;
      if (G.length) {
        let { vx, vy } = best;
        if (best.D < 1e-6) { vx = f.x + f.w / 2 - best.rx; vy = f.y + f.h / 2 - best.ry; }
        const len = Math.hypot(vx, vy) || 1, push = PUSH_MAX * (1 - t);
        dx = vx / len * push; dy = vy / len * push;
      }
    }
    m.dx.set(dx, now, delay); m.dy.set(dy, now, delay);
  }
  dim.set(G.length ? DIM_MAX : 0, now);
  if (!G.length) hideTip();
  if (mapsOpen && !activeIds.has(mapsOpen.stats.closest('.frame')?.dataset.frame)) closeMaps();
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
  stepTransition(now);
  apply(now);
  draw(now);
  const busy = !!trans || dim.done(now) === false || FRAMES.some(f => !mot[f.id].light.done(now)) ||
    ITEMS.some(f => { const m = mot[f.id]; return !m.s.done(now) || !m.dx.done(now) || !m.dy.done(now); });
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
  const z = id => (activeIds.has(id) ? 2 : els[id].classList.contains('lifted') ? 1 : 0);
  const panels = [...FRAMES].sort((a, b) => z(a.id) - z(b.id)).map(f => {
    const g = geom(f, now);
    return { cx: g.cx - sx, cy: g.cy - sy, hw: g.w / 2, hh: g.h / 2, r: 32 * g.k, unit: g.k, lit: mot[f.id].light.value(now), prog: Math.max(0, (g.s - 1) / (SCALE_ACTIVE - 1)) };
  });
  // Areas that stay at full brightness while dimmed: the active frame and highlighted matches
  const exempt = [];
  for (const id of activeIds) { const g = geom(FRAME_BY_ID[id], now); exempt.push({ cx: g.cx - sx, cy: g.cy - sy, hw: g.w / 2, hh: g.h / 2, r: 32 * g.k }); }
  for (const e of highlighted) {
    const r = e.getBoundingClientRect(), pad = 6 * L.dp;
    exempt.push({ cx: r.left + r.width / 2, cy: r.top + r.height / 2, hw: r.width / 2 + pad, hh: r.height / 2 + pad, r: 16 * L.dp, gain: TOOLTIP.highlight });
  }
  const arrows = ARROW_LIST.map(a => { const g = geom(a, now); return { cx: g.cx - sx, cy: g.cy - sy, size: g.w, down: a.dir === 'down' }; });
  glass.render({ panels, exempt, arrows, scrollX: sx, scrollY: sy, pageW: L.pageW, pageH: L.pageH, dim: dim.value(now) });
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
  updateArrowColors();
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

// Arrows are plus-lighter in Figma: their colour is added to the background under them.
// Blend modes can't reach the background layer, so the sum is worked out here from the background image.
function updateArrowColors() {
  if (!bgSampler || !L.pageW) return;
  const S = bgSampler, scale = Math.max(L.pageW / S.iw, L.pageH / S.ih);
  const ox = (L.pageW - S.iw * scale) / 2, oy = (L.pageH - S.ih * scale) / 2;
  const rgb = c => (c.match(/\d+(\.\d+)?/g) || [0, 0, 0]).slice(0, 3).map(Number);
  for (const a of ARROW_LIST) {
    const px = (a.x + a.w / 2) * L.dp, py = (a.y + a.h / 2) * L.dp;
    const u = Math.min(S.w - 1, Math.max(0, Math.round((px - ox) / (S.iw * scale) * S.w)));
    const v = Math.min(S.h - 1, Math.max(0, Math.round((py - oy) / (S.ih * scale) * S.h)));
    const o = (v * S.w + u) * 4, add = rgb(a.dir === 'up' ? ARROWS.up : ARROWS.down);
    const col = `rgb(${[0, 1, 2].map(i => Math.min(255, Math.round(S.data[o + i] + add[i]))).join(',')})`;
    if (a.color !== col) { a.color = col; mot[a.id].css = ''; }
  }
  apply(performance.now());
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
    if (!MOBILE.glow) { if (m.glow) { m.glow = ''; m.css = ''; } continue; }   // every frame: lights fade in and out with --light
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
const cssCurve = (fn, fallback, n = 40) => {
  const pts = Array.from({ length: n + 1 }, (_, i) => fn(i / n).toFixed(4)).join(', ');
  return CSS.supports('transition-timing-function', `linear(${pts})`) ? `linear(${pts})` : fallback;
};
const EASE_CSS = cssCurve(ease, 'cubic-bezier(0.05, 0.7, 0.1, 1)');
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
  if (!isHover(e) || trans) return;
  if (e.target === roundEl) { closeMaps(); hideTip(); setActive('round'); return; }
  const id = frameOf(e.target);
  if (id) setActive(id);
  const stats = e.target.closest('.stats.has-maps');
  if (stats) openMaps(stats); else closeMaps();
  const team = e.target.closest('[data-team]');
  if (team && id) scheduleTip(team);
  else if (!team) hideTip();
});
page.addEventListener('pointerout', e => {
  if (!isHover(e) || trans) return;
  if (e.target.closest('[data-team]') && !e.relatedTarget?.closest?.('[data-team]')) hideTip();
  if (!frameOf(e.relatedTarget) && e.relatedTarget !== roundEl) { closeMaps(); setActive(null); }
});

// Touch: tap a frame to scale it, tap a logo inside the active frame for its name, tap elsewhere to close.
page.addEventListener('click', e => {
  if (e.target.closest('.stage-nav')) return;
  if (canHover.matches && e.pointerType !== 'touch' && e.pointerType !== 'pen') return;
  if (trans) return;
  if (e.target === roundEl) { setActive(active === 'round' ? null : 'round'); return; }
  const id = frameOf(e.target);
  if (!id) { setActive(null); return; }
  if (!activeIds.has(id)) { setActive(id); return; }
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


/* ---------------------------------------------------------------- stage transitions
   Out: "STAGE N" slides away; column by column (left to right) logos shrink into their placeholders, scores
   fade to "vs" and the neon shrinks to nothing. Meanwhile the new stage's scores and logos load.
   In (no sooner than ST.startAfter, and only once everything has arrived): column by column the new logos grow
   out of the placeholders, "vs" fades to 0:0 and counts up to each score, the lights come back on and the
   ROUND indicator slides to its new column. */
function expOut(t, k) { t = Math.min(Math.max(t, 0), 1); return k ? (1 - Math.exp(-k * t)) / (1 - Math.exp(-k)) : t; }
function expIn(t, k) { return 1 - expOut(1 - t, k); }
function expInOut(t, k) { t = Math.min(Math.max(t, 0), 1); return t < 0.5 ? expIn(t * 2, k) / 2 : 0.5 + expOut(t * 2 - 1, k) / 2; }
function backOut(t) { const s = ST.overshoot, u = t - 1; return 1 + (s + 1) * u * u * u + s * u * u; }
const LOGO_EASE = cssCurve(backOut, 'cubic-bezier(0.34, 1.56, 0.64, 1)', 60);
const lightEase = t => expOut(t, ST.lightsDecay);
const sleep = ms => new Promise(r => setTimeout(r, Math.max(0, ms)));
const PH_SCALE = 0.4;   // the placeholder is 40% of the logo box

let trans = null;           // the stage change in progress
let queuedStage = null;     // a stage asked for after the new one started filling in (runs next)
let counters = [];          // scores counting up
let docUnsub = null, followAdmin = true, store = null, index = null;

const logoCache = new Map();
function preload(url) {
  if (!url) return Promise.resolve();
  if (!logoCache.has(url)) logoCache.set(url, new Promise(res => {
    const img = new Image(); img.decoding = 'async';
    img.onload = () => (img.decode ? img.decode().catch(() => {}) : Promise.resolve()).then(res);
    img.onerror = res;
    img.src = url;
  }));
  return logoCache.get(url);
}
async function fetchStage(n) {
  const docId = stageDocId(major.id, n);
  let raw = await store.loadDoc(docId);
  if (!raw && index.legacy?.stage === n) raw = index.legacy.state;   // not yet migrated by the admin
  const st = normalizeStage(raw);
  await Promise.all(st.teams.map(t => preload(t.logo)));
  return { n, docId, state: st };
}
function watchDoc(docId) {
  docUnsub?.();
  docUnsub = store.subscribeDoc(docId, s => {
    const st = normalizeStage(s);
    if (trans) { trans.latest = st; return; }      // applied when the stage change finishes
    state = st; render(); updateGhosts(); requestRender();
  });
}
const stageHref = n => `?major=${encodeURIComponent(major.id)}&stage=${n}`;
const navPrev = $('stage-prev'), navNext = $('stage-next');
function updateNav() {
  navPrev.hidden = stageN <= 1; navNext.hidden = stageN >= 3;
  navPrev.href = stageHref(stageN - 1); navNext.href = stageHref(stageN + 1);
  positionHeader();
}

// how: 'push' (arrows: new history entry) | 'none' (back/forward, admin switch)
function requestStage(n, how = 'push') {
  n = Math.min(3, Math.max(1, n));
  if (how === 'push') { followAdmin = false; history.pushState(null, '', stageHref(n)); }
  if (trans) {
    if (!trans.inStarted) { if (n !== trans.target) { trans.target = n; trans.load = fetchStage(n); } }
    else queuedStage = n === trans.target ? null : n;
    return;
  }
  if (n === stageN) return;
  if (REDUCED) {
    fetchStage(n).then(d => { stageN = d.n; state = d.state; watchDoc(d.docId); updateNav(); render(); layout(); });
    return;
  }
  startTransition(n);
}

async function startTransition(n, { first = false } = {}) {
  const tr = trans = { target: n, load: first ? null : fetchStage(n), dir: n >= stageN ? 1 : -1, inStarted: false, first, latest: null };
  page.classList.add('transitioning');
  // Tapped-open frames and tooltips close at their normal speed first
  if (active || tipTarget || mapsOpen) { hideTip(); closeMaps(); setActive(null); await sleep(DURATION); }
  const t0 = tr.t0 = performance.now();
  if (!first) outPhase(tr, t0);
  startStageText(tr, t0);
  run();
  // Fill in no sooner than ST.startAfter, and only once the newest target's scores and logos are all in
  let data;
  try {
    if (first) data = await (tr.load = fetchStage(n));
    else {
      await sleep(t0 + ST.startAfter - performance.now());
      do { data = await tr.load; } while (data.n !== tr.target);
    }
  } catch (err) { console.warn(err); location.href = stageHref(tr.target); return; }
  tr.data = data;
  inPhase(tr, data);
}

function outPhase(tr, t0) {
  const now = performance.now();
  for (const f of FRAMES) {
    const el = els[f.id], delay = f.col * ST.columnDelay + (t0 - now);
    const opt = { duration: ST.content, delay, fill: 'forwards' };
    for (const img of el.querySelectorAll('[data-team] img'))
      img.animate([{ transform: 'scale(1)', opacity: 1 }, { transform: `scale(${PH_SCALE})`, opacity: 0 }], { ...opt, easing: LOGO_EASE });
    for (const ph of el.querySelectorAll('[data-team] > .ph')) ph.animate([{ opacity: 0 }, { opacity: 1 }], { ...opt, easing: 'linear' });
    for (const stats of el.querySelectorAll('.stats')) {
      const scores = stats.querySelectorAll(':scope > .score');
      if (!scores.length || !scores[0].textContent.trim()) continue;
      const vs = Object.assign(document.createElement('span'), { className: 'vs-x', textContent: 'vs' });
      stats.appendChild(vs);
      vs.animate([{ opacity: 0 }, { opacity: 1 }], { ...opt, easing: 'linear' });
      for (const sp of stats.querySelectorAll(':scope > .score, :scope > .sep')) sp.animate([{ opacity: 1 }, { opacity: 0 }], { ...opt, easing: 'linear' });
    }
    mot[f.id].light.set(0, t0, f.col * ST.columnDelay, ST.lights, lightEase);
  }
}

function inPhase(tr, data) {
  const now = performance.now();
  tr.inStarted = true; tr.inAt = now;
  const fromCol = roundCol, hadRound = !!roundEl.textContent;
  stageN = data.n;
  watchDoc(data.docId);
  setData(data.state);
  setHeader({ stageText: false });     // "STAGE N" belongs to the slide
  updateNav();
  // ROUND indicator: slides from the old column, swapping its text halfway
  if (hadRound && !tr.first) roundSlide = { from: fromCol, t0: now, swapped: roundEl.textContent === roundText };
  else { roundEl.textContent = roundText; roundSlide = null; }
  placeRound(now);
  for (let col = 0; col < COLS; col++) setTimeout(() => columnIn(tr, col), col * ST.columnDelay);
  const scoreTime = ST.scoreFade + ST.scoreCount + ST.scoreColor;
  const end = (COLS - 1) * ST.columnDelay + Math.max(ST.content, ST.lights, scoreTime);
  tr.endAt = now + Math.max(end, roundSlide ? ST.roundSlide : 0);
  run();
}

function columnIn(tr, col) {
  if (trans !== tr) return;
  const now = performance.now();
  const opt = { duration: ST.content, fill: 'backwards' };
  for (const f of FRAMES) {
    if (f.col !== col) continue;
    const el = els[f.id];
    const before = {};
    for (const sel of ['.bo', '.date', '.vertical-label']) before[sel] = el.querySelector(sel)?.innerHTML;
    el.innerHTML = frameHTML(f, bracket.frames[f.id]);
    for (const img of el.querySelectorAll('[data-team] img'))
      img.animate([{ transform: `scale(${PH_SCALE})`, opacity: 0 }, { transform: 'scale(1)', opacity: 1 }], { ...opt, easing: LOGO_EASE });
    for (const ph of el.querySelectorAll('[data-team] > .ph')) ph.animate([{ opacity: 1 }, { opacity: 0 }], { ...opt, easing: 'linear' });
    // Text that differs from the old stage (dates, "Best of", ADVANCED STAGE n) fades out and back in
    if (!tr.first) for (const [sel, old] of Object.entries(before)) {
      const n = el.querySelector(sel);
      if (!n || old === undefined || old === n.innerHTML) continue;
      const fresh = n.innerHTML;
      n.innerHTML = old;
      n.animate([{ opacity: 1 }, { opacity: 0 }], { duration: ST.content / 2, easing: 'linear' }).onfinish = () => {
        n.innerHTML = fresh;
        n.animate([{ opacity: 0 }, { opacity: 1 }], { duration: ST.content / 2, easing: 'linear' });
      };
    }
    for (const stats of el.querySelectorAll('.stats')) introScore(stats, now);
    if (lit.has(f.id)) mot[f.id].light.set(1, now, 0, ST.lights, lightEase);
  }
  updateGhosts();
  run();
}

// "vs" → 0:0 (fade), count up to the score, then fade the colours in. Widths are locked to the final scoreline.
function introScore(stats, now) {
  const [a, b] = stats.querySelectorAll(':scope > .score');
  const sep = stats.querySelector(':scope > .sep');
  if (!a || !b || !a.textContent.trim()) return;
  const A = Number(a.textContent), B = Number(b.textContent);
  if (!Number.isFinite(A) || !Number.isFinite(B)) return;
  const k = parseFloat(stats.closest('.frame').style.getPropertyValue('--k')) || L.dp;
  for (const sp of [a, b]) sp.style.minWidth = `calc(${(sp.getBoundingClientRect().width / k).toFixed(3)} * var(--u))`;
  a.style.textAlign = 'right'; b.style.textAlign = 'left';
  const cls = [a.className, b.className];
  a.className = b.className = 'score';
  a.textContent = b.textContent = '0';
  const vs = Object.assign(document.createElement('span'), { className: 'vs-x', textContent: 'vs' });
  stats.appendChild(vs);
  vs.animate([{ opacity: 1 }, { opacity: 0 }], { duration: ST.scoreFade, easing: 'linear', fill: 'forwards' }).onfinish = () => vs.remove();
  for (const sp of [a, sep, b]) sp.animate([{ opacity: 0 }, { opacity: 1 }], { duration: ST.scoreFade, easing: 'linear', fill: 'backwards' });
  counters.push({ a, b, A, B, cls, t0: now + ST.scoreFade, shown: 0 });
}
function stepCounters(now) {
  counters = counters.filter(c => {
    const p = (now - c.t0) / ST.scoreCount;
    if (p < 0) return true;
    const v = Math.round(expOut(p, ST.countDecay) * Math.max(c.A, c.B));
    if (v !== c.shown) { c.shown = v; c.a.textContent = Math.min(v, c.A); c.b.textContent = Math.min(v, c.B); }
    if (p < 1) return true;
    c.a.textContent = c.A; c.b.textContent = c.B;
    for (const [sp, cl] of [[c.a, c.cls[0]], [c.b, c.cls[1]]]) {
      if (cl === 'score') continue;
      sp.style.transition = `color ${ST.scoreColor}ms linear`;
      sp.className = cl;
    }
    return false;
  });
}

/* "STAGE N" slides inside a window with feathered (and, with WebGL glass, progressively blurred) edges */
const stageWin = document.createElement('span');
stageWin.className = 'stage-window'; stageWin.hidden = true; stageWin.setAttribute('aria-hidden', 'true');
$('h-stage').after(stageWin);
const LANES = CSS_GLASS || !ST.edgeBlur ? 1 : 5;
(function buildLanes() {
  const F = ST.feather, u = v => `calc(${v} * var(--u))`, ru = v => `calc(100% - ${v} * var(--u))`;
  stageWin.style.setProperty('--fw', F);
  const lanes = [];
  for (let i = 0; i < LANES; i++) {
    let mask = '';
    if (LANES > 1) {
      // Lane i is blurred by edgeBlur·i/(n−1) and owns the band around d = F·(1 − i/(n−1)) dp from each edge
      const step = F / (LANES - 1), d = F - i * step, blur = ST.edgeBlur * i / (LANES - 1);
      const stops = i === 0
        ? [`transparent ${u(d - step)}`, `#000 ${u(d)}`, `#000 ${ru(d)}`, `transparent ${ru(d - step)}`]
        : i === LANES - 1
          ? [`#000 0`, `transparent ${u(step)}`, `transparent ${ru(step)}`, `#000 100%`]
          : [`transparent ${u(d - step)}`, `#000 ${u(d)}`, `transparent ${u(d + step)}`, `transparent ${ru(d + step)}`, `#000 ${ru(d)}`, `transparent ${ru(d - step)}`];
      mask = `-webkit-mask-image:linear-gradient(to right, ${stops.join(',')});mask-image:linear-gradient(to right, ${stops.join(',')});filter:blur(${u(blur)})`;
    }
    lanes.push(`<span class="st-lane" style="${mask}"><span class="st st-old"></span><span class="st st-new"></span></span>`);
  }
  stageWin.innerHTML = lanes.join('');
})();
const stageText = $('h-stage');
const measureStage = text => {
  const m = Object.assign(document.createElement('span'), { textContent: text });
  m.style.cssText = 'position:absolute;visibility:hidden;white-space:nowrap';
  stageText.parentNode.appendChild(m);
  const w = m.getBoundingClientRect().width / L.dp;
  m.remove();
  return w;
};

function startStageText(tr, t0) {
  const old = tr.first ? '' : stageText.textContent;
  tr.text = { t0, old, oldW: old ? measureStage(old) : 0, fresh: null, newW: 0 };
  stageWin.querySelectorAll('.st-old').forEach(e => { e.textContent = old; });
  stageWin.querySelectorAll('.st-new').forEach(e => { e.textContent = ''; });
  if (tr.first) tr.text.t0 = t0 - ST.textOut;      // first load: the new text only slides in
  stageText.style.visibility = 'hidden';
  stageText.style.display = 'inline-block';
  stageText.style.width = `${tr.text.oldW * L.dp}px`;
  stageWin.hidden = false;
}
function stepStageText(tr, now) {
  const T = tr.text;
  if (!T || T.done) return;
  const F = ST.feather, t = now - T.t0;
  if (t >= ST.textOut && T.fresh === null) {
    // Custom stage text from the new stage if it has arrived; otherwise the automatic "STAGE N"
    const st = tr.data?.n === tr.target ? tr.data.state : null;
    T.fresh = (st ? headerFor(st, major, tr.target) : autoHeader(major, tr.target)).stage;
    T.newW = measureStage(T.fresh);
    stageWin.querySelectorAll('.st-new').forEach(e => { e.textContent = T.fresh; });
  }
  const winW = Math.max(T.oldW, T.newW) + 2 * F;
  stageWin.style.width = `${winW * L.dp}px`;
  const pOut = expIn(t / ST.textOut, ST.textDecay);
  const xOld = tr.dir > 0 ? -pOut * (F + T.oldW) : pOut * (winW - F);
  let xNew = 0, pIn = 0;
  if (T.fresh !== null) {
    pIn = expOut((t - ST.textOut) / ST.textIn, ST.textDecay);
    const x0 = tr.dir > 0 ? winW - F : -(F + T.newW);
    xNew = x0 * (1 - pIn);
  }
  stageWin.querySelectorAll('.st-old').forEach(e => { e.style.transform = `translateX(${(xOld * L.dp).toFixed(2)}px)`; e.style.opacity = t >= ST.textOut ? 0 : 1; });
  stageWin.querySelectorAll('.st-new').forEach(e => { e.style.transform = `translateX(${(xNew * L.dp).toFixed(2)}px)`; });
  // The arrows next to the text follow its width
  stageText.style.width = `${(T.oldW + (T.newW - T.oldW) * pIn) * L.dp}px`;
  if (t >= ST.textOut + ST.textIn && T.fresh !== null) {
    T.done = true;
    stageText.textContent = T.fresh;
    stageText.style.cssText = '';
    stageWin.hidden = true;
  }
}

function stepTransition(now) {
  stepCounters(now);
  const tr = trans;
  if (roundSlide) {
    const p = (now - roundSlide.t0) / ST.roundSlide;
    if (!roundSlide.swapped && p >= 0.5) { roundSlide.swapped = true; roundEl.textContent = roundText; }
    if (p >= 1) roundSlide = null;
    placeRound(now);
  }
  if (!tr) return;
  stepStageText(tr, now);
  if (tr.inStarted && now >= tr.endAt && (!tr.text || tr.text.done) && !counters.length && !roundSlide) finishTransition(tr);
}

function finishTransition(tr) {
  trans = null;
  if (tr.latest) { state = tr.latest; render(); }   // scores saved while it was changing
  else {
    // The DOM already holds the new stage; just tidy up after the animations
    setHeader();
    roundEl.textContent = roundText;
    for (const sp of page.querySelectorAll('.stats .score')) sp.style.transition = '';
    apply(performance.now());
  }
  page.classList.remove('transitioning');
  updateGhosts(); requestRender();
  if (queuedStage !== null) { const n = queuedStage; queuedStage = null; if (n !== stageN) startTransition(n); }
}

/* ---------------------------------------------------------------- boot */
// Which major / stage: ?major= overrides the page's <meta name="major">; ?stage= overrides the major's public stage.
const params = new URLSearchParams(location.search);
const majorId = params.get('major') || document.querySelector('meta[name="major"]')?.content || DEFAULT_MAJOR.id;
store = await createStore();
index = await loadIndex(store);
major = index.majors.find(m => m.id === majorId) || { ...DEFAULT_MAJOR, id: majorId };
followAdmin = !params.get('stage');
const stageFromURL = () => Number(new URLSearchParams(location.search).get('stage')) || major.activeStage || 1;
stageN = stageFromURL();
page.style.setProperty('--nav-ease', `${DURATION}ms ${EASE_CSS}`);
page.style.setProperty('--score-color-ms', `${ST.scoreColor}ms`);
updateNav();
for (const [a, d] of [[navPrev, -1], [navNext, 1]]) a.addEventListener('click', e => {
  if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;   // new tab / window: let the link work
  e.preventDefault();
  requestStage((trans ? trans.target : stageN) + d);
});
addEventListener('popstate', () => { followAdmin = !new URLSearchParams(location.search).get('stage'); requestStage(stageFromURL(), 'none'); });

if (REDUCED) {
  const d = await fetchStage(stageN);
  state = d.state; watchDoc(d.docId);
  render();
  layout();
} else {
  // Frames start empty (placeholders, lights off); the stage fills in once every logo has loaded
  setData(normalizeStage(null));
  setHeader({ stageText: false });
  for (const f of FRAMES) els[f.id].innerHTML = frameHTML(f, bracket.frames[f.id]);
  roundEl.textContent = '';
  layout();
  startTransition(stageN, { first: true });
}
// If the admin switches which stage this page shows, follow it (unless a stage was picked here or in the URL)
store.subscribeDoc('majors', idx => {
  const m = idx?.majors?.find(x => x.id === major.id);
  if (!m) return;
  major = { ...major, ...m };
  if (followAdmin && m.activeStage !== (trans ? trans.target : stageN)) requestStage(m.activeStage, 'none');
});
document.fonts?.ready.then(() => { updateGhosts(); buildTitle(); buildRoundMask(); requestRender(); });
