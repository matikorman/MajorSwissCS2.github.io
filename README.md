# Swiss Bracket Future — Stage 1

The PGL Major 2026 Singapore Stage 1 Swiss bracket, built from the Figma file *Swiss Bracket Future*. It's plain HTML, CSS and JavaScript with a WebGL liquid-glass shader, and there's no build step.

| Page | What it is |
|---|---|
| `index.html` | The public bracket. It updates live when scores are saved. |
| `admin.html` | The portal for teams, logos, seeds, scores, Bo1/Bo3, dates and page text. |

## Run it locally

```bash
cd swiss-bracket
python3 serve.py                 # no-cache server, so you always see the latest files
# open http://localhost:8080 and http://localhost:8080/admin.html
```

Use `serve.py` rather than `python3 -m http.server`, which lets the browser keep old copies of the scripts. Opening `index.html` by double-clicking it won't work either: browsers block JavaScript modules on `file://` pages.

With no Supabase keys the site runs in **demo mode**. It loads 16 sample teams with rounds 1–2 already played, and stores everything in your browser's localStorage. Edits you save in the admin page appear immediately in any open bracket tab in the same browser.

## Go live with Supabase (about 10 minutes)

1. Create a free project at supabase.com.
2. Open **SQL Editor**, paste in `supabase/schema.sql` and run it. This creates the `stages` and `teams` tables, row-level security (anyone can read, only signed-in users can write), realtime updates, and a public `logos` storage bucket.
3. Go to **Authentication → Users → Add user** and create your admin login (email and password). Then go to **Authentication → Providers → Email** and turn off "Allow new users to sign up", so nobody else can create an account.
4. Copy the **Project URL** and **anon public key** from **Project Settings → API** into `js/config.js`.
5. Deploy the folder to any static host (Netlify drop, Vercel, Cloudflare Pages, GitHub Pages).

## Majors and stages

The admin page has two rows of tabs:

- **Majors** (top): *PGL Singapore 2026* first, and **+ New major** for future ones.
- **Stage 1–3** (below the team list).

Each major has:

- a name, which builds the page title: "PGL Singapore 2026" + Stage 2 → *PGL MAJOR 2026 / SINGAPORE / STAGE 2*. Typing in **Page text** overrides this for a stage.
- the 32 teams taking part, ticked in the shared team list. **Search** filters the list, and **In this major / All teams** switches between that major's teams and every team in the library.
- the stage the public page shows (**Public page shows**). Its tab is marked with a dot.

Teams and logos live in one shared library, used by every major. Each stage has its own seeds and scores. The seed picker searches only the current major's teams.

**Public pages:**

- `singapore26.html` shows *PGL Singapore 2026*, named in its `<meta name="major" content="singapore-2026">` tag. It shows whichever stage is selected in the admin, unless the link adds `?stage=2`.
- For a future major, copy `singapore26.html` (for example to `cologne27.html`) and change that meta tag to the new major's id. The admin's "View bracket" link shows the id in the address bar, in `?major=`.

**Storage:** every document is a row in the `stages` table, so no database changes are needed:

- `majors` holds the list of majors;
- `<majorId>:stage-<n>` holds one stage.

The first time you open the admin, the old single bracket (`stage-1`) is copied into PGL Singapore 2026, under the stage number its header names ("STAGE 2" → Stage 2). The old row is left in place.

## How the bracket logic works (`js/swiss.js`)

