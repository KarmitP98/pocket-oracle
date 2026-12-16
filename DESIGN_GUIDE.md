# Pocket Oracle — Front-End Design Guide

> **This is the single source of truth for the Pocket Oracle (`usage-panel`) UI.**
> Every agent and human touching the front end MUST follow it. See the hard-gate
> rules in `CLAUDE.md` (section "Front-end design — HARD GATE"). A live visual
> reference of everything below lives in [`design-showcase.html`](design-showcase.html)
> — open it in a browser to see the real tokens rendered.

The UI lives in [`public/`](public/): markup in `public/index.html`, styles in `public/css/`
(one file per screen or concern), behavior in `public/js/` (one file per concern, plain
`<script src>` loaded in order, `main.js` last). No framework, no build, no npm, ES5-style JS.
The one exception page is the read-only landscape laptop dashboard (§6.14): `public/dashboard.html`,
`public/css/dashboard.css`, `public/js/dashboard.js`, served at `/dashboard`.
This guide exists so that stays coherent as it grows.

---

## 1. Design DNA — the one-sentence brief

> A glanceable, **dark OLED dashboard** for an old phone propped beside a laptop:
> deep-black background, **glass cards** that float on it, metrics rendered as
> **glowing gradient numbers and rings**, each metric owning one **accent color**,
> everything sized in **`vmin`** so it scales to any phone, portrait only (the single
> exception is the read-only landscape laptop dashboard, §2 item 3 / §6.14).

Legibility from across a desk beats density. Calm by default; only trouble
(hot usage, low battery, a waiting ask) is allowed to shout.

---

## 2. Non-negotiable constraints

These come from the project and override any design preference.

1. **Zero npm dependencies.** No fonts, icons, CSS or JS from a CDN or package.
   Inline SVG only for icons. System fonts only.
2. **Static files, no build.** CSS lives in `public/css/*.css`, JS in `public/js/*.js`,
   linked from `public/index.html` with plain `<link>` / `<script src>` (no ES modules,
   so `file://` demo keeps working). Link order is the cascade order; keep it. JS files
   only declare functions and state; DOM wiring and start-up run from `main.js`, loaded
   last. Nothing is fetched from outside `public/`.
3. **Portrait only, one scoped exception.** The phone UI (`public/index.html`) is portrait
   only; landscape shows the rotate-me overlay. Never design a landscape phone layout.
   The single exception is the read-only laptop dashboard `public/dashboard.html`
   (§6.14), which is landscape and must: size in `vmin` (in landscape `1vmin` = 1% of
   viewport **height**, so type and gaps are sized smaller than on the phone); use only
   existing tokens/components (`.card`, `.num`, `.ring`, `.track`, accent families,
   status colors); honour `?demo=1` and `prefers-reduced-motion`; and fit with no
   scrolling at 1366x768 and 1920x1080.
4. **`vmin` is the unit.** In portrait `1vmin` = 1% of screen width. Use it for
   every size — padding, font-size, gaps, radii, strokes. Pixels are allowed ONLY
   for hairline borders (`1px`) and `99px` pill radii.
5. **Demo mode must keep working.** `public/index.html?demo=1` renders with fake data and
   no server. Never make the UI hard-depend on a live fetch to render.
6. **Respect `prefers-reduced-motion`.** All animation/transition is killed under
   it (global rule already exists). Do not add motion that bypasses that.
7. **Safe-area insets.** Outer padding already adds `env(safe-area-inset-*)`.
   Keep new full-screen chrome inside the safe area.

---

## 3. Color tokens

Colors are **hardcoded hex in the CSS** (no `:root` custom props for the palette —
the project predates them and stays consistent by convention). Use these exact
values. **Do not introduce a new color** without adding it here first.

### 3.1 Surface & background

| Token | Value | Use |
|---|---|---|
| App background | `#000` base, `radial-gradient(130% 80% at 20% 0%,#14141c 0%,#07070a 55%,#000 100%)` | `body` |
| Modal background | `radial-gradient(130% 80% at 20% 0%,#16161f 0%,#08080b 55%,#000 100%)` | full-screen `.modal` |
| Card fill | `linear-gradient(135deg,rgba(255,255,255,.055),rgba(255,255,255,.012) 60%)` | `.card` glass |
| Card fill (pressed) | `linear-gradient(135deg,rgba(255,255,255,.1),rgba(255,255,255,.03) 60%)` | `.tap:active` |
| Inset well | `#141418` / `#15151c` | track bg, ring back-circle |
| Button chrome | `linear-gradient(180deg,#26262e,#16161b)` | round volume buttons, modal close |

