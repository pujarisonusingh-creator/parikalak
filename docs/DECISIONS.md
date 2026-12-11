# Design and engineering decisions

Why Parikalak PK-01 is built the way it is. Each note covers what was chosen, the reason, and what else was considered. The second half lists problems found while building it and how each was fixed.

The dated list of changes is in [CHANGELOG.md](../CHANGELOG.md).

---

## Product and design

### One file for the whole calculator
- **Chosen:** everything (maths engine, sound, themes, UI) lives in `src/KineticCalculator.jsx`.
- **Why:** the original brief asked for a single-file React artifact. One file can be dropped into any React + Tailwind project, published as a Claude artifact, or built into one self-contained HTML page.
- **Trade-off:** the file is long (about 2,900 lines). Numbered section headers at the top keep it navigable.

### Theme colours as animated inline styles, not Tailwind classes
- **Why:** switching themes should *morph* (colours, corners and shadows blending over about 0.6 s), not snap. Framer Motion can only animate values it controls, so theme tokens are passed as styles. Tailwind still handles layout and spacing.
- **Detail:** shadows only blend smoothly when every theme uses the same number of shadow layers, so all themes define four.

### A real 3D object rather than a flat card with a tilt
- **Chosen:** CSS 3D transforms. The body is 16 stacked layers, each key stands on 4 layers, and the OLED module sits on its own carrier.
- **Why:** you asked for a "3D dimension UI/UX". Stacked layers give real side walls that catch light as the device turns, while everything stays a normal clickable web page.
- **Considered:** WebGL / three.js. It was rejected because it would need a 3D model, would make keys and text much harder to keep crisp and accessible, and adds a large dependency.
- **Limits:** drag rotation is clamped (about −52° to 68° sideways, ±40° up and down), so the face never turns away and its buttons stay clickable.

### Error messages: from friendly (1.3.0) to roasts (1.4.0)
- **1.3.0:** an all-caps code like `SYNTAX ERROR` was replaced with one calm line, with the technical term underneath in brackets.
- **1.4.0:** the calm line became a random roast, for example *Did you type that with your elbow?*, because you wanted something funny. The bracketed technical term stays, so the message is still useful.
- **Why random:** one fixed joke gets stale after the second time. Several per error, never repeated back to back, keeps it surprising.
- **Tone:** playful, aimed at the mistake rather than the person, and nothing crude, so it's safe to demo or share.
- **Length:** at most 34 characters, so a line still reads comfortably on a phone. A test enforces this.

### Sound made in code, not audio files
- **Why:** the brief asked for zero audio files. Synthesis also lets each theme have its own character and react instantly, with nothing to download.
- **Detail:** nothing plays until the first click or key press, because browsers block audio before that, and nothing is created while muted.

### ASMR sound packs (1.4.0)
- **Chosen:** six synthesised packs (Creamy, Thocky, Marbly, Clicky, Typewriter, Bubble) next to the theme's own sound, picked from a footer menu.
- **Why synthesis, not recordings from the internet:** recorded packs (for example from keyboard-sound apps) are usually licensed for personal use only, would add several MB, and need downloading. Synthesis is free of licences, instant and offline.
- **How it stays realistic:** each press is built from a short noise "tick", one or two resonant tones for the switch body, and a quick fade. Each key has a fixed pitch offset (so "7" always sounds slightly different from "8"), plus a little randomness on every press. A tiny room echo adds closeness.
- **What changes:** only key press and release. The "=" chord, error buzz, switches and visuals stay with the theme, as asked.
- **Balanced:** each pack was rendered offline and measured, so none is much louder than the theme sounds.
- **If you want real recordings later:** they can be added as audio files. Check each file's licence first.

---

## Maths engine

### A hand-written parser instead of `eval`
- **Why:** `eval` runs any code it's given, which is unsafe and unpredictable. A small recursive-descent parser understands exactly the calculator's grammar: precedence, right-associative powers, implicit multiplication (`2π`), percentages and auto-closing brackets.
- **Percent rule:** `200 + 10%` = 220 (10 % *of* 200, as on a desk calculator) and `200 × 10%` = 20.