- **Round 1 (0:0):** seeds 1 v 9, 2 v 10, … 8 v 16.
- **Round 2 (1:0, 0:1):** within each record group, ordered by initial seed, 1 v 8, 2 v 7, 3 v 6, 4 v 5.
- **Round 3 onwards:** teams in each record group are ranked by Buchholz score (the sum of each past opponent's wins minus losses), with initial seed as the tiebreaker. Groups of 6 are paired using Valve's priority table: the first row with no rematches wins. Groups of 4 and 8 use the highest seed against the lowest seed it hasn't played yet, backtracking if needed. For 4 teams this gives the same result as Valve's table.
- A round is drawn only when every match in the previous round has a winner.
- The winner is the higher score. Bo3 series are decided by maps, first to 2. Winning scores show in `#01dff9` and losing scores in `#ff7466`. The separator is `vs` before a match, `:` for Bo1 round scores and `-` for Bo3 series scores.
- 3 wins puts a team in Advanced 3:0, 3:1 or 3:2. 3 losses puts it in Eliminated 0:3, 1:3 or 2:3. Teams inside those frames are ordered by seed.
- Defaults are Bo3 for advancement and elimination matches (2:0, 0:2, 2:1, 1:2, 2:2) and Bo1 for everything else. Each frame can be switched in the admin page.
- **Editing an old score:** the save dialog lists the matchups that will be redrawn and the scores that will be cleared, and asks you to confirm.
- **Manual override:** "Change teams" under any match lets you set its pairing by hand. "Auto" goes back to the computed pairing.

Run the tests with `node tests/swiss.test.mjs`. They play 3,000 random stages and check that there are no rematches, the frame sizes are right, Buchholz is calculated correctly, and edited scores are cleaned up.

## Automating results later

The whole stage is one JSON document in `stages.state`:

```jsonc
{
  "teams":   [{ "id": "...", "name": "Team Vitality", "logo": "https://...", "seed": 1 }],
  "frames":  { "0-0": { "bestOf": 1, "date": "2026-11-20" }, ... },
  "results": { "0-0|<leftTeamId>|<rightTeamId>": { "maps": [[13, 10]] } },
  "overrides": {},
  "header":  { "line1": "PGL MAJOR 2026", "line2": "SINGAPORE", "stage": "STAGE 1" }
}
```

A script or Supabase Edge Function can load that document, call `setResultByTeams(state, teamA, teamB, [[13, 9], [13, 11]])` from `js/swiss.js` (it finds the open match, whichever side each team is on), then write the document back. The public page picks up the change live.

## Where the tuning values live

Almost everything you can tune is in **`js/settings.js`**, grouped as:

- **`LAYOUT`:** page height in dp, column gaps (64 → 32 dp at 1/3 rate), minimum margin, the 32 dp edge margin for scaled frames.
- **`MOTION`:** scale (1.5), duration (500ms), easing steepness, push (16 dp at ≤200 dp, fading to 0 at 450 dp), delays (100–300ms), dim (20%).
- **`TOOLTIP`:** hover delay (1.5s), fade (50ms), backdrop blur.
- **`GLOW`:** the neon:
  - light colour;
  - Vivid Light fill for each effect;
  - stroke opacity;
  - outer glow: size, spread at rest and when scaled, opacity (70%);
  - drop shadow: size, spread at rest and when scaled, opacity (40%).
- **`GLASS`:** frost radius, refraction, bevel width, milkiness, tint, the blur a scaled frame applies to its neighbours.
- **`TITLE`:** the title's Vivid Light fill (90%).
- **`LABELS`:** brightness of the big "0:0" labels.

The rest is in CSS:

- **`css/bracket.css`:**
  - win/lose colours (`:root`);
  - every frame dimension, in dp (`calc(N * var(--u))`);
  - tooltip layout and colours (the `#tooltip` / `.tt-*` rules).
- **`js/swiss.js`:** Bo1/Bo3 defaults (`defaultBestOf`) and the frame positions (`FRAMES`).

## Front-end notes

- **Units:** every size is in dp, meaning Figma pixels. The whole page scales to the viewport height: 1 dp = viewport height ÷ 1753. Frames never use a CSS `scale()`. When a frame grows, it is laid out again at its real size, so text is re-rendered at the larger font size and logos are downsampled from their full-resolution files. Nothing is pixel-upscaled.
- **Columns:** the gap between columns is 64 dp when the screen is at least 2,240 dp wide. Below that it closes at 1/3 the rate the screen narrows, and the side margins take up the rest. It reaches 32 dp at 1,760 dp wide, and anything narrower scrolls sideways. On portrait phones it scrolls straight away.
- **Glass (`js/glass.js`):** the WebGL layer draws:
  - the background (`assets/bg.jpg`);
  - inside every frame, heavy frost (a blurred, multi-sample read of the background), edge refraction, colour fringing and a specular edge;
  - the dimming.
  
  A frame that is scaled up also gets a CSS `backdrop-filter`, so the logos and text of the frames it overlaps are frosted too.
- **Neon glow:** modelled on your Photoshop layer styles, all in Vivid Light: a 1px stroke, an outer glow (21 dp, 20% spread) and a drop shadow (220 dp, 36% spread, 40% opacity, linear falloff). Both effects spread out from the outline in both directions, outward and into the frame. It brightens the colours underneath, and glows from neighbouring frames add up. It lights the frames of the round being played and any Advanced/Eliminated frame that holds a team.
- **Title:** "PGL MAJOR 2026 / SINGAPORE" is drawn by the WebGL layer as white text in Vivid Light at 90% fill. Photoshop treats fill opacity in this blend mode as a blend colour of 95% grey, which is what turns the text yellow over the dark green background.
- **Motion:**
  - All motion lasts 500ms on an exponential ease-out: about 96% of the change happens in the first 150ms, followed by a long tail.
  - Each other frame moves directly away from the scaled frame's centre, along the line to its own nearest point. How far it moves depends on how far that nearest point is from the centre: 16 dp at 200 dp or closer, fading linearly to 0 at 450 dp. Its delay rises from 100ms to 300ms over the same range.
  - A frame that would grow past 32 dp from the edge of the screen slides back inward instead.
  - A target that hasn't changed never restarts a running animation, so moving the mouse inside a frame does nothing.
  - Everything except the active frame dims by 20% (multiply).
- **Tooltip:** follows the Figma *Sample Tooltip* (Inter, 248 × 96 dp at a 64 dp logo). It shows the team's record, its seed within its current record group, its difficulty (Buchholz) score, and each past opponent with their current record and what they add to that score. It appears after hovering a logo for 1.5s and fades in over 50ms. The bubble forms around the hovered logo itself (same image, size and position). If there's no room on the right, the name goes on the left. Every match and Advanced/Eliminated slot involving that team stays at full brightness while the tooltip is up. On touch screens, tap a frame and then tap a logo.
- **Logos:** PNG, WebP, SVG and AVIF are stored as uploaded. Only files over 1024px or 1.5MB are reduced, to 1024px lossless WebP.
- **Fonts:** Familjen Grotesk, Fredoka, Jost and Red Hat Display, self-hosted in `assets/fonts` (all SIL Open Font License).