### 3.2 Borders

| Token | Value | Use |
|---|---|---|
| Card border | `#20202a` | default card edge (1px) |
| Control border | `#34343f` | buttons, toast, volume knobs |

### 3.3 Text

| Token | Value | Use |
|---|---|---|
| Primary text | `#ece9df` | headline numbers, titles, body |
| Warm primary | `#f2efe4` | buttons/cards with tap affordance |
| Secondary | `#b3b0a4` | labels, sublabels, AM/PM |
| Muted | `#8c897e` | captions, dates, hints, disabled |
| Faint | `#6c6a62` | chevrons, lowest-priority marks |

### 3.4 Metric accent families

Every metric owns a **3-stop accent + glow**, applied as local CSS vars
(`--c`, `--c1` light, `--c2` deep, `--glow`) on a wrapper class. Numbers and rings
read these vars, so a single class recolors the whole component. **Reuse one of
these families; do not invent a new accent hue.**

| Class | `--c` | `--c1` (light) | `--c2` (deep) | `--glow` | Owns |
|---|---|---|---|---|---|
| `.u5` | `#ff8a5c` | `#ffa273` | `#ff5c8a` | `rgba(255,110,100,.45)` | 5-hour usage, media, volume |
| `.u7` | `#4fb3ff` | `#6fd0ff` | `#5b7cff` | `rgba(90,150,255,.45)` | Weekly usage |
| `.lap` | `#5fcf80` | `#8ff0a8` | `#2fb36b` | `rgba(70,200,120,.4)` | Battery |
| `.cpu` | `#b98cff` | `#d2b0ff` | `#8a5cff` | `rgba(150,100,255,.4)` | CPU |
| `.mem` | `#4fd6d0` | `#8ff0ea` | `#2aa6c8` | `rgba(60,200,200,.4)` | Memory |
| `.crit` | — | `#ff9a9a` | `#ff3b3b` | `rgba(255,60,60,.6)` | Overlay on any metric in danger |

A new metric → pick the closest unused family, or add a new row here (new vars on a
new wrapper class) **before** using it.

### 3.5 Status & semantic colors

| Token | Value | Meaning |
|---|---|---|
| OK / live | `#3fb950` | healthy connection dot (`.dot.ok`, pulses) |
| Warn / stale | `#f5b942` | stale data, ETA warning, `.conn.warn` |
| Bad / error | `#ff5d5d` / `#ff6b6b` | dead connection, errors, mute icon |
| Hot | `#ff4d4d` / `#ff3b3b` | usage ≥ 90%, ring/fill/number go red + pulse |
| Focus ring | `#6fd0ff` | `:focus-visible` outline, question accent/chip |
| Allow | border `#2fbf71`, fill `#1f9d57` | permission "Yes" options |
| Deny | border `#e5484d`, fill `#c4343a` | permission "No" options |

---

## 4. Typography

- **Font stack:** `system-ui,"Segoe UI",Roboto,sans-serif`. Never add a web font.
- **Mono (code only):** `ui-monospace,Consolas,"Courier New",monospace` (permission
  command preview).
- **Weights:** `800` for hero numbers/titles, `700` for labels/clock, `500–600` for
  descriptions.
- **Numbers always use `font-variant-numeric:tabular-nums`** so they don't jitter as
  they change.
- **Labels are uppercase** with letter-spacing: `text-transform:uppercase;
  letter-spacing:.3–.45vmin;color:#b3b0a4;font-weight:700`.

### Type scale (vmin)