### Floating-point clean-up
- **Why:** computers store `0.1 + 0.2` as `0.30000000000000004`. Results are rounded to 12 significant digits, which hides that noise while keeping more precision than the display shows.
- Very large or tiny numbers switch to `×10ⁿ` notation.

---

## Delivery: website, app, extension

### Installable web app (PWA) instead of a native app
- **Why:** one codebase installs on Windows, macOS, Linux, Android and iOS, with no app-store account or fees. It works offline after the first visit.
- **Considered:** Electron or Tauri desktop apps. They were rejected as heavy (Electron is about 100 MB) for a calculator and need per-OS builds and signing.
- **Offline strategy:** the page loads network-first, so new deploys appear straight away, and falls back to the cached copy when offline. Fonts and icons are cached.

### Chrome extension as a separate build
- **Why:** Chrome extensions forbid inline scripts, but the website build inlines everything into one HTML file. `npm run build:extension` makes a version with separate script files.
- **Popup size:** Chrome popups are at most 800 × 600. The calculator takes a `compact` prop so it fits 440 × 600 with no scrolling. **expand** opens the full experience in a tab.
- **No permissions requested.** Opening a tab doesn't need any, so Chrome shows no warning on install.
- **No developer account needed** to use it (Load unpacked). The $5 Chrome Web Store registration is only needed to list it publicly.

### Hosting: Cloudflare Pages
- **History:** GitHub Pages (1.2.0) failed because Pages wasn't switched on in the repository settings, and Claude can't change that. Render (1.2.1) was next, but its free address shows `onrender.com`.
- **Chosen:** Cloudflare Pages, at `parikalak.pages.dev`.
- **Why:** free with no bandwidth cap, global CDN, rebuilds automatically on every push, no host brand in the address, and free custom domains later.
- **Other options:** Vercel (`*.vercel.app`) and Netlify (`*.netlify.app`) work equally well with the same build settings, but both show their name in the address. GitHub Pages (`*.github.io`) works if Pages is switched on in **Settings → Pages**.
- **Only a custom domain** (for example `parikalak.app`, about $10–15 a year) removes the host name entirely.

### Relative paths everywhere
- **Why:** with `base: './'` the same build works at a domain root, in a sub-folder (GitHub Pages), inside the extension, or as a Claude artifact.

### GitHub Actions only checks; the host deploys
- **Why:** Cloudflare builds straight from GitHub, so Actions doesn't need to deploy anything. It runs the tests and both builds on each push, catching breakage early, and attaches a fresh extension zip.

---

## Problems found and how they were fixed

| Problem | Cause | Fix |
| --- | --- | --- |
| Browser warnings during digit animations | Spring overshoot pushed `blur()` below zero | Blur uses a plain timed transition instead of a spring |
| Chassis grew wider while an error was shown | The display's width fed back into the layout | `contain: inline-size` on the display and footer |
| Tape result "flew" in instantly | Animation-complete fired on mount, before the target was measured | Flying pill only mounts once its destination is measured, and landing is handled once |
| Theme switch knob overflowed on "OBSIDIAN" | Slot too narrow for the longest name | Wider slots; the grip mark is hidden for long names |
| Body texture looked dirty | Noise texture too strong | Reduced to 20 % with lighter brushed lines |
| Exploded view: OLED covered the control deck | Layers separated at the wrong depths | Depths reordered (keys 60, OLED 110, deck 165) |
| After a hard drag, buttons couldn't be clicked | Body rotated past 90°, so the face was on the far side | Rotation clamped |
| Extension popup in SCI mode scrolled 10 px | Extra HEX/OCT/BIN row not budgeted | Compact layout reserves extra height in SCI |
| `git push` refused (403) | Claude had no GitHub access to the repo | You connected GitHub and installed the Claude app |
| Red ✗ on GitHub Actions | GitHub Pages not switched on | Workflow changed to build and test only; hosting moved |

## Known limits
- Fonts load from Google Fonts. If they are blocked, system fonts are used. Once the installed app has loaded them, they are cached for offline use.
- iPhone Safari doesn't show an install prompt, so **install** won't appear there. Use Share → Add to Home Screen.
- The production branch is named `claude/cool-pasteur-ayw6d3`. It works, but it could be renamed to `main` in GitHub settings if you prefer (and the workflow and host settings updated to match).
