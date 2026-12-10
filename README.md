# Parikalak PK-01 — kinetic calculator

A hyper-tactile calculator built as an industrial design object. It has mechanical keycaps, spring physics, synthesized sound, and three material themes that morph live.

**The whole calculator lives in one file: [`src/KineticCalculator.jsx`](src/KineticCalculator.jsx).** It default-exports a React component. Drop it into any React + Tailwind project that has `framer-motion` and `lucide-react`.

## Run it

```bash
npm install
npm run dev              # local dev server
npm test                 # engine tests
npm run build            # web app → dist/ (one self-contained index.html + offline/app files)
npm run build:extension  # Chrome extension → dist-extension/
```

## Use it as a website, an app or a Chrome extension

**Website (Render).** `render.yaml` describes a free Render static site that rebuilds on every push. One-time setup: in the Render dashboard choose **New → Blueprint**, connect this GitHub repository, and press **Apply**. The site appears at `https://parikalak.onrender.com` (Render adds a suffix if that name is taken). `dist/` also works on any other static host as is.

**Checks.** Every push runs `.github/workflows/build.yml` on GitHub: tests, the web build and the extension build. The extension zip is attached to each run.

**App (desktop and phone).** The website is an installable web app that also works offline.
- Chrome or Edge on a computer: press **install** in the calculator's footer, or the install icon in the address bar. It opens in its own window with a dock or taskbar icon.
- Android (Chrome): menu → **Add to Home screen** / **Install app**.
- iPhone or iPad (Safari): Share → **Add to Home Screen**.

**Chrome extension.** Run `npm run build:extension`, or download `parikalak-chrome-extension` from the latest Build run on the **Actions** tab and unzip it. Open `chrome://extensions`, turn on **Developer mode**, press **Load unpacked** and choose the folder. Click the toolbar icon (or press **Alt+Shift+K**) for the calculator popup; **expand** opens it full size in a tab. This needs no developer account. Listing it on the Chrome Web Store is optional and needs a one-time $5 developer registration.

## What's inside

| Area | Details |
| --- | --- |
| Themes | **TE-01**: anodised aluminium `#E6E6E2`, recessed dot-matrix OLED, safety orange `#FF4F00`. **Obsidian**: smoked glass `#0B0C10`, cursor-tracked rim light, phosphor cyan/emerald. **Cyber**: acid lime `#CCFF00` on black, zero radius, hard offset shadows, overshooting springs. Switch themes with the 3-detent slider. You can click it or drag it. |
| 3D body | The calculator is a solid object, not a flat card: a stacked, extruded chassis with visible side walls, and keycaps that stand off the deck and travel down into it. Drag anywhere on the background to rotate it (angles are limited so the face stays usable). Double-click the background or press **orbit** to reset. Press **explode** to separate the device into its labelled layers: chassis, key matrix, OLED module and control deck. |
| Motion | The chassis tilts in 3D toward the cursor and a specular glare follows it. Each keycap has a housing and a cap that travels on press, with a compressing shadow and a ripple. Digits spring in one character at a time. Long numbers shrink to fit. Pressing `=` triggers a recoil, an OLED sweep, a ring and a landing pulse. Errors trigger a spring shake, a red flash and a chromatic glitch. |
| Sound | Everything is synthesized with the Web Audio API, with no audio files. Each theme has its own profile: TE clicks and bell chime, Obsidian sub-bass thock and pad chord, Cyber pentatonic blips and acid arpeggio. There are also sounds for the switch, the drawer and the mode change. Mute from the header. |
| Display | The top line is the syntax-highlighted expression, with ghost closing parentheses. The bottom line shows the result with thousands separators. While you type, a faint live preview shows the answer. Click the value to copy it. Scientific mode adds HEX/OCT/BIN readouts. |
| Tape | A spring drawer holds the calculation history. Tap a result and it flies into the expression as a pill. Tap an expression to restore it. Press ⌫ right after `=` to reopen the last expression for editing. |
| Modes | STD ↔ SCI. The scientific wing unfolds with: `2nd`, DEG/RAD, π, e, sin/cos/tan and their inverses, log/10ˣ, ln/eˣ, √/∛, x², xʸ, ( ), x!. |
| Keyboard | Digits, `+ - * / ^ % ( ) !`, Enter/`=`, Backspace, Escape. Letters `s c t l n r p e` type functions. Pressing a physical key visibly presses the matching on-screen key. |
| Engine | A token-based recursive-descent parser, with no `eval`. It handles implicit multiplication, percentages (`200 + 10%` = 220), right-associative powers, and parentheses that close automatically. Results are rounded to 12 significant digits, so `0.1 + 0.2` gives `0.3`. |

Theme, mode, angle unit, mute and tape history persist in `localStorage` when it's available.