| Role | Size | Example |
|---|---|---|
| Idle hero clock | `25vmin` | `.bigclock` |
| Media now-playing number | `12vmin` | `.nowp .num` |
| Laptop tile number | `13vmin` | `.t .num` |
| Header clock | `12vmin` | `.clock` |
| Ring center / big % | `8.2–11.5vmin` | `.rn .num` |
| Section title (screen) | `5.5vmin` | `.mtitle` |
| Headline % number | `9vmin` | `.q b` |
| Question prompt | `5.6vmin` | `.qtext` |
| Option / button label | `5–6vmin` | `.sklabel` |
| Primary label | `4–4.6vmin` | `.label`, `.ititle` |
| Body / sub / caption | `3.4–4vmin` | `.sub`, `.q`, `.msub`, `.isub` |
| Chip / smallest | `3.2vmin` | `.qchip` |

Headline numbers use the **gradient-number** treatment (§6.1), not flat color.

---

## 5. Spacing, shape, elevation

- **Card radius:** `4vmin`. Small cards / code blocks: `3vmin`. Pills (tracks,
  sliders, toast): `99px` or `5vmin`.
- **Card padding:** `~3vmin 4.5vmin` for content rows; `2.4vmin 2.8vmin` for tiles.
- **Gaps:** view-level `2.4vmin`, within-card `1.6vmin`, tile grids `2.4vmin`.
- **Elevation (the glass look):** every `.card` combines
  - 1px `#20202a` border,
  - the diagonal translucent-white fill (§3.1),
  - `box-shadow:0 .8vmin 3vmin rgba(0,0,0,.55),inset 0 1px 0 rgba(255,255,255,.05)`
    — the outer drop lifts it off black, the inset top highlight is the "glass lip".
  Reuse the `.card` class; don't hand-roll a different shadow.

---

## 6. Core components (reuse, don't reinvent)

### 6.1 Gradient number — `.num`
The signature element. Vertical gradient (`--c1`→`--c2`) clipped to text, plus a
`drop-shadow` glow in `--glow`. Weight 800, tabular. Trailing unit goes in
`<small>` (`.42em`, dimmed). In danger, add `.hot` (red gradient + pulse).

### 6.2 Progress ring — `.ring`
SVG, `viewBox 0 0 100 100`, circle `r=44`, `stroke-width:10`, `stroke-linecap:round`,
rotated `-90deg`. Three stacked circles: back (`.rb #15151c`), projection ghost
(`.rj`, dashed-opacity), and foreground (`.rf`, gradient stroke). Driven by
`stroke-dasharray` against circumference `2π·44`. Built by `ringHTML(n)` in JS —
call that, don't rebuild the SVG by hand.

### 6.3 Linear bar — `.track` + `.fill`
Inset dark well with faint 25/50/75% tick gradient; `.fill` is the accent gradient
`(--c2→--c1)` with glow and an animated `shine` sweep. `.proj` is the striped
projection overlay. `.hot` recolors to red.

### 6.4 Glass button / tappable card
Anything interactive is a `.card` (or `.skillbtn`/`.qopt`) with `cursor:pointer`
and an `:active` state that brightens the fill. The media play/pause main button
(`.cb.main`) is filled with the accent gradient + glow to mark it primary. Add
`aria-label` to icon-only controls.

### 6.5 Toast — `.toast`
Bottom-center pill, `#1d1d25` + `#34343f` border, fades via `.on`. Use for
transient confirmations ("Mode pinned", "Sent to laptop").

### 6.6 Takeover view
Full-screen priority screens (`#vQuestion`, `#vCommit`) replace the dashboard when
something needs attention. They reuse header + card patterns. Follow the existing
grid-rows structure and the `.view.on` enter animation.

### 6.7 Provider pill — `.prov`
Compact tappable pill (`border-radius:99px`, `1px solid #34343f`, button chrome
`linear-gradient(180deg,#26262e,#16161b)`, `font-size:3.2vmin`, uppercase
`letter-spacing:.2vmin`, `#b3b0a4` text) placed in the Dev header to show and
cycle the active AI provider (`CLAUDE CODE` / `CODEX` / `ANTIGRAVITY`). When manually pinned,
add `.pinned` (`border-color:#6fd0ff;color:#6fd0ff`) using the existing focus/ask
accent token. Uses `-webkit-tap-highlight-color:transparent` and reverses the
button chrome gradient on `:active`.

