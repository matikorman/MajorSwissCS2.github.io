// WebGL "liquid glass" layer. All tunable values come from settings.js.
//  • Background, cover-fit to the page.
//  • Inside every frame: frost (mip-mapped multi-tap blur), edge refraction, chromatic dispersion, specular edge.
//  • Neon on lit frames, composited like stacked Photoshop layers, each effect in Vivid Light:
//    drop shadow → outer glow → 1px stroke, layer after layer, so neighbouring lights compound.
//  • Title text (white, Vivid Light at 90% fill).
//  • 20% dim everywhere except exempt rects; the scaled frame's own glow is composited after the dim.
import { GLOW, GLASS, TITLE, ARROWS } from './settings.js';

const MAX = 24, MAXEX = 12, MAXA = 20;
const f = n => Number(n).toFixed(5);

const VERT = `
attribute vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }
`;

const FRAG = (lod) => `
${lod ? '#extension GL_EXT_shader_texture_lod : enable' : ''}
precision highp float;
#define MAX ${MAX}
#define MAXEX ${MAXEX}
#define MAXA ${MAXA}
uniform vec2 uRes;
uniform float uDpr;
uniform vec2 uScroll;
uniform vec2 uPage;
uniform vec2 uImg;
uniform sampler2D uBg;
uniform int uCount;
uniform vec4 uRect[MAX];    // centre.xy, half-size.xy (viewport CSS px)
uniform vec4 uProp[MAX];    // radius px, unit (px per dp at this panel's scale), light 0..1 (glow size), scale progress 0..1
uniform int uExCount;
uniform vec4 uEx[MAXEX];
uniform float uExR[MAXEX];
uniform float uExG[MAXEX];  // brightness of each exempt rect (1 = undimmed)
uniform float uDim;
uniform sampler2D uTitle;
uniform vec4 uTitleRect;
uniform sampler2D uText2;   // second vivid-light text layer (round indicator)
uniform vec4 uText2Rect;
uniform vec2 uText2Mix;     // fill, opacity
uniform sampler2D uArrowTex; // up-arrow alpha shape
uniform int uArrowCount;
uniform vec4 uArrow[MAXA];  // centre.xy (viewport px), size px, direction (0 = up, 1 = down)
uniform vec3 uArrowCol[2];  // up, down colours (added to what's underneath: plus-lighter)

const vec3 GLOW_C = vec3(${GLOW.color.map(f).join(',')});

float coverScale() { return max(uPage.x / uImg.x, uPage.y / uImg.y); }
vec2 bgUV(vec2 viewportPx) {
  vec2 p = viewportPx + uScroll;
  vec2 size = uImg * coverScale();
  return clamp((p - (uPage - size) * 0.5) / size, 0.001, 0.999);
}
vec3 bgAt(vec2 viewportPx, float lod) {
  ${lod ? 'return texture2DLodEXT(uBg, bgUV(viewportPx), lod).rgb;' : 'return texture2D(uBg, bgUV(viewportPx), lod).rgb;'}
}
float baseLod() { return log2(max(2048.0 / (uImg.x * coverScale()), 1e-3)); }

float sdRound(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}
// erf approximation (max error ~1e-4)
float erfA(float x) { float x2 = x * x; float a = 0.147;
  return sign(x) * sqrt(1.0 - exp(-x2 * (1.2732395 + a * x2) / (1.0 + a * x2))); }
// Coverage of a 1px line at distance d (px) after a gaussian blur of sigma px
float lineCoverage(float d, float sigma) {
  if (sigma < 0.05) return 1.0 - smoothstep(0.5, 1.5, abs(d));
  float k = 1.0 / (sigma * 1.4142136);
  return 0.5 * (erfA((d + 0.5) * k) - erfA((d - 0.5) * k));
}
vec3 vividLight(vec3 b, vec3 s) {
  vec3 burn = 1.0 - (1.0 - b) / max(2.0 * s, 1e-3);
  vec3 dodge = b / max(2.0 * (1.0 - s), 1e-3);
  return clamp(mix(burn, dodge, step(0.5, s)), 0.0, 1.0);
}
// Photoshop fill opacity on Vivid Light pulls the blend colour toward neutral grey
vec3 vividFill(vec3 b, vec3 c, float fill) { return vividLight(b, mix(vec3(0.5), c, fill)); }
// Composite one layer. Opacity above 1 overdrives the layer (extrapolates past it), so the
// result is clamped to 0..1: otherwise an overdriven pixel lands outside the colour range and
// the next glow on top of it (overlapping frames) dodges or burns it into wrong colours.
vec3 layer(vec3 b, vec3 v, float a) { return clamp(mix(b, v, a), 0.0, 1.0); }

// One lit frame's neon, composited onto col like a Photoshop layer stack
vec3 neon(vec3 col, vec2 p, vec4 r, vec4 pr) {
  float d = sdRound(p - r.xy, r.zw, pr.x);
  float dd = abs(d) / pr.y;                         // dp from the outline, either side
  float prog = pr.w;
  float light = pr.z;                               // 1 = full neon; shrinks every effect's size to 0 as it goes off
  float fade = clamp(light * 4.0, 0.0, 1.0);        // the last sliver of size also loses its strength
  // Drop shadow: solid for size*spread, then exponential decay b + (a - b) * exp(-decay * x),
  // a = 1, b = 0, x = distance past the spread as a fraction of the remaining size (0..1)
  float sSize = max(${f(GLOW.shadowSize)} * light, 1e-3);
  float sSpread = sSize * mix(${f(GLOW.shadowSpreadRest)}, ${f(GLOW.shadowSpreadScaled)}, prog);
  float sx = max(dd - sSpread, 0.0) / max(sSize - sSpread, 1e-3);
  float ds = sx >= 1.0 ? 0.0 : exp(-${f(GLOW.shadowDecay)} * sx);
  col = layer(col, vividFill(col, GLOW_C, ${f(GLOW.shadowFill)}), ds * ${f(GLOW.shadowOpacity)} * fade);
  // Outer glow: solid for size*spread, then linear to size (a smaller spread at rest keeps it soft)
  float gSize = max(${f(GLOW.outerSize)} * light, 1e-3);
  float gSpread = gSize * mix(${f(GLOW.outerSpreadRest)}, ${f(GLOW.outerSpreadScaled)}, prog);
  float og = 1.0 - clamp((dd - gSpread) / max(gSize - gSpread, 1e-3), 0.0, 1.0);
  col = layer(col, vividFill(col, GLOW_C, ${f(GLOW.outerFill)}), og * ${f(GLOW.outerOpacity)} * fade);
  // 1px stroke, gaussian-blurred by GLOW.strokeBlur dp
  float st = lineCoverage(d, ${f(GLOW.strokeBlur)} * pr.y);
  col = layer(col, vividFill(col, GLOW_C, ${f(GLOW.strokeFill)}), st * ${f(GLOW.strokeOpacity)} * light);
  return col;
}

void main() {
  vec2 p = vec2(gl_FragCoord.x, uRes.y * uDpr - gl_FragCoord.y) / uDpr;
  float L0 = ${lod ? 'baseLod()' : '0.0'};

  int hit = -1; float hitD = 1e5;
  vec4 R = vec4(0.0); vec4 P = vec4(0.0);
  for (int i = 0; i < MAX; i++) {
    if (i >= uCount) break;
    float d = sdRound(p - uRect[i].xy, uRect[i].zw, uProp[i].x);
    if (d < 0.0) { hit = i; hitD = d; R = uRect[i]; P = uProp[i]; }
  }

  vec3 col;
  if (hit >= 0) {
    float u = P.y;
    float depth = -hitD / u;
    float t = clamp(1.0 - depth / ${f(GLASS.bevel)}, 0.0, 1.0);
    vec2 q = p - R.xy;
    vec2 e = vec2(0.75, 0.0);
    vec2 n = normalize(vec2(
      sdRound(q + e.xy, R.zw, P.x) - sdRound(q - e.xy, R.zw, P.x),
      sdRound(q + e.yx, R.zw, P.x) - sdRound(q - e.yx, R.zw, P.x)) + 1e-5);
    vec2 off = -n * t * t * ${f(GLASS.refraction)} * u;
    vec2 lens = -q * 0.035;
    float blurPx = ${f(GLASS.frost)} * u;
    float lod = L0 + log2(max(blurPx * 0.5, 1.0));
    vec3 acc = vec3(0.0);
    for (int k = 0; k < 9; k++) {
      float a = float(k) * 2.3998;
      vec2 o = vec2(cos(a), sin(a)) * blurPx * sqrt((float(k) + 0.5) / 9.0);
      vec2 sp = p + lens + o;
      acc += vec3(bgAt(sp + off * 1.15, lod).r, bgAt(sp + off, lod).g, bgAt(sp + off * 0.85, lod).b);
    }
    col = acc / 9.0 * ${f(GLASS.milk)} + 0.012;
    // Saturation of the frosted body: push each channel away from (or toward) the pixel's luminance
    float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
    col = clamp(mix(vec3(luma), col, ${f(GLASS.saturation ?? 1)}), 0.0, 1.0);
    col = mix(col, vec3(0.72, 1.0, 0.77), ${f(GLASS.tint)});
    vec2 Ld = normalize(vec2(-0.6, -0.8));
    col += pow(t, 3.0) * (0.55 * max(dot(n, Ld), 0.0) + 0.25 * max(dot(n, -Ld), 0.0)) * 0.22;
    // Unlit frames keep a faint rim
    col = mix(col, min(col * 1.8 + 0.05, 1.0), (1.0 - P.z) * (1.0 - smoothstep(0.0, 1.25, -hitD)) * 0.6);
  } else {
    col = bgAt(p, L0);
  }

  col = clamp(col, 0.0, 1.0);   // the specular edge can push past white

  // Neon of resting frames (dimmed with the page)
  for (int i = 0; i < MAX; i++) {
    if (i >= uCount) break;
    if (uProp[i].z > 0.001 && uProp[i].w < 0.001) col = neon(col, p, uRect[i], uProp[i]);
  }

  // Arrows: plus-lighter, so they brighten whatever is under them (glow included)
  for (int i = 0; i < MAXA; i++) {
    if (i >= uArrowCount) break;
    vec4 A = uArrow[i];
    vec2 uv = (p - A.xy) / A.z + 0.5;
    if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) continue;
    if (A.w > 0.5) uv = vec2(uv.y, 1.0 - uv.x);           // down = up rotated 90° clockwise
    float a = texture2D(uArrowTex, uv).a;
    col = min(col + (A.w > 0.5 ? uArrowCol[1] : uArrowCol[0]) * a, 1.0);
  }

  // Title
  if (uTitleRect.z > 0.0) {
    vec2 tuv = (p + uScroll - uTitleRect.xy) / uTitleRect.zw;
    if (tuv.x >= 0.0 && tuv.y >= 0.0 && tuv.x <= 1.0 && tuv.y <= 1.0)
      col = layer(col, vividFill(col, vec3(1.0), ${f(TITLE.fill)}), texture2D(uTitle, tuv).a);
  }

  if (uText2Rect.z > 0.0) {
    vec2 tuv = (p + uScroll - uText2Rect.xy) / uText2Rect.zw;
    if (tuv.x >= 0.0 && tuv.y >= 0.0 && tuv.x <= 1.0 && tuv.y <= 1.0)
      col = layer(col, vividFill(col, vec3(1.0), uText2Mix.x), texture2D(uText2, tuv).a * uText2Mix.y);
  }

  // Dim, except exempt rects
  float fac = 1.0 - uDim;
  for (int i = 0; i < MAXEX; i++) {
    if (i >= uExCount) break;
    float c = 1.0 - smoothstep(-0.5, 0.5, sdRound(p - uEx[i].xy, uEx[i].zw, uExR[i]));
    fac = max(fac, mix(1.0 - uDim, uExG[i], c));
  }
  col = clamp(col * fac, 0.0, 1.0);

  // Neon of scaled (or returning) frames goes on top of the dim, so it can still reach full white
  for (int i = 0; i < MAX; i++) {
    if (i >= uCount) break;
    if (uProp[i].z > 0.001 && uProp[i].w >= 0.001) col = neon(col, p, uRect[i], uProp[i]);
  }
  gl_FragColor = vec4(col, 1.0);
}
`;

