export const LAYOUT = {
  designHeight: 1753,     // Figma frame height (minimum); the page grows taller if the round indicator needs room under the lowest frame. 1 dp = viewport height / page height
  gapMax: 64,             // dp between columns on wide screens
  gapMin: 40,             // dp between columns before the page starts to scroll sideways
  gapRate: 1 / 3,         // gaps close at this fraction of the rate the viewport narrows
  marginMin: 32,          // dp side margin at the narrowest
  edge: 32,               // dp a scaled frame keeps clear of the viewport edges (edge resistance)
};

export const MOTION = {
  scale: 1.5,             // hover / tap scale
  duration: 500,          // ms, every scale / push / dim animation
  easeK: 10.5,            // exponential ease-out steepness (10.5 ≈ 96% of the change in the first 150 ms)
  pushMax: 24,            // dp a neighbour is pushed when it is close
  pushNear: 200,          // dp: at or below this distance the push is pushMax
  pushFar: 550,           // dp: at or beyond this distance the push is 0 (linear in between)
  delayNear: 50,         // ms translation delay for close neighbours
  delayFar: 100,          // ms translation delay at pushFar
  dim: 0.15,               // black multiply over everything except the scaled frame (0.2 = 20%)
};

export const TOOLTIP = {
  delay: 1300,            // ms of hovering a logo before the tooltip appears
  fade: 200,               // ms fade in / out
  logoFadeDelay: 50,      // ms before the hovered logo underneath starts fading out (avoids a blurred double)
  logoFade: 200,           // ms fade-out of that logo
  highlight: 1.4,        // brightness of every match involving the hovered team (1 = just undimmed)
  blur: 3.5,              // dp backdrop blur (Figma "Sample Tooltip")
};

export const GLOW = {
  // Photoshop-style neon on "lit" frames (current round + occupied Advanced/Eliminated).
  // Every part uses Vivid Light; these effects radiate from the 1px outline both outward and inward.
  color: [1.0, 1.0, 1.0],     // light colour (white keeps the background's hue: green / yellow / orange)
  // Vivid Light strength per effect, as Photoshop layer fill (1 = blow out completely, 0.5 = no effect)
  strokeFill: 0.1,
  outerFill: 0.5,
  shadowFill: 0.4,
  strokeOpacity: 0.5,         // the 1px outline
  strokeBlur: 1,            // dp gaussian blur of the 1px outline (0 = crisp)
  outerSize: 16,              // dp
  outerSpreadRest: 0.0,       // spread at resting size (0..1)
  outerSpreadScaled: 0.0,     // spread when scaled up
  outerOpacity: 4,
  shadowSize: 600,            // dp (drop shadow, exponential falloff)
  shadowDecay: 3,            // exponential decay rate: b + (a - b) * exp(-decay * d), d = distance past the spread ÷ (size − spread)
  shadowSpreadRest: 0.3,
  shadowSpreadScaled: 0.36,
  shadowOpacity: 0.6,
};

export const GLASS = {
  frost: 8,              // dp blur radius of the frosted glass
  refraction: 26,         // dp edge bending
  bevel: 22,              // dp width of the refracting / specular edge
  milk: 0.6,             // brightness of the frosted body (1 = none)
  tint: 0.05,             // Figma fill rgba(184,255,197,0.05)
  saturation: 1.6,        // colour of the frosted body (1 = as blurred, 0 = grey, 2 = twice as vivid)
  liftBlur: 2,            // dp CSS blur a scaled frame applies to the frames it overlaps
};

// Cheaper glass for phones/tablets: no WebGL. Frosted panels use a pre-blurred copy of the background
// (one small image, positioned per frame), lit frames get CSS neon tinted by the background behind them.
export const MOBILE = {
  mode: 'auto',           // 'auto' = cheap glass on mobile devices, 'cheap' = always, 'full' = always WebGL
                          // (test either look on any device with ?glass=cheap or ?glass=full in the address)
  frost: 28,              // dp blur radius of the frosted panels
  brightness: 1.2,        // frosted panel brightness (1 = background as is)
  saturation: 1.25,       // frosted panel saturation (1 = as is)
  tint: 0.05,             // Figma tint rgba(184,255,197,…)
  stroke: 0.22,           // 1px outline opacity on unlit frames
  glow: true,             // neon on lit frames
  glowStrength: 2,        // 0..2
  liftBlur: false,        // blur what's under a scaled-up frame (nicer overlap, costs GPU time)
  dim: 0.15,               // black overlay behind the scaled frame
  titleColor: '#f0ff3c',  // title colour (the WebGL version blends it with Vivid Light)
};

// Round indicator under the current round's column ("ROUND 3" / "FINAL"). Hover it to scale that round's match frames.
export const ROUND = {
  groupGap: 24,           // dp between a round's frames while they're all scaled up
  fontSize: 45,           // dp
  letterSpacing: 0.06,    // em
  margin: 16,             // dp to the bottom of the page and to the lowest match frame above it
  opacity: 0.67,          // Vivid Light at this opacity (the cheap mobile glass uses colour-dodge)
  fill: 0.9,
};

// Stage navigation next to "STAGE X"
export const STAGE_NAV = {
  rest: 0.33,             // opacity at rest
  hover: 0.67,            // opacity on hover
  labelDrop: 8,           // dp the "Next Stage" label travels down as it appears
};

// Up/down arrows between columns: up → where the winners go, down → where the losers go
export const ARROWS = {
  size: 32,               // dp, never rescaled
  marginLeft: 20,         // dp from the frame on the left at the Figma gap (77dp) — optically centred
  marginRight: 25,        // dp to the frame on the right; both shrink to 0 as the gap closes to 32dp
  cornerClear: 48,        // dp kept between an arrow's centre and the end of the edge it sits beside
  alignWithin: 64,        // dp: arrows in neighbouring gaps closer than this get lined up horizontally
  up: 'rgb(0, 89, 100)',  // Figma colours, drawn with plus-lighter
  down: 'rgb(99, 40, 34)',
};

export const TITLE = {
  fill: 0.9,              // title text: white, Vivid Light at this fill (0.9 → yellow over the dark green)
};

export const LABELS = {
  dodge: 4,             // big "0:0"-style labels: colour-dodge of the glass behind them
  litBoost: 4,            // extra brightness of that glass inside lit (neon) frames
};
