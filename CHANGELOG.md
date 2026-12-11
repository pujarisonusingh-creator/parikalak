# Changelog

Every update to Parikalak PK-01: what changed, and why. The newest is at the top.

The version in `package.json` stayed at 1.0.0 until 1.3.0. Versions 1.1.0 to 1.2.1 were numbered afterwards so the history reads in order. Each entry names the commit that holds it.

For the reasoning behind bigger design and engineering choices, see [docs/DECISIONS.md](docs/DECISIONS.md).

---

## 1.5.0 — Real keyboard recordings, a tidier sound menu, GitHub Pages ready

*11 Dec 2026*

### Added
- **Three recorded sound packs** under a new **REAL RECORDINGS** heading in the sound menu, made from the keyboard recordings you supplied:

  | Pack | Made from | Character |
  | --- | --- | --- |
  | Satisfying | `yzaak-keyboard-sound-satisfying` | Deep mechanical |
  | Clack | `soundreality-keyboard-typing-sfx` | Bright, crisp typing |
  | Rapid | `virtualzero-keyboard-typing-fast` | A fast typist |

  Ten clean, separated keystrokes were cut from each recording and levelled to the same loudness. Each calculator key always uses the same keystroke, as on a real keyboard, with a slight random change in pitch and volume so repeats don't sound robotic. All three together add about 105 KB.
  - *Why:* requested ("add the given sounds too").
- `tools/make-key-samples.py` rebuilds the recorded packs from any typing recordings. It writes `src/keySamples.js`.
- **GitHub Pages publishing is back,** and it no longer fails. The workflow publishes the website only when Pages is switched on (Settings → Pages → Source: **GitHub Actions**); while it's off, that step is skipped with a note.
  - *Why:* the phone app needs the calculator online at a public web address, and GitHub Pages is the one-click option in an account you already have.

### Changed
- **Sound menu trimmed to your picks.** You chose 1 (Theme), 2 (Creamy), 3 (Thocky), 5 (Clicky) and 7 (Bubble), so **Marbly** and **Typewriter** were removed. Anyone who had one of those selected falls back to Theme. They can be restored from the 1.4.0 code if wanted.
- The menu now has two headings: **MADE IN CODE** and **REAL RECORDINGS**.

### Checked
- 34 automated tests pass. A new test checks that every recorded pack has its sound strip.
- Offline render of each recorded pack: every one of the 18 test key presses makes a sound, and the volume matches the other packs.
- The browser and the extension popup show the new menu, fully visible, with no errors.

---

## 1.4.0 — ASMR key sounds and roast-style errors

*11 Dec 2026 · commit `7c60a27`*

### Added
- **Key sound packs.** A new **sound** button in the footer, next to *orbit* and *explode*, opens a small menu with seven options:

  | Pack | What it sounds like |
  | --- | --- |
  | Theme (default) | Each theme's own sound, unchanged |
  | Creamy | Smooth, muted, "lubed" keys |
  | Thocky | A deep, woody thock |
  | Marbly | Poppy, glassy clacks, like marbles on stone |
  | Clicky | A crisp click, then a faint spring |
  | Typewriter | A vintage type-bar strike; **=** rings the bell and **AC** returns the carriage |
  | Bubble | Soft pops, like bubbles in water |

  Choosing a pack plays a short preview and switches sound on if it was muted. Your choice is remembered next time.
  - Only the key press and release sounds change. The **=** chord, the error buzz and every look and animation stay exactly as they were.
  - Every key has its own slightly different pitch, and each press varies a little, the way a real keyboard does. A small "desk and room" echo makes the sound feel close.
  - *Why:* requested: satisfying, ASMR-style keyboard sounds you can switch, with nothing else changing.
  - *Why synthesised instead of downloaded recordings:* recorded sound packs from the internet usually come with licence restrictions, add megabytes to download, and wouldn't work offline. These are generated in code, so they are free to use, instant, and work everywhere the calculator does.

### Changed
- **Errors now roast you, gently.** Each error picks a random one-liner, never the same one twice in a row, with the technical name still underneath in brackets. For example:
  - *Did you type that with your elbow?* (syntax error)
  - *Zero said no. Respect it.* (division by zero)
  - *Math said: not in my house* (domain error)
  - *Easy there, billionaire* (overflow)

  There are 21 lines in all. The full list is at the top of `src/KineticCalculator.jsx`, under `ERROR_ROASTS`.
  - *Why:* requested: funny instead of polite. The roasts are kept playful, not mean, so it stays fun to share.
- Long roast lines keep a little extra space from the screen edge.

### Checked
- 33 automated tests pass. New ones check that every error has roasts short enough for the screen, that a roast never repeats twice in a row, and that the sound pack list is right.
- In a real browser: the sound menu opens, works with the mouse and the keyboard (arrow keys, Esc), remembers the choice after a reload, fits on a phone and in the extension popup, and shows no errors.

---

## 1.3.0 — Friendly error messages, Cloudflare Pages hosting, project docs

*10 Dec 2026 · commit `5704f04`*

### Changed
- **Error messages read like a person wrote them.** The display used to show a shouted code such as `SYNTAX ERROR`. Now it shows a short line in the theme's text face, with the technical name underneath in small brackets:

  | Problem | Main line | Note underneath |
  | --- | --- | --- |
  | Expression can't be read | That doesn't add up | (syntax error) |
  | Divide by zero | Can't divide by nothing | (division by zero) |
  | Outside a function's range, e.g. `log 0`, `tan 90°` | Off the edge of the map | (domain error) |
  | Number too big, e.g. `171!` | Too vast to count | (overflow) |

  The shake, red flash, glitch and buzz are unchanged. Screen readers hear both parts.
  - *Why:* requested. A calculator styled as a design object should explain itself calmly, and keeping the technical term in brackets still tells people exactly what went wrong.