export function createGlass(canvas, imageUrl) {
  const gl = canvas.getContext('webgl', { antialias: false, premultipliedAlpha: false, alpha: false });
  if (!gl) return null;
  const lodExt = gl.getExtension('EXT_shader_texture_lod');
  const sh = (type, src) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  };
  const prog = gl.createProgram();
  try {
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FRAG(!!lodExt)));
  } catch (e) { console.warn('Glass shader failed, falling back', e); return null; }
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
  gl.useProgram(prog);

  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const aPos = gl.getAttribLocation(prog, 'aPos');
  gl.enableVertexAttribArray(aPos);
  gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

  const U = n => gl.getUniformLocation(prog, n);
  const u = { res: U('uRes'), dpr: U('uDpr'), scroll: U('uScroll'), page: U('uPage'), img: U('uImg'), bg: U('uBg'),
    count: U('uCount'), rect: U('uRect'), prop: U('uProp'), exCount: U('uExCount'), ex: U('uEx'), exR: U('uExR'), exG: U('uExG'),
    arrowTex: U('uArrowTex'), arrowCount: U('uArrowCount'), arrow: U('uArrow'), arrowCol: U('uArrowCol'),
    dim: U('uDim'), title: U('uTitle'), titleRect: U('uTitleRect'), text2: U('uText2'), text2Rect: U('uText2Rect'), text2Mix: U('uText2Mix') };

  const tex = gl.createTexture(), titleTex = gl.createTexture(), text2Tex = gl.createTexture();
  let titleRect = [0, 0, 0, 0], text2Rect = [0, 0, 0, 0], text2Mix = [0.9, 0.67];
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));
  const params = () => {
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  };
  params();
  let imgSize = [2560, 2560], onReady = null;
  const img = new Image();
  img.onload = () => {
    // Power-of-two copy so the GPU can build mipmaps for the frost blur
    const c = document.createElement('canvas'); c.width = c.height = 2048;
    const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(img, 0, 0, 2048, 2048);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    imgSize = [img.naturalWidth, img.naturalHeight];
    onReady && onReady(img);
  };
  img.src = imageUrl;

  // Arrow shape (Figma "Arrow up", 32×32) rasterised at 4× into an alpha texture
  const arrowTex = gl.createTexture();
  {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const x = c.getContext('2d'); x.scale(4, 4); x.fillStyle = '#fff';
    x.fill(new Path2D('M12 5 L17 0 L32 0 L32 15 L27 20 L27 5 Z M1 16 L6 11 L21 11 L21 26 L16 31 L16 16 Z'));
    gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, arrowTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c); params();
    gl.activeTexture(gl.TEXTURE0);
  }
  const rgb = s => (String(s).match(/\d+(\.\d+)?/g) || [0, 0, 0]).slice(0, 3).map(v => Number(v) / 255);
  const arrowCol = new Float32Array([...rgb(ARROWS.up), ...rgb(ARROWS.down)]);
  const arrowArr = new Float32Array(MAXA * 4);
  const rectArr = new Float32Array(MAX * 4), propArr = new Float32Array(MAX * 4);
  const exArr = new Float32Array(MAXEX * 4), exR = new Float32Array(MAXEX), exG = new Float32Array(MAXEX);
  return {
    set onReady(fn) { onReady = fn; },
    setTitle(c, rect) {
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, titleTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
      params();
      gl.activeTexture(gl.TEXTURE0);
      titleRect = rect;
    },
    setText2(c, rect, fill, opacity) {
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, text2Tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
      params();
      gl.activeTexture(gl.TEXTURE0);
      text2Rect = rect; text2Mix = [fill, opacity];
    },
    /** panels: [{cx,cy,hw,hh,r,unit,lit (0..1),prog}] viewport px, bottom-most first; exempt: [{cx,cy,hw,hh,r}] */
    render({ panels, exempt = [], arrows = [], scrollX, scrollY, pageW, pageH, dim }) {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      // Size from the canvas's own box (the layout viewport), not window.innerWidth/innerHeight:
      // on phones those follow the URL bar and pinch-zoom, which made the glass drift away from the DOM.
      const w = canvas.clientWidth, h = canvas.clientHeight;
      const W = Math.round(w * dpr), H = Math.round(h * dpr);
      if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
      gl.viewport(0, 0, W, H);
      const reach = p => (GLOW.shadowSize + 20) * p.unit;
      const list = panels.filter(p => p.cx + p.hw + reach(p) > 0 && p.cx - p.hw - reach(p) < w).slice(-MAX);
      list.forEach((p, i) => { rectArr.set([p.cx, p.cy, p.hw, p.hh], i * 4); propArr.set([p.r, p.unit, p.lit || 0, p.prog || 0], i * 4); });
      const ex = exempt.slice(0, MAXEX);
      ex.forEach((p, i) => { exArr.set([p.cx, p.cy, p.hw, p.hh], i * 4); exR[i] = p.r; exG[i] = p.gain ?? 1; });
      gl.uniform2f(u.res, w, h); gl.uniform1f(u.dpr, dpr);
      gl.uniform2f(u.scroll, scrollX, scrollY); gl.uniform2f(u.page, pageW, pageH);
      gl.uniform2f(u.img, imgSize[0], imgSize[1]); gl.uniform1i(u.bg, 0);
      gl.uniform1i(u.count, list.length);
      gl.uniform4fv(u.rect, rectArr); gl.uniform4fv(u.prop, propArr);
      gl.uniform1i(u.exCount, ex.length); gl.uniform4fv(u.ex, exArr); gl.uniform1fv(u.exR, exR); gl.uniform1fv(u.exG, exG);
      gl.uniform1f(u.dim, dim);
      const al = arrows.slice(0, MAXA);
      al.forEach((a, i) => arrowArr.set([a.cx, a.cy, a.size, a.down ? 1 : 0], i * 4));
      gl.uniform1i(u.arrowTex, 3); gl.uniform1i(u.arrowCount, al.length);
      gl.uniform4fv(u.arrow, arrowArr); gl.uniform3fv(u.arrowCol, arrowCol);
      gl.uniform1i(u.title, 1); gl.uniform4f(u.titleRect, ...titleRect);
      gl.uniform1i(u.text2, 2); gl.uniform4f(u.text2Rect, ...text2Rect); gl.uniform2f(u.text2Mix, ...text2Mix);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    },
  };
}
