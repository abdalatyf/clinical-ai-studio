# Clinical AI & Mathematical Foundations Studio (v2.0 Cartridge PWA)

Self-hosted, offline-first PWA cartridge engine (`https://abdalatyf.com/clinical-ai-studio/`) built for the **Samsung Galaxy Tab S10 FE+** (`13.1"` Landscape Split-View & Hardware Palm-Rejected S Pen).

## Architecture
- **`engine.js`:** Reusable **6-Stage Hard-Locked State Machine** (`Gate 0` Cold Recall → `Stage 1` Deep Interactive Textbook & Live Canvas → `Stage 2` S Pen Math Gate & Numeric Blur Lock → `Stage 3` Line-Tap + EiPE + Pyodide Worker Hidden Tests → `Stage 4` Paradox Lab → `Stage 5` Thesis-Advisor Audit & Verbatim JSON Readiness Receipt).
- **`spen-canvas.js`:** Hardware palm-rejected S Pen controller (`e.pointerType === "pen"` default, explicit `Finger Mode` toggle, `Eraser`, `Undo`, `Clear`).
- **`pyodide-worker.js`:** Lazy Web Worker running locally vendored `Pyodide v0.27.2 + NumPy 2.0.2` with a `10,000 ms` execution kill-switch.
- **`chapters/*.json`:** Declarative study cartridges (`3_0_1.json` Deep Math Bridge w/ Arabic Thanawiya Azharia glossary & `3_1_1.json` Clinical PCA).
- **100% Zero-CDN & Offline Cache:** Local `KaTeX v0.16.11` + `Pyodide` cached by `sw.js`. Commercial portfolio stays isolated (`noindex`).