- **Website hosting moved from Render to Cloudflare Pages.** `render.yaml` is removed. `public/_headers` was added so the host always re-checks the page and the offline worker.
  - *Why:* Render's free address ends in `onrender.com`, which you didn't want on show. Cloudflare Pages gives `parikalak.pages.dev`, which has no host brand in it, is free with no bandwidth limit, rebuilds on every push, and allows a custom domain later.

### Added
- `CHANGELOG.md` (this file) and `docs/DECISIONS.md`, for a full record of the changes and the reasons behind them.
- README sections on sharing before the site is live, and on making changes without a terminal.
- A test that checks every error code has both a friendly line and a bracketed note (31 tests in all).

---

## 1.2.1 — Build check fixed; Render hosting

*10 Dec 2026 · commit `1579fb8`*

### Fixed
- **The red ✗ on GitHub.** The GitHub Pages deploy step failed with "Not Found", because GitHub Pages had never been switched on for the repository. Claude can't change that setting.
  - *Fix:* the workflow (renamed `build.yml`) now only tests and builds the website and the extension, and attaches the extension zip. It passes (green ✓).

### Added
- `render.yaml` (a Render Blueprint), `.node-version` (Node 22) and `engines` in `package.json`.
  - *Why:* Render was open in your browser, and a Blueprint deploys with one click. Replaced in 1.3.0.

---

## 1.2.0 — Installable app, Chrome extension, automated builds

*10 Dec 2026 · commit `9d70e0f`*

### Added
- **Installable web app (PWA).** This adds a web manifest, app icons (including maskable and Apple touch icons) and a service worker, so the calculator opens offline once visited. An **install** button appears in the footer whenever the browser offers installation.
  - *Why:* you asked for an "app". A PWA installs on Windows, macOS, Android and iOS from a single codebase, with no app-store account.
- **Chrome extension (Manifest V3).** Click the toolbar icon or press **Alt+Shift+K** to open a popup. The popup uses a `compact` layout that fits 440 × 600 with no scrolling, in both STD and SCI. **expand** opens the full-size calculator in a tab. The extension asks for no permissions.
- **App icon.** Aluminium body, black OLED and an orange `=` key, drawn as SVG and rendered at 16–512 px.
- **GitHub Actions workflow** that tests, builds and deploys to GitHub Pages on every push. It failed because Pages was off; fixed in 1.2.1.
- `npm run build:extension` builds the extension into `dist-extension/`.

### Changed
- Built files use relative paths (`base: './'`), so the site works at any address or sub-folder.

### Checked
- Offline: the page reloads and calculates (7 × 6 = 42) with the network off.
- Extension: loaded in Chromium, popup calculates (12 × 12 = 144), **expand** opens a tab, no console errors.

---

## 1.1.0 — A true 3D object

*10 Dec 2026 · commit `010fa6a`*

### Added
- **Solid body.** 16 stacked layers form the chassis's side walls, and a contact shadow sits on the floor beneath it. The history drawer slides out from behind the body.
- **Keycaps with real depth.** Each cap stands off the deck on four "skirt" layers and sinks into it when pressed.
- **Drag to orbit.** Drag the background to turn the device around. Double-click or press **orbit** to snap it back. The angle is limited so the face, and its buttons, always stay clickable.
- **Exploded view.** **explode** separates the device into labelled layers: 01 chassis, 02 key matrix, 03 OLED module, 04 control deck.
- The surface sheen moves as the device rotates.

### Fixed
- Turning the device too far (past about 90°) put the buttons on the far side, where they couldn't be clicked. The orbit is now clamped.
- In the exploded view the OLED covered the control deck. The layer depths were reordered.
- On phones, keys stay at least 58 px, which is thumb-sized. The page may scroll slightly instead.

---

## 1.0.0 — Kinetic & Procedural Calculator

*10 Dec 2026 · commit `00dfaba`*

### Added
- The whole calculator as one React file, `src/KineticCalculator.jsx`.
- **Three live-morphing themes:** TE-01 (aluminium, OLED, safety orange), Obsidian Glass (smoked glass, cursor-tracked rim light) and Cyber-Brutalist (acid lime, zero radius, hard shadows). Each has its own materials, springs and sounds.
- **Procedural sound** with the Web Audio API and no audio files: clicks, thocks, chords, arpeggios and error buzzes, plus a mute switch.
- **Mechanical keys:** a cap and a housing, press travel, a compressing shadow and a ripple. Physical keyboard presses animate the matching on-screen key.
- **Dual-line OLED:** a syntax-highlighted expression with ghost brackets, a live result preview, digits that roll in, and auto-shrink for long numbers.
- **"=" shockwave** (recoil, screen sweep, chord) and **error shake** (flash, glitch, buzz).
- **Paper-tape history:** tap a result to fly it back into the expression, or tap an expression to restore it.
- **Scientific mode:** the wing unfolds with trig, logs, roots, powers, factorial, π, e, DEG/RAD and HEX/OCT/BIN readouts.
- **Safe maths engine** with no `eval`, and float clean-up (`0.1 + 0.2` shows `0.3`).
- Vite + Tailwind project, 30 engine tests, and a single-file build.
