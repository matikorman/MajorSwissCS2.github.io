:root {
  --bg: #0b0f0c; --panel: rgba(184, 255, 197, 0.05); --line: rgba(255,255,255,.12);
  --text: #fff; --muted: rgba(255,255,255,.55); --win: #01dff9; --lose: #ff7466; --accent: #b8ffc5;
}
* { box-sizing: border-box; }
[hidden] { display: none !important; }
body {
  margin: 0; background: radial-gradient(1200px 700px at 10% 0%, #1d2410, transparent),
    radial-gradient(900px 600px at 100% 100%, #2a1312, transparent), var(--bg);
  background-attachment: fixed;
  color: var(--text); font-family: 'Jost', system-ui, sans-serif; font-size: 15px; padding-bottom: 96px;
}
h2, h3 { font-family: 'Fredoka', sans-serif; font-weight: 500; margin: 0; }
h2 { font-size: 22px; }
code { font-size: 13px; background: rgba(255,255,255,.08); padding: 1px 5px; border-radius: 6px; }
a { color: var(--accent); }

.topbar {
  position: sticky; top: 0; z-index: 10; display: flex; justify-content: space-between; align-items: center;
  padding: 14px 24px; background: rgba(10,14,11,.75); backdrop-filter: blur(14px); border-bottom: 1px solid var(--line);
}
.brand { font-family: 'Fredoka', sans-serif; font-size: 20px; display: flex; gap: 10px; align-items: center; }
.badge { font-family: 'Jost'; font-size: 12px; padding: 3px 10px; border-radius: 99px; background: rgba(255,255,255,.1); color: var(--muted); }
.badge.demo { background: rgba(255,116,102,.15); color: var(--lose); }
.badge.live { background: rgba(1,223,249,.12); color: var(--win); }
.topbar nav { display: flex; gap: 16px; align-items: center; }

.card {
  max-width: 1100px; margin: 24px auto; padding: 24px; border-radius: 32px;
  background: var(--panel); border: 1px solid var(--line);
  box-shadow: 0 0 40px rgba(255,255,255,.04) inset;
}
.card.narrow { max-width: 420px; }
.card-head { margin-bottom: 16px; }
.hint { color: var(--muted); margin: 6px 0 0; line-height: 1.45; }

label { display: flex; flex-direction: column; gap: 6px; color: var(--muted); font-size: 13px; }
input, select {
  font: inherit; color: var(--text); background: rgba(0,0,0,.35); border: 1px solid var(--line);
  border-radius: 12px; padding: 9px 12px; min-width: 0;
}
input:focus, select:focus { outline: 2px solid rgba(184,255,197,.5); outline-offset: 1px; }
button, .button {
  font: inherit; cursor: pointer; border: 0; border-radius: 999px; padding: 9px 18px;
  background: var(--accent); color: #0b0f0c; font-weight: 500; display: inline-flex; align-items: center; gap: 6px;
}
button.ghost, .button.ghost { background: rgba(255,255,255,.08); color: var(--text); }
button.danger, .button.danger { color: var(--lose); }
button:disabled { opacity: .5; cursor: default; }
.actions { display: flex; gap: 10px; flex-wrap: wrap; }
.actions.end { justify-content: flex-end; }
.row3 { display: grid; grid-template-columns: repeat(3, 1fr); gap: 16px; }
@media (max-width: 700px) { .row3 { grid-template-columns: 1fr; } }

#login-form { display: grid; gap: 14px; margin-top: 16px; }
.error { color: var(--lose); min-height: 1em; margin: 0; }

/* Teams */
.drop {
  display: grid; place-items: center; height: 96px; border: 1.5px dashed rgba(255,255,255,.25); border-radius: 24px;
  color: var(--muted); cursor: pointer; font-size: 15px; transition: background .2s, border-color .2s;
}
.drop.over { background: rgba(184,255,197,.08); border-color: var(--accent); }
.library { display: grid; grid-template-columns: repeat(auto-fill, minmax(250px, 1fr)); gap: 10px; margin-top: 16px; }
.team-card {
  display: grid; grid-template-columns: 44px 1fr auto auto; align-items: center; gap: 10px;
  padding: 8px 10px; border-radius: 18px; background: rgba(0,0,0,.25); border: 1px solid var(--line); cursor: grab;
}
.team-card img, .logo { width: 44px; height: 44px; object-fit: contain; display: block; }
.team-card .logo-btn { padding: 0; background: none; border-radius: 10px; }
.team-card input { width: 100%; padding: 6px 8px; border-radius: 8px; background: transparent; border-color: transparent; }
.team-card input:hover { border-color: var(--line); }
.team-card .x { background: none; color: var(--muted); padding: 4px 8px; font-size: 18px; }
.team-card .seed-tag:empty { display: none; }
.team-card .seed-tag { grid-column: 2 / 4; font-size: 12px; color: var(--accent); margin-top: -6px; padding-left: 9px; }
.empty-note { color: var(--muted); }

/* Seeds */
.seeds { display: grid; grid-template-columns: repeat(2, 1fr); gap: 8px 24px; }
@media (max-width: 760px) { .seeds { grid-template-columns: 1fr; } }
.seed-row { display: grid; grid-template-columns: 28px 36px 1fr; gap: 10px; align-items: center; padding: 4px; border-radius: 14px; }
.seed-row.over { background: rgba(184,255,197,.1); }
.seed-row .num { font-family: 'Fredoka'; color: var(--muted); text-align: right; }
.seed-row .logo { width: 36px; height: 36px; }

/* Matches */
.round { margin-top: 18px; }
.round h3 { font-size: 16px; color: var(--muted); margin-bottom: 10px; display: flex; gap: 10px; align-items: center; }
.round h3 .status { font-family: 'Jost'; font-size: 12px; padding: 2px 10px; border-radius: 99px; background: rgba(255,255,255,.08); }
.round h3 .status.done { color: var(--win); background: rgba(1,223,249,.1); }
.frames { display: grid; grid-template-columns: repeat(auto-fill, minmax(360px, 1fr)); gap: 14px; }
/* Matches: a wider card, three frames side by side on wide screens */
.card.wide { max-width: 1640px; }
@media (min-width: 1240px) { .card.wide .frames { grid-template-columns: repeat(3, minmax(0, 1fr)); } }
.fcard { border: 1px solid var(--line); border-radius: 24px; padding: 14px; background: rgba(0,0,0,.2); }
.fhead { display: flex; align-items: center; gap: 10px; margin-bottom: 10px; flex-wrap: wrap; }
.fhead .label { font-family: 'Fredoka'; font-size: 26px; color: rgba(255,255,255,.4); margin-right: auto; }
.seg { display: inline-flex; background: rgba(255,255,255,.06); border-radius: 99px; padding: 3px; }
.seg button { background: none; color: var(--muted); padding: 5px 12px; font-size: 13px; }
.seg button.on { background: rgba(255,255,255,.16); color: #fff; }
.fhead input[type=date] { padding: 5px 10px; font-size: 13px; color-scheme: dark; }
.pending { color: var(--muted); font-size: 14px; padding: 6px 2px; }

.match { border-top: 1px solid var(--line); padding: 10px 0 8px; }
.match:first-of-type { border-top: 0; }
.teams { display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; gap: 8px; }
.side { display: flex; align-items: center; gap: 8px; min-width: 0; }
.side.right { flex-direction: row-reverse; text-align: right; }
.side .logo { width: 32px; height: 32px; flex: none; }
.side .name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 14px; }
.side.win .name { color: var(--win); }
.side.lose .name { color: var(--lose); opacity: .85; }
.series { font-family: 'Fredoka'; font-size: 18px; min-width: 44px; text-align: center; color: var(--muted); }
.maps { display: grid; gap: 6px; margin-top: 8px; }
.map { display: grid; grid-template-columns: 1fr 62px 58px 14px 58px 1fr; align-items: center; gap: 4px; font-size: 13px; color: var(--muted); }
.map .mlabel { text-align: right; padding-right: 6px; }
.map input { text-align: center; padding: 6px 4px; }
.map input.mname { text-transform: lowercase; margin-right: 6px; }
.map input.win { color: var(--win); border-color: rgba(1,223,249,.45); }
.map input.lose { color: var(--lose); border-color: rgba(255,116,102,.35); }
.map .sep { text-align: center; }
.override-toggle { background: none; color: var(--muted); padding: 2px 0; font-size: 12px; text-decoration: underline; }
.override { display: grid; grid-template-columns: 1fr 1fr auto; gap: 6px; margin-top: 6px; }
.override select { padding: 5px 8px; font-size: 13px; }
.tag { font-size: 11px; color: var(--accent); }

.savebar {
  position: fixed; left: 50%; bottom: 20px; transform: translateX(-50%); z-index: 20;
  display: flex; gap: 12px; align-items: center; padding: 10px 10px 10px 22px; border-radius: 999px;
  background: rgba(20,26,21,.9); backdrop-filter: blur(16px); border: 1px solid var(--line);
  box-shadow: 0 10px 40px rgba(0,0,0,.5);
}
dialog {
  border: 1px solid var(--line); border-radius: 28px; background: #121812; color: var(--text); padding: 24px; max-width: 520px; width: calc(100% - 32px);
}
dialog::backdrop { background: rgba(0,0,0,.6); backdrop-filter: blur(3px); }
dialog ul { color: var(--muted); padding-left: 18px; max-height: 260px; overflow: auto; }
.toast {
  position: fixed; left: 50%; top: 76px; transform: translate(-50%, -20px); opacity: 0; transition: .3s cubic-bezier(.33,0,.66,1);
  background: rgba(20,26,21,.95); border: 1px solid var(--line); padding: 10px 18px; border-radius: 99px; z-index: 30; pointer-events: none;
}
.toast.show { opacity: 1; transform: translate(-50%, 0); }

/* ---------- Majors / stages tabs ---------- */
.tabs { max-width: 1100px; margin: 24px auto -8px; display: flex; gap: 8px; flex-wrap: wrap; padding: 0 4px; }
.tabs-stage { margin-top: 40px; }
.tab {
  background: rgba(255,255,255,.06); color: var(--muted); border: 1px solid var(--line);
  padding: 9px 18px; border-radius: 999px; font-weight: 500;
}
.tab.on { background: var(--accent); color: #0b0f0c; border-color: transparent; }
.tabs-major .tab { font-family: 'Fredoka', sans-serif; font-size: 16px; }
.tabs-stage .tab.on { background: rgba(184,255,197,.18); color: #fff; border-color: rgba(184,255,197,.5); }
.tab.add { border-style: dashed; }
.live-dot { display: inline-block; width: 7px; height: 7px; border-radius: 50%; background: var(--win); margin-left: 6px; vertical-align: middle; box-shadow: 0 0 8px var(--win); }
.major-row { align-items: end; }
.major-count { display: flex; flex-direction: column; gap: 2px; }
#major-count { font-family: 'Fredoka', sans-serif; font-size: 26px; }
#major-count.over { color: var(--lose); }

/* ---------- Team search + membership ---------- */
.toolbar { display: flex; gap: 12px; align-items: center; margin-bottom: 12px; flex-wrap: wrap; }
.toolbar input[type=search] { flex: 1 1 240px; }
.team-card { opacity: .55; }
.team-card.in { opacity: 1; border-color: rgba(184,255,197,.35); }
.pick { position: relative; cursor: pointer; flex-direction: row; }
.pick input { position: absolute; opacity: 0; }
.pick span { width: 22px; height: 22px; border-radius: 7px; border: 1.5px solid rgba(255,255,255,.35); display: grid; place-items: center; }
.pick input:checked + span { background: var(--accent); border-color: var(--accent); }
.pick input:checked + span::after { content: '✓'; color: #0b0f0c; font-size: 14px; font-weight: 700; }
.pick input:focus-visible + span { outline: 2px solid rgba(184,255,197,.6); outline-offset: 2px; }

/* ---------- Seed picker ---------- */
.seed-pick {
  width: 100%; justify-content: flex-start; background: rgba(0,0,0,.35); color: var(--text);
  border: 1px solid var(--line); border-radius: 12px; padding: 6px 12px; min-height: 46px; font-weight: 400;
}
.seed-pick img { width: 32px; height: 32px; object-fit: contain; }
.seed-pick .muted { color: var(--muted); }
.seed-row { grid-template-columns: 28px 1fr; }
.picker {
  position: absolute; z-index: 40; width: 320px; max-height: 420px; display: flex; flex-direction: column; gap: 8px;
  padding: 10px; border-radius: 20px; background: rgba(18,24,19,.97); border: 1px solid var(--line);
  box-shadow: 0 20px 60px rgba(0,0,0,.6); backdrop-filter: blur(16px);
}
.picker-list { overflow: auto; display: flex; flex-direction: column; gap: 2px; }
.pick-item {
  justify-content: flex-start; background: none; color: var(--text); border-radius: 12px; padding: 6px 10px; font-weight: 400; gap: 10px;
}
.pick-item:hover, .pick-item:focus-visible { background: rgba(255,255,255,.08); }
.pick-item img { width: 30px; height: 30px; object-fit: contain; }
.pick-item em { margin-left: auto; font-style: normal; font-size: 12px; color: var(--accent); }