### 6.8 Seek bar — `.seek` + `.sknob` + `.vb.sb`
The Media progress bar is interactive. `.seek` wraps the existing `.track`/`.fill` (§6.3),
adds the white `.sknob` (same look as the volume `.vknob`), and extends the touch area with
`2.4vmin` of vertical padding (cancelled by a negative margin so layout is unchanged). It is
`touch-action:none` and uses pointer events: drag or tap to scrub, the laptop is told once on
release (`POST /seek`). `.seek.drag` kills the fill's width transition so the bar follows the
finger. Two `.vb.sb` round buttons (`-10` / `+10`, `11vmin`) flank the centered elapsed time above the progress bar, with the "time left" caption centered beneath.
`role="slider"` + `aria-value*` on `.seek`, `aria-label` on the buttons. Hidden/disabled
(`.empty` / `.nopos`) when the source reports no length or no position.

### 6.9 Header navigation — `.hdr` + `.navchev` + `.navbtn.pin`
Shared across Dev, Media, and Idle (`min-height:18vmin`, `.card.hdr` glass bar). Left/right
`.navchev` buttons (`10vmin × 11vmin`, `border-radius:3vmin`, button chrome, `7.5vmin`
`‹` / `›`) step between screens; `.navbtn.pin` (`border-radius:99px`, `1px solid #34343f`,
button chrome, `3.2vmin` uppercase) pins the current screen (`#6fd0ff` border & text when
`.pinned`).

### 6.10 Skills pill — `.skpill`
Per-provider pill button in each Dev card header (`.uhd`): `border-radius:99px`,
`1px solid #34343f`, button chrome, `min-height:7.4vmin`, `padding:1.5vmin 3.4vmin`,
`font-size:3.8vmin`, `#6fd0ff` text, with a `::before` `inset:-1.6vmin` hit-area extension.
Hidden when that AI tool has 0 installed skills; tapping opens the `#mSkills` modal.

### 6.11 Action & back buttons — `.skillbtn` + `.skback`
Full-width glass action buttons used inside `#mSkills` (`#skActions`) and `#vCommit`
(`.cmfoot`): `.skillbtn` (`border-radius:4vmin`, `1px solid #20202a`, `.card` fill &
shadow, `.sklabel` `5.2vmin` `#f2efe4` + `.skdesc` `3.4vmin` `#8c897e`) and `.skback`
(`border-radius:3vmin`, `1px solid #20202a`, transparent fill, `4.4vmin` `#8c897e` — e.g.
`‹ Back to Skills`, `‹ Back to Dev`).

### 6.12 Circular volume ring — `.vring` + `.vknob` + `.vb`
Media screen volume control: `.vring` (`aspect-ratio:1/1`, `max-height:54vmin`,
`::before` `inset:-3vmin` touch extension) wraps an SVG ring (`viewBox 0 0 100 100`,
`r=41`, `stroke-width:18`, `.u5` gradient, `.rb #15151c`), a `9vmin` white `.vknob`, and
the `.vb` mute/unmute button centered inside (`56% × 56%`, `#ff6b6b` icon when muted).

### 6.13 Floating audio bar & device selector — `.avind` + `.avbtn` + `.avpop`
Segmented pill bar (`border-radius:99px`, `1px solid #34343f`, button chrome) anchored
top-right below the header with `#avSpk` (speaker) and `#avMic` (microphone) `.avbtn`
buttons (`3.1vmin` `#ece9df`):
- **Off (`!ctx.mic`)**: `.avbtn.off` shows the slashed mic icon in `#6c6a62` (Faint).
- **Muted (`ctx.vol.muted` / `ctx.micMuted`)**: `.avbtn.muted` colors the icon `#ff6b6b`; `#avSpk.muted` smoothly collapses `.avtxt` (`max-width:0; opacity:0`) into an icon-only button.
- **Live (`ctx.mic`)**: shows a pulsing `.dot.bad` (`#ff5d5d`) and the active input device name.
- **Device selector**: long-pressing (`450ms`) opens `#avDrop` / `.avpop` listing output/input `.avopt` buttons (`.avopt.on` uses `#6fd0ff` border & text).

### 6.14 Laptop dashboard page — `public/dashboard.html` (landscape exception)
Read-only, landscape, served at `/dashboard`; files `public/dashboard.html`,
`public/css/dashboard.css` (scoped to `body.dash`, linked after `base`/`header`/`usage`),
`public/js/dashboard.js`. Obeys §2 item 3: `vmin` only (1vmin = 1% of viewport height),
existing tokens only, no scroll at 1366x768 / 1920x1080, `?demo=1` + reduced-motion intact.
Structure (`#dash` grid, rows `auto / 1.25fr / 1fr`):

| Region | Contents | Classes |
|---|---|---|
| Top bar | title, clock + date, connection dot/status, foreground app | `.dtop` `.card.dbar` `.dtitle` `.dclk` `.ddate` `.dstat` `.dconn` `.dapp` |
| Asks banner (conditional, `hidden` unless an ask is pending) | provider + ask text + waiting count | `.card.crit.dask` `.dasklbl` `.dasktxt` |
| Usage row (3 cards) | Claude Code / Codex / Antigravity, each a 5-hour `.u5` + Weekly `.u7` `.ring` with sub-caption | `.dusage` `.dcard.ucard` `.dhd` `.dpair` `.dm` `.dlbl` `.dsub` |
| Vitals + media + dev row | Battery `.lap`, CPU `.cpu`, Memory `.mem` (`.num` + `.track`), Now playing `.u5`, Dev (branch, dirty/sync chips) | `.dlow` `.dcard` `.dnum` `.dtime` `.dmtitle` `.dchips` |

New classes are layout/size wrappers only: `.dcard` (a `.card` variant, `3vmin` radius,
`1.8vmin 2.2vmin` padding), `.chip` (small `99px` pill, `1px #34343f` border, `.warn` `#f5b942`
/ `.bad` `#ff6b6b`; hidden when empty). Rings, numbers, tracks and glass fill are the
existing §6.1–6.3 components. Type is smaller than the §4 phone scale because
landscape `vmin` is height-based (hero clock `5vmin`, ring number `4.2vmin`, labels
`1.4–1.8vmin`).

---

## 7. Motion

Subtle, purposeful, always killable by reduced-motion.

| Animation | Spec | Use |
|---|---|---|
| View enter | `pop .25s ease-out` (scale .985→1, fade) | screen switch |
| Ring / fill fill-in | `transition:stroke-dasharray/width .8s ease` | value changes |
| Shine sweep | `shine 4s ease-in-out infinite` | active `.fill` only (not paused) |
| Live dot beat | `beat 2.4s ease-in-out infinite` | healthy connection |
| Colon blink | `blink 2s steps(1) infinite` | clock separator |
| Hot pulse | `pulse 1.6s ease-in-out infinite` | number/fill in danger |
| Loading | `ld 1.2s ease-in-out infinite` (opacity) | awaiting first data |

Don't add spin/bounce/slide flourishes. Motion communicates **state**, not delight.

---

## 8. Accessibility & interaction

- Icon-only controls get `aria-label`. Sliders use `role="slider"` + `aria-value*`.
- Status regions use `role="status"`.
- `:focus-visible` shows a `#6fd0ff` outline — keep it; don't blanket-kill outlines.
- Touch targets are large (phone-at-arm's-length). Keep tap areas ≥ ~10vmin.
- `-webkit-tap-highlight-color:transparent` on custom buttons; feedback via `:active`.

---

## 9. Checklist before any front-end change

Copy this into your reasoning and satisfy every line:

- [ ] Read this guide and opened `design-showcase.html`.
- [ ] No new color / font / unit that isn't already a token in §3–§5.
- [ ] Reused an existing accent family (§3.4) or added a new documented row first.
- [ ] Reused `.card` / `.num` / `.ring` / `.track` / `.toast` rather than hand-rolling.
- [ ] Sized in `vmin` (px only for 1px borders / 99px pills).
- [ ] Portrait layout, or the landscape laptop dashboard exception (§2 item 3, no scroll at 1366x768 and 1920x1080); works in `?demo=1`.
- [ ] Any motion degrades under `prefers-reduced-motion`.
- [ ] Icon controls have `aria-label`; focus outline intact.
- [ ] New CSS/JS sits in the matching `public/css` / `public/js` file (or a new one linked in `index.html`); no build step, no external asset.
- [ ] Updated this guide **and** `design-showcase.html` if a token/pattern changed.
