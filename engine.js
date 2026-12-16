/* Clinical AI Studio PWA v2.0 — 6-Stage Hard-Locked State Machine & Cartridge Engine */
(function () {
  "use strict";

  const STORAGE_KEY = "clinical_ai_studio_v2";
  const EXEC_TIMEOUT_MS = 10000;

  function loadStore() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return { pinned: [], modules: {} };
      const parsed = JSON.parse(raw);
      return { pinned: parsed.pinned || [], modules: parsed.modules || {} };
    } catch {
      return { pinned: [], modules: {} };
    }
  }

  let store = loadStore();
  function saveStore() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(store)); } catch {}
  }

  function getModState(id) {
    if (!store.modules[id]) {
      store.modules[id] = {
        unlockedStage: 0,
        gate0Answers: {},
        stage1Interacted: false,
        stage1ActiveLesson: 0,
        stage1LessonChecks: {},
        stage2Attempts: 0,
        stage2Passed: false,
        bugs: {},
        stage4Prediction: "",
        stage4PredLocked: false,
        stage4Result: null,
        stage5Checklist: {}
      };
      saveStore();
    } else {
      const m = store.modules[id];
      if (typeof m.stage1ActiveLesson !== "number") m.stage1ActiveLesson = 0;
      if (!m.stage1LessonChecks || typeof m.stage1LessonChecks !== "object") m.stage1LessonChecks = {};
    }
    return store.modules[id];
  }

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    }[c]));
  }

  function renderMath(el = document.body) {
    if (typeof window.renderMathInElement === "function" && el) {
      window.renderMathInElement(el, {
        delimiters: [
          { left: "$$", right: "$$", display: true },
          { left: "\\[", right: "\\]", display: true },
          { left: "$", right: "$", display: false },
          { left: "\\(", right: "\\)", display: false }
        ],
        throwOnError: false
      });
    }
  }

  /* ================= Service Worker & Offline Cache ================= */
  function initPWA() {
    if (!("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("./sw.js").catch(() => {});
    navigator.serviceWorker.addEventListener("message", (evt) => {
      if (evt.data && evt.data.type === "PYODIDE_CACHED") {
        const badge = document.getElementById("offline-cache-status");
        if (badge) {
          badge.textContent = evt.data.ok
            ? "Offline Ready (KaTeX + NumPy WASM Cached)"
            : "Shell cached (run Pyodide online once to cache WASM)";
          badge.className = evt.data.ok ? "badge badge-live" : "badge badge-amber";
        }
      }
    });
  }

  function cachePyodideOffline() {
    const badge = document.getElementById("offline-cache-status");
    if (!("serviceWorker" in navigator) || !navigator.serviceWorker.controller) {
      if (badge) badge.textContent = "Reload once after install to activate offline WASM caching";
      return;
    }
    if (badge) badge.textContent = "Caching 25 MB local Pyodide + NumPy...";
    navigator.serviceWorker.controller.postMessage({ type: "CACHE_PYODIDE" });
  }

  /* ================= Pyodide Web Worker + 10,000 ms Kill-Switch ================= */
  let pyWorker = null;
  let pyReady = false;
  let runSeq = 0;

  function resetWorker() {
    if (pyWorker) { try { pyWorker.terminate(); } catch {} }
    pyWorker = null;
    pyReady = false;
  }

  function runInPyodideWorker(code, hiddenAssertCode, onBooting) {
    return new Promise((resolve) => {
      const id = ++runSeq;
      if (!pyWorker) {
        pyReady = false;
        if (onBooting) onBooting();
        pyWorker = new Worker("./pyodide-worker.js");
      }

      let timer = null;
      const startKillTimer = () => {
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => {
          resetWorker();
          cleanup();
          resolve({
            ok: false,
            assertsPassed: false,
            stdout: "",
            stderr: `TIMEOUT KILL-SWITCH (> ${EXEC_TIMEOUT_MS} ms): infinite loop terminated and worker reset.`,
            elapsedMs: EXEC_TIMEOUT_MS
          });
        }, EXEC_TIMEOUT_MS);
      };

      const onMsg = (e) => {
        const msg = e.data || {};
        if (msg.type === "ready") {
          pyReady = true;
          return;
        }
        if (msg.type === "executing" && msg.id === id) {
          startKillTimer();
          return;
        }
        if (msg.type === "result" && msg.id === id) {
          if (timer) clearTimeout(timer);
          cleanup();
          resolve(msg);
          return;
        }
        if (msg.type === "error" && (!msg.id || msg.id === id)) {
          if (timer) clearTimeout(timer);
          cleanup();
          resolve({ ok: false, assertsPassed: false, stdout: "", stderr: msg.error || "Worker error", elapsedMs: 0 });
        }
      };

      const onErr = (err) => {
        if (timer) clearTimeout(timer);
        resetWorker();
        cleanup();
        resolve({ ok: false, assertsPassed: false, stdout: "", stderr: err.message || "Worker crash", elapsedMs: 0 });
      };

      function cleanup() {
        if (pyWorker) {
          pyWorker.removeEventListener("message", onMsg);
          pyWorker.removeEventListener("error", onErr);
        }
      }

      pyWorker.addEventListener("message", onMsg);
      pyWorker.addEventListener("error", onErr);
      if (pyReady) startKillTimer();
      pyWorker.postMessage({ type: "run", id, code, hiddenAssertCode: hiddenAssertCode || "" });
    });
  }

  /* ================= Pinned Invariants Helpers ================= */
  function isPinned(id) { return store.pinned.some((p) => p.id === id); }
  function togglePin(item) {
    const idx = store.pinned.findIndex((p) => p.id === item.id);
    if (idx >= 0) store.pinned.splice(idx, 1);
    else store.pinned.unshift(item);
    saveStore();
    syncPinButtons();
  }
  function syncPinButtons() {
    document.querySelectorAll("[data-pin-json]").forEach((btn) => {
      const item = JSON.parse(btn.getAttribute("data-pin-json"));
      const active = isPinned(item.id);
      btn.setAttribute("aria-pressed", active ? "true" : "false");
      btn.textContent = active ? "★ Pinned" : "☆ Pin Invariant";
    });
  }

  /* ================= Hub Renderer ================= */
  async function renderHub() {
    const root = document.getElementById("app-root");
    const topCta = document.getElementById("topbar-cta");
    const backBtn = document.getElementById("topbar-back");
    if (backBtn) backBtn.hidden = true;
    if (topCta) {
      topCta.href = "#module=3.0.1";
      topCta.textContent = "Start T3.0.1 Math Bridge →";
      topCta.hidden = false;
    }

    const res = await fetch("./chapters/index.json");
    const registry = await res.json();
    const liveCount = registry.modules.filter((m) => m.status === "live").length;
    const doneCount = registry.modules.filter((m) => store.modules[m.module_id] && store.modules[m.module_id].unlockedStage >= 5).length;

    root.innerHTML = `
      <section class="card">
        <div class="section-header">
          <div>
            <span class="section-kicker">Cartridge Engine v2.1 · Deep Textbook Mode · Samsung Galaxy Tab S10 FE+</span>
            <h2 class="section-title">${esc(registry.track_title)}</h2>
          </div>
          <div style="display:flex; gap:0.5rem; flex-wrap:wrap;">
            <span class="badge badge-live">${liveCount} / ${registry.modules.length} Cartridges Live</span>
            <span class="badge badge-cyan">${doneCount} Completed</span>
            <span class="badge badge-amber" id="hub-pin-badge">${store.pinned.length} Pinned</span>
          </div>
        </div>
        <div class="grid-2">
          <div class="callout">
            <strong>6-Stage Hard-Locked Study Loop:</strong> <code>Gate 0</code> (Typed Cold Recall) → <code>Stage 1</code> (Deep Textbook + Visuals + Canvas + Twin-Trace) → <code>Stage 2</code> (Palm-Rejected S Pen + Numeric Blur Lock) → <code>Stage 3</code> (Line-Tap + EiPE + Pyodide Hidden Tests) → <code>Stage 4</code> (Paradox Worker Lab) → <code>Stage 5</code> (Verbatim JSON Readiness Receipt).
          </div>
          <div class="callout callout-bedside">
            <strong>Portable Progress Backup:</strong> Everything stays locally in your tablet browser, or you can export/import a single <code>.json</code> backup file anytime.
            <div style="display:flex; gap:0.5rem; flex-wrap:wrap; margin-top:0.65rem;">
              <button type="button" id="export-store-btn" class="btn btn-sm btn-emerald">Export Progress JSON</button>
              <label class="btn btn-sm btn-ghost" style="cursor:pointer;">
                Import JSON <input id="import-store-input" type="file" accept="application/json" style="display:none;" />
              </label>
            </div>
          </div>
        </div>
      </section>

      <section class="card">
        <div class="section-header">
          <div>
            <span class="section-kicker">3-Min Pre-Interview Rapid Review</span>
            <h2 class="section-title">★ My Pinned Invariants Deck</h2>
          </div>
          <div style="display:flex; gap:0.5rem; flex-wrap:wrap;">
            <button type="button" id="seed-pins-btn" class="btn btn-sm btn-ghost">+ Load Track 02 Core Invariants</button>
            <button type="button" id="clear-pins-btn" class="btn btn-sm btn-ghost">Clear</button>
          </div>
        </div>
        <div id="hub-pinned-deck" class="grid-3"></div>
      </section>

      <section class="card">
        <div class="section-header">
          <div>
            <span class="section-kicker">Start at 3.0.1 (Math Bridge) or Jump to 3.1.1 (PCA)</span>
            <h2 class="section-title">15 Track 03 Declarative Cartridges</h2>
          </div>
          <span class="badge badge-cyan">3.1.2–3.4.3 Queued Post-Finals (Jan 22)</span>
        </div>
        <div class="grid-3">
          ${registry.modules.map((m) => {
            const st = store.modules[m.module_id];
            const stageTxt = st ? `Stage ${st.unlockedStage}/5` : "";
            const isLive = m.status === "live";
            return `
              <article class="card-sub" style="${isLive ? "border-color: rgba(56,189,248,0.52);" : ""}">
                <div style="display:flex; justify-content:space-between; align-items:center; gap:0.4rem; flex-wrap:wrap;">
                  <span class="badge ${isLive ? "badge-live" : ""}">${isLive ? (m.module_id === "3.0.1" ? "START HERE · LIVE" : "LIVE CARTRIDGE") : "QUEUED JAN 22"}</span>
                  <span class="text-xs muted mono">${esc(m.topic)} ${stageTxt ? "· " + stageTxt : ""}</span>
                </div>
                <h3 style="margin:0.55rem 0 0.25rem; font-size:1.02rem;">${esc(m.module_id)} ${esc(m.title)}</h3>
                <p class="text-xs muted" style="margin:0 0 0.45rem;">${esc(m.source_note)}</p>
                <p class="text-sm muted">${esc(m.summary)}</p>
                ${isLive ? `<div style="margin-top:0.75rem;"><a href="#module=${encodeURIComponent(m.module_id)}" class="btn btn-primary" style="width:100%;">Open Cartridge ${esc(m.module_id)} →</a></div>` : ""}
              </article>`;
          }).join("")}
        </div>
      </section>

      <section class="card">
        <div class="section-header">
          <div>
            <span class="section-kicker">Synced Bookshelf (22 PDFs in Drive + Workspace)</span>
            <h2 class="section-title">Primary Literature Anchors (Tracks 03 – 06)</h2>
          </div>
        </div>
        <div class="table-wrap">
          <table class="clinical-table">
            <thead><tr><th>Anchor Book / Paper</th><th>Role</th><th>Curriculum Coverage</th></tr></thead>
            <tbody>
              ${registry.literature.map((l) => `<tr><td>${esc(l.source)}</td><td>${esc(l.role)}</td><td>${esc(l.scope)}</td></tr>`).join("")}
            </tbody>
          </table>
        </div>
      </section>`;

    renderPinnedDeck();

    document.getElementById("seed-pins-btn").addEventListener("click", () => {
      const starters = [
        { id: "t2-lead", module: "Track 02 (T2.1)", title: "LEAD() Before Death Exclusion", summary: "Compute window LEAD(admittime) BEFORE filtering hospital_expire_flag=1, or a death stitches surviving stays into false readmissions." },
        { id: "t2-pdcut", module: "Track 02 (T2.1)", title: "pd.cut(..., right=False)", summary: "Clinical staging thresholds (eGFR >= 60, HbA1c >= 6.5) require left-closed bins right=False." },
        { id: "t2-cox", module: "Track 02 (T2.2)", title: "Hazard Ratio != Relative Risk", summary: "Never drop right-censored ICU rows; Cox PH models instantaneous hazard rates aHR." }
      ];
      starters.forEach((s) => { if (!isPinned(s.id)) store.pinned.push(s); });
      saveStore();
      renderPinnedDeck();
    });

    document.getElementById("clear-pins-btn").addEventListener("click", () => {
      store.pinned = [];
      saveStore();
      renderPinnedDeck();
    });

    document.getElementById("export-store-btn").addEventListener("click", () => {
      const blob = new Blob([JSON.stringify(store, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `clinical_ai_studio_backup_${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
    });

    document.getElementById("import-store-input").addEventListener("change", async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      try {
        const parsed = JSON.parse(await file.text());
        store = { pinned: parsed.pinned || [], modules: parsed.modules || {} };
        saveStore();
        renderHub();
      } catch {
        alert("Invalid backup JSON file.");
      }
    });
  }

  function renderPinnedDeck() {
    const host = document.getElementById("hub-pinned-deck");
    const badge = document.getElementById("hub-pin-badge");
    if (badge) badge.textContent = `${store.pinned.length} Pinned`;
    if (!host) return;
    if (!store.pinned.length) {
      host.innerHTML = `<div class="card-sub" style="grid-column:1/-1;"><p class="muted mb-0">No invariants pinned yet. Pin any invariant inside a chapter or load Track 02 starters above.</p></div>`;
      return;
    }
    host.innerHTML = store.pinned.map((p) => `
      <article class="card-sub">
        <div style="display:flex; justify-content:space-between; align-items:center; gap:0.4rem;">
          <span class="badge badge-amber">${esc(p.module)}</span>
          <button type="button" class="btn btn-sm btn-ghost" data-unpin="${esc(p.id)}">Remove</button>
        </div>
        <h3 style="margin:0.5rem 0 0.25rem; font-size:0.96rem;">${esc(p.title)}</h3>
        <p class="text-sm muted mb-0">${esc(p.summary)}</p>
      </article>`).join("");
    host.querySelectorAll("[data-unpin]").forEach((b) => b.addEventListener("click", () => {
      store.pinned = store.pinned.filter((x) => x.id !== b.getAttribute("data-unpin"));
      saveStore();
      renderPinnedDeck();
    }));
  }

  /* ================= 6-Stage Cartridge View Renderer ================= */
  async function renderCartridge(moduleId) {
    const root = document.getElementById("app-root");
    const backBtn = document.getElementById("topbar-back");
    const topCta = document.getElementById("topbar-cta");
    if (backBtn) backBtn.hidden = false;
    if (topCta) topCta.hidden = true;

    const slug = moduleId.replace(/\./g, "_");
    let spec;
    try {
      const r = await fetch(`./chapters/${slug}.json`);
      if (!r.ok) throw new Error("Cartridge not found");
      spec = await r.json();
    } catch {
      root.innerHTML = `<section class="card"><h2>Cartridge ${esc(moduleId)} not yet compiled.</h2><a href="#hub" class="btn btn-primary mt-2">← Return to Studio Hub</a></section>`;
      return;
    }

    const ms = getModState(moduleId);
    const s1 = spec.stage1_intuition || {};
    const s2 = spec.stage2_math_gate || {};
    const s3 = spec.stage3_bug_hunt || [];
    const s4 = spec.stage4_paradox_lab || {};
    const s5 = spec.stage5_checklist || [];
    const lessons = Array.isArray(s1.lessons) ? s1.lessons : [];
    const hasLessons = lessons.length > 0;
    const allLessonsPassed = () => !hasLessons || lessons.every((l) => Boolean(ms.stage1LessonChecks[l.id] && ms.stage1LessonChecks[l.id].passed));
    if (hasLessons && (ms.stage1ActiveLesson < 0 || ms.stage1ActiveLesson >= lessons.length)) {
      ms.stage1ActiveLesson = 0;
    }

    function renderAnatomyGrid(strips) {
      if (!strips || !strips.length) return "";
      return `
        <div class="anatomy-grid">
          ${strips.map((a) => `
            <div class="anatomy-item tone-${esc(a.tone || "cyan")}">
              <div class="anatomy-sym">${a.sym}</div>
              <div class="text-sm">${a.desc}</div>
              ${a.ar ? `<div><span class="ar-chip">${esc(a.ar)}</span></div>` : ""}
              <code class="text-xs muted">${esc(a.np)}</code>
            </div>`).join("")}
        </div>`;
    }

    function renderTinySteppers(steppers) {
      if (!steppers || !steppers.length) return "";
      return steppers.map((ts) => `
        <div class="stepper-box" data-stepper="${esc(ts.id)}">
          <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:0.5rem;">
            <div>
              <h4 style="margin:0; font-size:0.98rem;">${esc(ts.title)}</h4>
              <p class="text-xs muted mb-0">${ts.intro}</p>
            </div>
            <button type="button" class="btn btn-sm btn-primary" data-stepper-next="${esc(ts.id)}">Reveal Next Step →</button>
          </div>
          ${ts.steps.map((stHtml, idx) => `<div class="step-item ${idx === 0 ? "step-done" : ""}" data-step-idx="${idx}" ${idx === 0 ? "" : "hidden"}>${stHtml}</div>`).join("")}
        </div>
      `).join("");
    }

    function renderStage1HeaderExtras() {
      return `
        ${(s1.preflight_videos && s1.preflight_videos.length) ? `
          <div>
            <h3 style="margin:0 0 0.5rem; font-size:1rem;">12-Minute Pre-Flight Visualizers (Plain Links — Zero Offline Bloat)</h3>
            <div class="grid-2">
              ${s1.preflight_videos.map((v) => `
                <a class="video-card" href="${esc(v.url)}" target="_blank" rel="noopener noreferrer">
                  <div>
                    <span class="badge badge-cyan">${esc(v.duration)}</span>
                    <div style="font-weight:700; margin-top:0.3rem;">${esc(v.title)}</div>
                    <div class="text-xs muted">${esc(v.why)}</div>
                  </div>
                  <span class="btn btn-sm btn-primary" style="flex-shrink:0;">Watch ↗</span>
                </a>
              `).join("")}
            </div>
          </div>` : ""}
        ${s1.bedside_isomorphism ? `<div class="callout callout-bedside"><strong>Bedside ↔ Tensor Isomorphism:</strong> ${s1.bedside_isomorphism}</div>` : ""}
        ${(s1.arabic_glossary && s1.arabic_glossary.length) ? `
          <details class="studio-drawer" ${hasLessons ? "" : "open"}>
            <summary>Arabic Thanawiya Azharia ↔ English ML Glossary (${s1.arabic_glossary.length} Terms)</summary>
            <div class="drawer-body">
              <div class="table-wrap">
                <table class="clinical-table">
                  <thead><tr><th>Symbol</th><th>English</th><th>Arabic Secondary</th><th>NumPy</th></tr></thead>
                  <tbody>
                    ${s1.arabic_glossary.map((g) => `<tr><td>${g.sym}</td><td>${g.en}</td><td><span class="ar-chip">${esc(g.ar)}</span></td><td><code>${esc(g.np)}</code></td></tr>`).join("")}
                  </tbody>
                </table>
              </div>
            </div>
          </details>` : ""}
      `;
    }

    function renderDeepLessonsStage1() {
      const activeIdx = ms.stage1ActiveLesson || 0;
      return `
        ${renderStage1HeaderExtras()}
        <div class="lesson-layout">
          <div class="lesson-tablist" role="tablist" aria-label="Module Sub-Lessons">
            ${lessons.map((ls, idx) => {
              const passed = Boolean(ms.stage1LessonChecks[ls.id] && ms.stage1LessonChecks[ls.id].passed);
              const unlocked = idx === 0 || Boolean(ms.stage1LessonChecks[lessons[idx - 1].id] && ms.stage1LessonChecks[lessons[idx - 1].id].passed) || ms.unlockedStage >= 2;
              const isSelected = idx === activeIdx;
              const icon = passed ? "✓" : (unlocked ? "Open" : "🔒");
              return `
                <button type="button" role="tab" class="lesson-tab ${passed ? "is-done" : ""}" data-lesson-tab="${idx}" aria-selected="${isSelected ? "true" : "false"}" ${unlocked ? "" : "disabled"}>
                  <span><strong class="mono">${esc(ls.code || ("1." + (idx + 1)))}</strong> ${esc(ls.title)}</span>
                  <span class="lesson-tab-status">${icon}</span>
                </button>`;
            }).join("")}
          </div>

          <div>
            ${lessons.map((ls, idx) => {
              const chk = ms.stage1LessonChecks[ls.id] || {};
              const isSelected = idx === activeIdx;
              const isLast = idx === lessons.length - 1;
              const nextUnlocked = Boolean(chk.passed) || ms.unlockedStage >= 2;
              const mc = ls.micro_check || {};
              const mcOpts = mc.options || [];
              const mcFb = typeof chk.chosenIndex === "number" ? (mc.feedback && mc.feedback[chk.chosenIndex]) : "";
              const calloutToneMap = { bedside: "callout-bedside", warn: "callout-warn", danger: "callout-danger", cyan: "" };

              return `
                <div role="tabpanel" class="card-sub lesson-panel-body" data-lesson-panel="${idx}" ${isSelected ? "" : "hidden"}>
                  <div class="lesson-header">
                    <div>
                      <span class="section-kicker">Sub-Lesson ${esc(ls.code || ("1." + (idx + 1)))}</span>
                      <h3 style="margin:0.2rem 0 0; font-size:1.18rem;">${esc(ls.title)}</h3>
                    </div>
                    ${ls.est_minutes ? `<span class="badge badge-cyan">~${esc(ls.est_minutes)} min read + lab</span>` : ""}
                  </div>

                  ${(ls.narrative_blocks || []).map((blk) => `
                    <div class="stack" style="gap:0.65rem;">
                      ${blk.heading ? `<h4 class="lesson-block-title">${esc(blk.heading)}</h4>` : ""}
                      ${(blk.paragraphs && blk.paragraphs.length) ? `<div class="lesson-prose">${blk.paragraphs.map((p) => `<p>${p}</p>`).join("")}</div>` : ""}
                      ${blk.callout ? `<div class="callout ${calloutToneMap[blk.callout.tone] || ""}"><strong>${esc(blk.callout.title || "Clinical Note")}:</strong> ${blk.callout.text}</div>` : ""}
                      ${renderAnatomyGrid(blk.anatomy_strips)}
                      ${renderTinySteppers(blk.tiny_steppers)}
                      ${(blk.worked_examples || []).map((ex) => `
                        <div class="worked-example">
                          <div class="worked-example-title">${esc(ex.title)}</div>
                          ${ex.prompt ? `<p class="text-sm mb-0">${ex.prompt}</p>` : ""}
                          ${(ex.steps || []).map((st) => `<div class="worked-step">${st}</div>`).join("")}
                        </div>
                      `).join("")}
                    </div>
                  `).join("")}

                  ${ls.inline_canvas ? `<div class="card-sub" data-inline-canvas="${esc(ls.id)}"></div>` : ""}

                  ${ls.inline_twin_trace ? `
                    <div class="card-sub">
                      <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:0.5rem;">
                        <strong class="text-sm">Contrastive Twin-Trace</strong>
                        <div class="seg-group">
                          <button type="button" class="seg-btn is-active" data-tone="bug" data-itwin-btn="${esc(ls.id)}" data-itwin-mode="leaked">${esc(ls.inline_twin_trace.leaked_label || "BUGGY")}</button>
                          <button type="button" class="seg-btn" data-tone="safe" data-itwin-btn="${esc(ls.id)}" data-itwin-mode="true">${esc(ls.inline_twin_trace.true_label || "SAFE")}</button>
                        </div>
                      </div>
                      <pre class="code-block mt-2" data-itwin-code="${esc(ls.id)}">${esc(ls.inline_twin_trace.leaked_code || "")}</pre>
                    </div>` : ""}

                  ${(ls.annotated_code && ls.annotated_code.rows && ls.annotated_code.rows.length) ? `
                    <div class="stack" style="gap:0.45rem;">
                      <strong class="text-sm">${esc(ls.annotated_code.title || "Line-by-Line NumPy Walkthrough")}</strong>
                      <div class="annotated-code">
                        ${ls.annotated_code.rows.map((r) => `
                          <div class="annotated-row">
                            <code class="annotated-line">${esc(r.code)}</code>
                            <span class="annotated-note">${r.note}</span>
                          </div>
                        `).join("")}
                      </div>
                    </div>` : ""}

                  ${ls.runnable_demo ? `
                    <div class="py-box">
                      <div class="py-toolbar">
                        <span class="text-xs mono">1-Tap Live NumPy Sandbox · ${esc(ls.runnable_demo.title || "Editable Demo")}</span>
                        <button type="button" class="btn btn-sm btn-primary" data-demo-run="${esc(ls.id)}">▶ Run Live</button>
                      </div>
                      <textarea class="py-editor" spellcheck="false" data-demo-editor="${esc(ls.id)}">${esc(ls.runnable_demo.code || "")}</textarea>
                      <pre class="py-output" data-demo-out="${esc(ls.id)}">${esc(ls.runnable_demo.takeaway || "Tap ▶ Run Live to execute in local Pyodide Web Worker...")}</pre>
                    </div>` : ""}

                  ${ls.confused_drawer ? `
                    <details class="confused-drawer">
                      <summary>Still Confused? Open 3-Layer Breakdown &amp; Arabic Recall Cue</summary>
                      <div class="confused-body">
                        <div class="layer-card">
                          <span class="layer-tag">Layer 1 · Everyday Intuition${ls.confused_drawer.ar_cue ? " + Arabic Secondary Bridge" : ""}</span>
                          <div>${ls.confused_drawer.layer1 || ""}</div>
                          ${ls.confused_drawer.ar_cue ? `<div class="mt-1"><span class="ar-chip">${esc(ls.confused_drawer.ar_cue)}</span></div>` : ""}
                        </div>
                        <div class="layer-card layer-2">
                          <span class="layer-tag">Layer 2 · Tiny-Numbers Breakdown</span>
                          <div>${ls.confused_drawer.layer2 || ""}</div>
                        </div>
                        <div class="layer-card layer-3">
                          <span class="layer-tag">Layer 3 · Formal Mathematical Rule</span>
                          <div>${ls.confused_drawer.layer3 || ""}</div>
                        </div>
                        <div style="display:flex; justify-content:flex-end;">
                          <button type="button" class="btn btn-sm btn-ghost" data-copy-ask="${esc(ls.id)}">Copy Exact Context for Deep Ask (Optional)</button>
                        </div>
                      </div>
                    </details>` : ""}

                  ${mc.prompt ? `
                    <div class="micro-check" data-mc-box="${esc(ls.id)}">
                      <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:0.5rem;">
                        <span class="badge badge-live">15-Sec Micro-Check · Required to Unlock Next Lesson</span>
                        <span class="text-xs mono muted" data-mc-status="${esc(ls.id)}">${chk.passed ? "Passed ✓" : "Tap 1 answer"}</span>
                      </div>
                      <div class="text-sm"><strong>${mc.prompt}</strong></div>
                      <div class="mc-options">
                        ${mcOpts.map((opt, oi) => {
                          let cls = "";
                          if (typeof chk.chosenIndex === "number" && chk.chosenIndex === oi) {
                            cls = oi === mc.correct_index ? "is-correct" : "is-wrong";
                          }
                          return `<button type="button" class="mc-opt ${cls}" data-mc-lesson="${esc(ls.id)}" data-mc-idx="${oi}">${opt}</button>`;
                        }).join("")}
                      </div>
                      <div class="callout ${chk.passed ? "callout-bedside" : "callout-warn"}" data-mc-fb="${esc(ls.id)}" ${mcFb ? "" : "hidden"}>${mcFb || ""}</div>
                    </div>` : ""}

                  <div class="lesson-nav-bar">
                    <button type="button" class="btn btn-sm btn-ghost" data-lesson-prev="${idx}" ${idx === 0 ? "disabled" : ""}>← Previous Sub-Lesson</button>
                    ${isLast
                      ? `<button type="button" id="s1-unlock-btn" class="btn btn-primary" ${nextUnlocked ? "" : "disabled"}>Complete Stage 1 &amp; Unlock Stage 2 (S Pen) →</button>`
                      : `<button type="button" class="btn btn-primary" data-lesson-next="${idx}" ${nextUnlocked ? "" : "disabled"}>Next Sub-Lesson →</button>`}
                  </div>
                </div>
              `;
            }).join("")}
          </div>
        </div>
        <span id="s1-msg" class="text-sm muted">${allLessonsPassed() ? "All sub-lessons cleared! Tap above or unlock Stage 2." : "Clear each sub-lesson's 15-sec micro-check to unlock the next section and Stage 2."}</span>
      `;
    }

    function renderLegacyV2Stage1() {
      return `
        ${renderStage1HeaderExtras()}
        ${renderAnatomyGrid(s1.anatomy_strips)}
        ${renderTinySteppers(s1.tiny_steppers)}
        <div class="grid-2 grid-2-wide">
          <div class="card-sub" id="canvas-widget-host"></div>
          <div class="stack" style="gap:0.85rem;">
            <div class="card-sub">
              <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:0.5rem;">
                <strong class="text-sm">Contrastive Twin-Trace</strong>
                <div class="seg-group">
                  <button type="button" class="seg-btn is-active" data-tone="bug" data-twin="leaked">${esc((s1.twin_trace || {}).leaked_label || "LEAKED")}</button>
                  <button type="button" class="seg-btn" data-tone="safe" data-twin="true">${esc((s1.twin_trace || {}).true_label || "TRUE")}</button>
                </div>
              </div>
              <pre id="twin-code-box" class="code-block mt-2"></pre>
            </div>
            ${s1.api_2026_override ? `<div class="callout callout-warn"><strong>2026 Production API Override:</strong> ${esc(s1.api_2026_override)}</div>` : ""}
            ${(s1.top_confusions && s1.top_confusions.length) ? `
              <details class="studio-drawer">
                <summary>Top Thesis-Advisor Confusions (${s1.top_confusions.length})</summary>
                <div class="drawer-body stack" style="gap:0.55rem;">
                  ${s1.top_confusions.map((c) => `<div class="text-sm"><strong>Q: ${esc(c.q)}</strong><br><span class="muted">A: ${esc(c.a)}</span></div>`).join("")}
                </div>
              </details>` : ""}
          </div>
        </div>
        <div style="display:flex; align-items:center; gap:0.75rem; flex-wrap:wrap;">
          <button type="button" id="s1-unlock-btn" class="btn btn-primary">Confirm Interactive Intuition &amp; Unlock Stage 2 →</button>
          <span id="s1-msg" class="text-sm muted">Interact with the slider/stepper/Twin-Trace above, then unlock Stage 2.</span>
        </div>
      `;
    }

    root.innerHTML = `
      <!-- Header & Sticky Stage Progress Rail -->
      <section class="card" style="padding:1rem 1.25rem;">
        <div style="display:flex; flex-wrap:wrap; justify-content:space-between; align-items:center; gap:0.75rem;">
          <div>
            <span class="section-kicker">Module ${esc(spec.module_id)} · Runtime: ${esc(spec.runtime_mode)}</span>
            <h2 class="section-title">${esc(spec.title)}</h2>
            <p class="text-xs muted mb-0">${esc(spec.subtitle || "")}</p>
          </div>
          <div style="display:flex; gap:0.45rem; flex-wrap:wrap;">
            ${(spec.pin_candidates || []).map((pc) => `
              <button type="button" class="btn btn-sm btn-ghost pin-btn" data-pin-json='${esc(JSON.stringify(pc))}'>☆ Pin Invariant</button>
            `).join("")}
            <button type="button" id="reset-mod-btn" class="btn btn-sm btn-ghost">Reset Module</button>
          </div>
        </div>
        <nav class="stage-rail mt-2" id="stage-rail" aria-label="6-Stage Locks">
          <a href="#stage-0" class="stage-pill" data-rail="0">Gate 0: Recall</a>
          <a href="#stage-1" class="stage-pill" data-rail="1">Stage 1: Deep Intuition</a>
          <a href="#stage-2" class="stage-pill" data-rail="2">Stage 2: S Pen Math</a>
          <a href="#stage-3" class="stage-pill" data-rail="3">Stage 3: Bug Hunt</a>
          <a href="#stage-4" class="stage-pill" data-rail="4">Stage 4: Paradox Lab</a>
          <a href="#stage-5" class="stage-pill" data-rail="5">Stage 5: Receipt</a>
        </nav>
      </section>

      <!-- GATE 0: COLD RECALL LOCK -->
      <section id="stage-0" class="card stage-card">
        <div class="section-header">
          <div>
            <span class="section-kicker">Gate 0 · Turn-1 Closed-Book Lock</span>
            <h2 class="section-title">Answer Cold Recall Before Stage 1 Unlocks</h2>
          </div>
          <span class="badge badge-amber" id="g0-badge">Required to unlock Stage 1</span>
        </div>
        <div class="stack">
          ${(spec.gate0_cold_recall || []).map((q, idx) => `
            <article class="card-sub">
              <div style="display:flex; justify-content:space-between; gap:0.5rem; flex-wrap:wrap;">
                <span class="badge badge-cyan">Prompt ${idx + 1} · ${esc(q.source)}</span>
                <span class="text-xs muted">${esc(q.fail_criteria)}</span>
              </div>
              <p class="mt-2"><strong>${esc(q.prompt)}</strong></p>
              <textarea class="field-textarea" data-g0-input="${esc(q.id)}" placeholder="Type your plain-English closed-book answer (minimum 8 characters)...">${esc(ms.gate0Answers[q.id] || "")}</textarea>
              <div class="callout callout-bedside mt-2" data-g0-rubric="${esc(q.id)}" ${ms.unlockedStage >= 1 ? "" : "hidden"}>
                <strong>Rubric Benchmark:</strong> ${esc(q.rubric)}
              </div>
            </article>
          `).join("")}
        </div>
        <div style="display:flex; align-items:center; gap:0.75rem; flex-wrap:wrap; margin-top:1rem;">
          <button type="button" id="g0-commit-btn" class="btn btn-primary">Commit Recall &amp; Unlock Stage 1 →</button>
          <span id="g0-msg" class="text-sm muted"></span>
        </div>
      </section>

      <!-- STAGE 1: DEEP TEXTBOOK & LIVE CANVAS -->
      <section id="stage-1" class="card stage-card">
        <div class="section-header">
          <div>
            <span class="section-kicker">Stage 1 · Deep Interactive Textbook + Live Canvas</span>
            <h2 class="section-title">Visualizers, Arabic Bridge, Steppers, Twin-Trace &amp; API Overrides</h2>
          </div>
          <span class="badge" id="s1-badge">Locked</span>
        </div>
        <div class="stage-lock-banner" data-lock-banner="1">🔒 Locked — Complete and commit all Gate 0 closed-book recall prompts above to open Stage 1.</div>
        <div data-stage-body="1" hidden class="stack">
          ${hasLessons ? renderDeepLessonsStage1() : renderLegacyV2Stage1()}
        </div>
      </section>

      <!-- STAGE 2: S PEN MATH GATE -->
      <section id="stage-2" class="card stage-card">
        <div class="section-header">
          <div>
            <span class="section-kicker">Stage 2 · Hardware Palm-Rejected S Pen Math Gate</span>
            <h2 class="section-title">Work the Numeric Target by Hand to Unblur Derivation</h2>
          </div>
          <span class="badge" id="s2-badge">Locked</span>
        </div>
        <div class="stage-lock-banner" data-lock-banner="2">🔒 Locked — Complete Stage 1 first to unlock the S Pen scratchpad &amp; numeric gate.</div>
        <div data-stage-body="2" hidden class="grid-2">
          <div class="stack" style="gap:0.85rem;">
            <div class="card-sub">
              <p class="text-sm">${s2.prompt_latex || ""}</p>
              <div class="stack mt-2" style="gap:0.6rem;">
                ${(s2.numeric_locks || []).map((lk) => `
                  <label class="text-sm">
                    <strong>${esc(lk.label)}</strong>
                    <input type="number" step="any" class="field-input mt-1" data-num-lock="${esc(lk.id)}" placeholder="Enter numeric answer..." />
                  </label>
                `).join("")}
              </div>
              <div style="display:flex; align-items:center; gap:0.75rem; flex-wrap:wrap; margin-top:0.8rem;">
                <button type="button" id="s2-verify-btn" class="btn btn-primary">Verify Answer &amp; Unlock Stage 3 →</button>
                <span id="s2-msg" class="text-sm muted"></span>
              </div>
            </div>

            <div id="s2-derivation-box" class="blurred-box is-blurred">
              <div class="text-xs muted mono" id="s2-blur-label">🔒 Derivation blurred until all numeric inputs pass tolerance:</div>
              <div class="blurred-content mt-1">${s2.locked_derivation_latex || ""}</div>
            </div>
          </div>

          <div class="card-sub">
            <div id="spen-toolbar" style="margin-bottom:0.55rem;"></div>
            <div class="canvas-box"><canvas id="spen-stage2-canvas" class="spen-canvas"></canvas></div>
          </div>
        </div>
      </section>

      <!-- STAGE 3: PREDICT-FIRST BUG HUNT -->
      <section id="stage-3" class="card stage-card">
        <div class="section-header">
          <div>
            <span class="section-kicker">Stage 3 · Line-Tap + Mandatory EiPE + Web Worker Hidden Tests</span>
            <h2 class="section-title">Spot, Explain in Plain English &amp; Fix Clinical Code Bugs</h2>
          </div>
          <span class="badge" id="s3-badge">Locked</span>
        </div>
        <div class="stage-lock-banner" data-lock-banner="3">🔒 Locked — Pass Stage 2 numeric locks to enter Predict-First Bug Hunting.</div>
        <div data-stage-body="3" hidden class="stack">
          ${s3.map((bug, bi) => `
            <article class="card-sub" data-bug-card="${esc(bug.id)}">
              <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:0.5rem;">
                <div>
                  <span class="badge badge-cyan">Bug ${bi + 1} · ${esc(bug.clinical_context)}</span>
                  <div class="text-xs muted mt-1">${esc(bug.fail_criteria)}</div>
                </div>
                <span class="badge badge-amber" data-bug-status="${esc(bug.id)}">Pending</span>
              </div>

              <div class="mt-2">
                <div class="text-xs muted mono" style="margin-bottom:0.3rem;">STEP A: Tap the buggy line(s)</div>
                <div class="bug-code-list">
                  ${bug.buggy_code.split("\n").map((ln, li) => `
                    <button type="button" class="bug-line" data-tap-bug="${esc(bug.id)}" data-tap-line="${li + 1}">
                      <span class="line-num">${li + 1}</span><span>${esc(ln)}</span>
                    </button>
                  `).join("")}
                </div>
              </div>

              <div class="mt-2">
                <label class="text-xs muted mono" style="display:block; margin-bottom:0.3rem;">STEP B (MANDATORY): ${esc(bug.eipe_prompt)}</label>
                <textarea class="field-textarea" data-bug-eipe="${esc(bug.id)}" placeholder="Type your plain-English EiPE diagnosis (>= 12 chars)...">${esc((ms.bugs[bug.id] && ms.bugs[bug.id].eipe) || "")}</textarea>
              </div>

              ${spec.runtime_mode === "pyodide" ? `
                <div class="py-box mt-2">
                  <div class="py-toolbar">
                    <span class="text-xs mono">STEP C: Repair code &amp; pass hidden tests in Web Worker</span>
                    <button type="button" class="btn btn-sm btn-primary" data-bug-run="${esc(bug.id)}">▶ Run &amp; Verify Hidden Tests</button>
                  </div>
                  <textarea class="py-editor" spellcheck="false" data-bug-editor="${esc(bug.id)}">${esc((ms.bugs[bug.id] && ms.bugs[bug.id].code) || bug.buggy_code)}</textarea>
                  <pre class="py-output" data-bug-out="${esc(bug.id)}">Tap line + write EiPE diagnosis + repair code, then run tests...</pre>
                </div>` : `
                <div class="mt-2">
                  <button type="button" class="btn btn-sm btn-emerald" data-bug-rubric-pass="${esc(bug.id)}">Verify Line Tap + EiPE Self-Check</button>
                  <pre class="py-output mt-2" data-bug-out="${esc(bug.id)}">${esc(bug.fail_criteria)}</pre>
                </div>`}
            </article>
          `).join("")}
        </div>
      </section>

      <!-- STAGE 4: PARADOX MICRO-LAB -->
      <section id="stage-4" class="card stage-card">
        <div class="section-header">
          <div>
            <span class="section-kicker">Stage 4 · 90-Second Paradox Worker Lab</span>
            <h2 class="section-title">Commit Your Prediction First — Then Run &amp; Diff Actual Output</h2>
          </div>
          <span class="badge" id="s4-badge">Locked</span>
        </div>
        <div class="stage-lock-banner" data-lock-banner="4">🔒 Locked — Pass all Stage 3 Bug-Hunt tests first to unlock the Paradox Micro-Lab.</div>
        <div data-stage-body="4" hidden class="stack">
          <div class="card-sub">
            <pre class="code-block">${esc(s4.code || "")}</pre>
            <label class="text-sm mt-2" style="display:block;">
              <strong>${esc(s4.prediction_prompt || "Predict output:")}</strong>
              <input type="text" class="field-input mt-1" id="s4-pred-input" value="${esc(ms.stage4Prediction || "")}" placeholder="Type exact predicted output / error before Run enables..." />
            </label>
            <div style="display:flex; gap:0.5rem; flex-wrap:wrap; margin-top:0.75rem;">
              <button type="button" id="s4-lock-pred-btn" class="btn btn-sm btn-amber">Lock Prediction</button>
              <button type="button" id="s4-run-btn" class="btn btn-sm btn-primary" ${ms.stage4PredLocked ? "" : "disabled"}>▶ Run in Pyodide Worker</button>
            </div>
            <div class="grid-2 mt-2" id="s4-diff-box" ${ms.stage4Result ? "" : "hidden"}>
              <div class="card-sub"><strong class="text-xs muted mono">YOUR PREDICTION</strong><pre id="s4-pred-view" class="code-block mt-1">${esc(ms.stage4Prediction || "")}</pre></div>
              <div class="card-sub"><strong class="text-xs muted mono">ACTUAL WORKER OUTPUT</strong><pre id="s4-actual-view" class="py-output mt-1" style="border-top:0;">${esc((ms.stage4Result && (ms.stage4Result.stdout + ms.stage4Result.stderr)) || "")}</pre></div>
            </div>
            <div id="s4-explain-box" class="callout callout-bedside mt-2" ${ms.stage4Result ? "" : "hidden"}>
              <strong>Why Python Did That:</strong> ${esc(s4.explanation || "")}
            </div>
          </div>
        </div>
      </section>

      <!-- STAGE 5: THESIS-ADVISOR CHECKLIST & VERBATIM JSON READINESS RECEIPT -->
      <section id="stage-5" class="card stage-card">
        <div class="section-header">
          <div>
            <span class="section-kicker">Stage 5 · Antigravity 2.0 Oral Grill Hand-Off</span>
            <h2 class="section-title">Thesis-Advisor PASS/FAIL Audit &amp; JSON Readiness Receipt</h2>
          </div>
          <span class="badge" id="s5-badge">Locked</span>
        </div>
        <div class="stage-lock-banner" data-lock-banner="5">🔒 Locked — Run Stage 4 Paradox Lab first to export your Readiness Receipt.</div>
        <div data-stage-body="5" hidden class="grid-2">
          <div class="stack" style="gap:0.6rem;">
            <p class="text-sm muted mb-0">Mark each invariant honestly. Any item marked <strong>FAIL</strong> (plus multi-attempt retries) automatically appends to <code>flagged_for_personal_bug_log</code> for your laptop Examiner's Oral Grill:</p>
            ${s5.map((c) => {
              const cur = ms.stage5Checklist[c.id] || "PASS";
              return `
                <div class="audit-row">
                  <span class="text-sm" style="flex:1; min-width:200px;">${esc(c.label)}</span>
                  <div class="seg-group">
                    <button type="button" class="seg-btn ${cur === "PASS" ? "is-active" : ""}" data-tone="safe" data-audit-id="${esc(c.id)}" data-audit-val="PASS">PASS</button>
                    <button type="button" class="seg-btn ${cur === "FAIL" ? "is-active" : ""}" data-tone="bug" data-audit-id="${esc(c.id)}" data-audit-val="FAIL">FAIL</button>
                  </div>
                </div>`;
            }).join("")}
          </div>

          <div class="card-sub">
            <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:0.5rem;">
              <strong class="text-sm">Verbatim JSON Readiness Receipt</strong>
              <div style="display:flex; gap:0.4rem;">
                <button type="button" id="copy-json-receipt" class="btn btn-sm btn-primary">Copy JSON Receipt</button>
                <button type="button" id="dl-json-receipt" class="btn btn-sm btn-emerald">Download .json</button>
              </div>
            </div>
            <pre id="json-receipt-box" class="code-block mt-2" style="max-height:360px; overflow:auto;"></pre>
          </div>
        </div>
      </section>
    `;

    // Helper: Update Stage lock visibility without wiping inputs or S Pen canvas
    let spenController = null;
    function syncStageLocks() {
      for (let st = 1; st <= 5; st++) {
        const card = document.getElementById(`stage-${st}`);
        const banner = card.querySelector(`[data-lock-banner="${st}"]`);
        const body = card.querySelector(`[data-stage-body="${st}"]`);
        const open = ms.unlockedStage >= st;
        card.classList.toggle("is-locked", !open);
        if (banner) banner.hidden = open;
        if (body) body.hidden = !open;
        const badge = document.getElementById(`s${st}-badge`);
        if (badge) {
          badge.textContent = ms.unlockedStage > st ? "Completed" : (open ? "Unlocked" : "Locked");
          badge.className = "badge " + (ms.unlockedStage > st ? "badge-live" : (open ? "badge-cyan" : ""));
        }
      }
      const g0Badge = document.getElementById("g0-badge");
      if (g0Badge) {
        g0Badge.textContent = ms.unlockedStage >= 1 ? "Committed ✓" : "Required to unlock Stage 1";
        g0Badge.className = "badge " + (ms.unlockedStage >= 1 ? "badge-live" : "badge-amber");
      }
      root.querySelectorAll("[data-rail]").forEach((pill) => {
        const idx = Number(pill.getAttribute("data-rail"));
        pill.classList.toggle("is-done", ms.unlockedStage > idx);
        pill.classList.toggle("is-unlocked", ms.unlockedStage === idx);
      });

      if (ms.unlockedStage >= 1) {
        if (hasLessons) {
          const activePanel = root.querySelector(`[data-lesson-panel="${ms.stage1ActiveLesson}"]`);
          const canvasHost = activePanel && activePanel.querySelector("[data-inline-canvas]");
          if (canvasHost && typeof canvasHost._studioRedraw === "function") canvasHost._studioRedraw();
        } else {
          const legacyHost = document.getElementById("canvas-widget-host");
          if (legacyHost && typeof legacyHost._studioRedraw === "function") legacyHost._studioRedraw();
        }
      }

      if (ms.unlockedStage >= 2 && !spenController) {
        spenController = window.SPenCanvas.attach(
          document.getElementById("spen-stage2-canvas"),
          document.getElementById("spen-toolbar")
        );
      } else if (spenController && ms.unlockedStage >= 2) {
        spenController.resize();
      }

      if (ms.stage2Passed) {
        const box = document.getElementById("s2-derivation-box");
        const lbl = document.getElementById("s2-blur-label");
        if (box) box.classList.remove("is-blurred");
        if (lbl) lbl.textContent = "✓ Verified Derivation Unlocked:";
      }

      updateReceiptBox();
    }

    function updateReceiptBox() {
      const box = document.getElementById("json-receipt-box");
      if (!box) return;
      const flags = [];
      if (ms.stage2Attempts > 1) flags.push(`Stage 2 math required ${ms.stage2Attempts} attempts`);
      s3.forEach((b) => {
        const bst = ms.bugs[b.id];
        if (bst && bst.attempts > 1) flags.push(`${b.id}: required ${bst.attempts} attempts to resolve`);
      });
      s5.forEach((c) => {
        if ((ms.stage5Checklist[c.id] || "PASS") === "FAIL") flags.push(`Thesis-Advisor FAIL flag: ${c.label}`);
      });

      const receipt = {
        module_id: spec.module_id,
        completed_at: new Date().toISOString(),
        gate0_answers: (spec.gate0_cold_recall || []).map((q) => ({
          id: q.id,
          learner_response: ms.gate0Answers[q.id] || ""
        })),
        stage1_lessons_passed: hasLessons ? lessons.filter((l) => ms.stage1LessonChecks[l.id] && ms.stage1LessonChecks[l.id].passed).length : 1,
        stage2_math_attempts: ms.stage2Attempts || 1,
        stage3_eipe_diagnoses: s3.map((b) => ({
          id: b.id,
          learner_eipe: (ms.bugs[b.id] && ms.bugs[b.id].eipe) || "",
          passed_tests: Boolean(ms.bugs[b.id] && ms.bugs[b.id].passed)
        })),
        stage4_paradox_prediction: ms.stage4Prediction || "",
        flagged_for_personal_bug_log: flags
      };
      box.textContent = JSON.stringify(receipt, null, 2);
    }

    // Wire Gate 0
    root.querySelectorAll("[data-g0-input]").forEach((ta) => {
      ta.addEventListener("input", () => {
        ms.gate0Answers[ta.getAttribute("data-g0-input")] = ta.value;
        saveStore();
      });
    });
    document.getElementById("g0-commit-btn").addEventListener("click", () => {
      const qs = spec.gate0_cold_recall || [];
      const allFilled = qs.every((q) => (ms.gate0Answers[q.id] || "").trim().length >= 8);
      const msgEl = document.getElementById("g0-msg");
      if (!allFilled) {
        msgEl.style.color = "var(--rose)";
        msgEl.textContent = "Write at least 8 characters in every closed-book recall prompt before unlocking Stage 1.";
        return;
      }
      qs.forEach((q) => {
        const rub = root.querySelector(`[data-g0-rubric="${q.id}"]`);
        if (rub) rub.hidden = false;
      });
      if (ms.unlockedStage < 1) ms.unlockedStage = 1;
      saveStore();
      msgEl.style.color = "var(--emerald)";
      msgEl.textContent = "Recall committed to Receipt. Stage 1 unlocked!";
      syncStageLocks();
    });

    // Wire Stage 1 Steppers (shared by v2.0 and v2.1)
    root.querySelectorAll("[data-stepper-next]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const box = btn.closest("[data-stepper]");
        const hiddenStep = box.querySelector(".step-item[hidden]");
        if (hiddenStep) {
          hiddenStep.hidden = false;
          hiddenStep.classList.add("step-done");
          renderMath(hiddenStep);
        }
        if (!box.querySelector(".step-item[hidden]")) btn.textContent = "All Steps Unlocked ✓";
        ms.stage1Interacted = true;
        saveStore();
      });
    });

    if (hasLessons) {
      function selectLesson(idx) {
        if (idx < 0 || idx >= lessons.length) return;
        ms.stage1ActiveLesson = idx;
        saveStore();
        root.querySelectorAll("[data-lesson-tab]").forEach((t) => {
          const ti = Number(t.getAttribute("data-lesson-tab"));
          t.setAttribute("aria-selected", ti === idx ? "true" : "false");
          if (ti === idx) t.scrollIntoView({ block: "nearest", inline: "nearest" });
        });
        root.querySelectorAll("[data-lesson-panel]").forEach((p) => {
          const pi = Number(p.getAttribute("data-lesson-panel"));
          p.hidden = pi !== idx;
          if (pi === idx) {
            renderMath(p);
            const ch = p.querySelector("[data-inline-canvas]");
            if (ch && typeof ch._studioRedraw === "function") ch._studioRedraw();
          }
        });
        const stage1Card = document.getElementById("stage-1");
        if (stage1Card) stage1Card.scrollIntoView({ behavior: "smooth", block: "start" });
      }

      function syncLessonUnlockUI() {
        root.querySelectorAll("[data-lesson-tab]").forEach((t) => {
          const ti = Number(t.getAttribute("data-lesson-tab"));
          const ls = lessons[ti];
          const passed = Boolean(ms.stage1LessonChecks[ls.id] && ms.stage1LessonChecks[ls.id].passed);
          const unlocked = ti === 0 || Boolean(ms.stage1LessonChecks[lessons[ti - 1].id] && ms.stage1LessonChecks[lessons[ti - 1].id].passed) || ms.unlockedStage >= 2;
          t.disabled = !unlocked;
          t.classList.toggle("is-done", passed);
          const st = t.querySelector(".lesson-tab-status");
          if (st) st.textContent = passed ? "✓" : (unlocked ? "Open" : "🔒");
        });
        const s1Btn = document.getElementById("s1-unlock-btn");
        if (s1Btn) s1Btn.disabled = !(allLessonsPassed() || ms.unlockedStage >= 2);
      }

      root.querySelectorAll("[data-lesson-tab]").forEach((tab) => {
        tab.addEventListener("click", () => {
          if (tab.disabled) return;
          selectLesson(Number(tab.getAttribute("data-lesson-tab")));
        });
      });

      root.querySelectorAll("[data-lesson-prev]").forEach((b) => {
        b.addEventListener("click", () => selectLesson(Number(b.getAttribute("data-lesson-prev")) - 1));
      });
      root.querySelectorAll("[data-lesson-next]").forEach((b) => {
        b.addEventListener("click", () => selectLesson(Number(b.getAttribute("data-lesson-next")) + 1));
      });

      lessons.forEach((ls) => {
        if (ls.inline_canvas) {
          const host = root.querySelector(`[data-inline-canvas="${ls.id}"]`);
          if (host) {
            window.StudioCanvasWidgets.mount(host, ls.inline_canvas, () => {
              ms.stage1Interacted = true;
              saveStore();
            });
          }
        }
        if (ls.inline_twin_trace) {
          root.querySelectorAll(`[data-itwin-btn="${ls.id}"]`).forEach((btn) => {
            btn.addEventListener("click", () => {
              const mode = btn.getAttribute("data-itwin-mode");
              const box = root.querySelector(`[data-itwin-code="${ls.id}"]`);
              if (box) box.textContent = mode === "true" ? (ls.inline_twin_trace.true_code || "") : (ls.inline_twin_trace.leaked_code || "");
              root.querySelectorAll(`[data-itwin-btn="${ls.id}"]`).forEach((b) => b.classList.toggle("is-active", b.getAttribute("data-itwin-mode") === mode));
              ms.stage1Interacted = true;
              saveStore();
            });
          });
        }
      });

      root.querySelectorAll("[data-demo-run]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          const id = btn.getAttribute("data-demo-run");
          const ed = root.querySelector(`[data-demo-editor="${id}"]`);
          const out = root.querySelector(`[data-demo-out="${id}"]`);
          if (!ed || !out) return;
          out.style.color = "var(--cyan)";
          out.textContent = "Executing in Pyodide Web Worker...";
          const res = await runInPyodideWorker(ed.value, "", () => {
            out.textContent = "Booting Pyodide + NumPy Web Worker (~2-4s first run)...";
          });
          out.style.color = res.ok ? "var(--emerald)" : "var(--rose)";
          out.textContent = res.ok
            ? `${res.stdout || "(executed cleanly)"}\n[${res.elapsedMs} ms — Web Worker]`
            : `${res.stdout || ""}\n${res.stderr || "Execution error"}`;
          ms.stage1Interacted = true;
          saveStore();
        });
      });

      root.querySelectorAll("[data-copy-ask]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          const id = btn.getAttribute("data-copy-ask");
          const ls = lessons.find((x) => x.id === id);
          if (!ls) return;
          const txt = `Module ${spec.module_id} — Sub-Lesson ${ls.code}: ${ls.title}\nQuestion: Explain why step [describe what puzzled you] works intuitively using clinical examples and tiny 2x2 numbers.`;
          try {
            await navigator.clipboard.writeText(txt);
            const prev = btn.textContent;
            btn.textContent = "Copied Context ✓";
            setTimeout(() => { btn.textContent = prev; }, 1800);
          } catch {}
        });
      });

      root.querySelectorAll("[data-mc-lesson]").forEach((optBtn) => {
        optBtn.addEventListener("click", () => {
          const id = optBtn.getAttribute("data-mc-lesson");
          const chosen = Number(optBtn.getAttribute("data-mc-idx"));
          const idx = lessons.findIndex((x) => x.id === id);
          const ls = lessons[idx];
          if (!ls || !ls.micro_check) return;
          const mc = ls.micro_check;
          const isRight = chosen === mc.correct_index;

          root.querySelectorAll(`[data-mc-lesson="${id}"]`).forEach((b) => {
            const bi = Number(b.getAttribute("data-mc-idx"));
            b.classList.remove("is-correct", "is-wrong");
            if (bi === chosen) b.classList.add(isRight ? "is-correct" : "is-wrong");
          });

          const fb = root.querySelector(`[data-mc-fb="${id}"]`);
          if (fb) {
            fb.hidden = false;
            fb.className = `callout ${isRight ? "callout-bedside" : "callout-danger"}`;
            fb.innerHTML = (mc.feedback && mc.feedback[chosen]) || (isRight ? "Correct!" : "Review the step above and try again.");
            renderMath(fb);
          }

          const st = root.querySelector(`[data-mc-status="${id}"]`);
          if (st) st.textContent = isRight ? "Passed ✓" : "Re-check & try again";

          if (isRight) {
            ms.stage1LessonChecks[id] = { passed: true, chosenIndex: chosen };
            ms.stage1Interacted = true;
            const nextBtn = root.querySelector(`[data-lesson-next="${idx}"]`);
            if (nextBtn) nextBtn.disabled = false;
            syncLessonUnlockUI();
            saveStore();
            updateReceiptBox();
          }
        });
      });

      syncLessonUnlockUI();
    } else {
      if (s1.canvas_widget) {
        window.StudioCanvasWidgets.mount(document.getElementById("canvas-widget-host"), s1.canvas_widget, () => {
          ms.stage1Interacted = true;
          saveStore();
        });
      }

      const twinBox = document.getElementById("twin-code-box");
      function setTwin(mode) {
        const tt = s1.twin_trace || {};
        if (twinBox) twinBox.textContent = mode === "true" ? (tt.true_code || "") : (tt.leaked_code || "");
        root.querySelectorAll("[data-twin]").forEach((b) => b.classList.toggle("is-active", b.getAttribute("data-twin") === mode));
        if (mode === "true") { ms.stage1Interacted = true; saveStore(); }
      }
      setTwin("leaked");
      root.querySelectorAll("[data-twin]").forEach((b) => b.addEventListener("click", () => setTwin(b.getAttribute("data-twin"))));
    }

    document.getElementById("s1-unlock-btn").addEventListener("click", () => {
      if (hasLessons && !allLessonsPassed() && ms.unlockedStage < 2) {
        const msg = document.getElementById("s1-msg");
        if (msg) {
          msg.style.color = "var(--rose)";
          msg.textContent = "Pass every sub-lesson 15-sec micro-check first to unlock Stage 2.";
        }
        return;
      }
      if (ms.unlockedStage < 2) ms.unlockedStage = 2;
      saveStore();
      document.getElementById("s1-msg").style.color = "var(--emerald)";
      document.getElementById("s1-msg").textContent = "Stage 2 S Pen Math Gate unlocked!";
      syncStageLocks();
    });

    // Wire Stage 2 Numeric Lock
    document.getElementById("s2-verify-btn").addEventListener("click", () => {
      ms.stage2Attempts = (ms.stage2Attempts || 0) + 1;
      const locks = s2.numeric_locks || [];
      let allOk = true;
      for (const lk of locks) {
        const inp = root.querySelector(`[data-num-lock="${lk.id}"]`);
        const val = inp ? parseFloat(inp.value) : NaN;
        if (Number.isNaN(val) || Math.abs(val - lk.target) > (lk.tolerance || 0.01)) {
          allOk = false;
        }
      }
      const msg = document.getElementById("s2-msg");
      if (!allOk) {
        saveStore();
        msg.style.color = "var(--rose)";
        msg.textContent = `Attempt ${ms.stage2Attempts} off target — sketch again on the S Pen pad!`;
        updateReceiptBox();
        return;
      }
      ms.stage2Passed = true;
      if (ms.unlockedStage < 3) ms.unlockedStage = 3;
      saveStore();
      msg.style.color = "var(--emerald)";
      msg.textContent = "Exact match! Derivation unblurred & Stage 3 unlocked.";
      syncStageLocks();
      renderMath(document.getElementById("s2-derivation-box"));
    });

    // Wire Stage 3 Bug Hunts
    function checkAllStage3Passed() {
      if (s3.length > 0 && s3.every((b) => ms.bugs[b.id] && ms.bugs[b.id].passed)) {
        if (ms.unlockedStage < 4) ms.unlockedStage = 4;
        saveStore();
        syncStageLocks();
      }
    }

    s3.forEach((b) => {
      if (!ms.bugs[b.id]) ms.bugs[b.id] = { tappedLines: [], eipe: "", code: b.buggy_code, passed: false, attempts: 0 };
      const bst = ms.bugs[b.id];
      if (bst.passed) {
        const sb = root.querySelector(`[data-bug-status="${b.id}"]`);
        if (sb) { sb.textContent = "PASSED ✓"; sb.className = "badge badge-live"; }
      }
      (bst.tappedLines || []).forEach((ln) => {
        const btn = root.querySelector(`[data-tap-bug="${b.id}"][data-tap-line="${ln}"]`);
        if (btn && (b.buggy_lines || []).includes(ln)) btn.classList.add("state-hit");
      });
    });

    root.querySelectorAll("[data-tap-bug]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.getAttribute("data-tap-bug");
        const ln = Number(btn.getAttribute("data-tap-line"));
        const bug = s3.find((x) => x.id === id);
        const bst = ms.bugs[id];
        if (!bst.tappedLines.includes(ln)) bst.tappedLines.push(ln);
        const isHit = (bug.buggy_lines || []).includes(ln);
        btn.classList.add(isHit ? "state-hit" : "state-wrong");
        const sb = root.querySelector(`[data-bug-status="${id}"]`);
        if (sb && !bst.passed) {
          sb.textContent = isHit ? `Line ${ln} flagged — write EiPE & pass tests` : `Line ${ln} looks fine`;
          sb.className = isHit ? "badge badge-cyan" : "badge badge-rose";
        }
        saveStore();
      });
    });

    root.querySelectorAll("[data-bug-eipe]").forEach((ta) => {
      ta.addEventListener("input", () => {
        const id = ta.getAttribute("data-bug-eipe");
        ms.bugs[id].eipe = ta.value;
        saveStore();
        updateReceiptBox();
      });
    });

    root.querySelectorAll("[data-bug-editor]").forEach((ta) => {
      ta.addEventListener("input", () => {
        ms.bugs[ta.getAttribute("data-bug-editor")].code = ta.value;
        saveStore();
      });
    });

    root.querySelectorAll("[data-bug-run]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = btn.getAttribute("data-bug-run");
        const bug = s3.find((x) => x.id === id);
        const bst = ms.bugs[id];
        const outEl = root.querySelector(`[data-bug-out="${id}"]`);
        const sb = root.querySelector(`[data-bug-status="${id}"]`);

        const hitTap = (bug.buggy_lines || []).some((ln) => (bst.tappedLines || []).includes(ln));
        if (!hitTap) {
          outEl.style.color = "var(--amber)";
          outEl.textContent = "Step A required first: tap the buggy line(s) in the code snippet above.";
          return;
        }
        if ((bst.eipe || "").trim().length < 12) {
          outEl.style.color = "var(--amber)";
          outEl.textContent = "Step B required first: write a plain-English EiPE diagnosis (>= 12 chars).";
          return;
        }

        bst.attempts = (bst.attempts || 0) + 1;
        outEl.style.color = "var(--cyan)";
        outEl.textContent = "Running in Pyodide Web Worker...";
        const res = await runInPyodideWorker(bst.code, bug.hidden_assert_code || "", () => {
          outEl.textContent = "Booting Pyodide + NumPy Web Worker (~2-4s first run)...";
        });
        const passed = res.ok && res.assertsPassed;
        bst.passed = passed;
        outEl.style.color = passed ? "var(--emerald)" : "var(--rose)";
        outEl.textContent = passed
          ? `HIDDEN TESTS PASSED (${res.elapsedMs} ms — Web Worker)\n${res.stdout || ""}`
          : `${res.stdout || ""}\n${res.stderr || "Assertion failed"}`;
        if (sb) {
          sb.textContent = passed ? "PASSED ✓" : `Attempt ${bst.attempts} Failed`;
          sb.className = passed ? "badge badge-live" : "badge badge-rose";
        }
        saveStore();
        checkAllStage3Passed();
        updateReceiptBox();
      });
    });

    // Fallback for numpy_toy mode
    root.querySelectorAll("[data-bug-rubric-pass]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.getAttribute("data-bug-rubric-pass");
        const bug = s3.find((x) => x.id === id);
        const bst = ms.bugs[id];
        const hitTap = (bug.buggy_lines || []).some((ln) => (bst.tappedLines || []).includes(ln));
        if (!hitTap || (bst.eipe || "").trim().length < 12) return;
        bst.passed = true;
        const sb = root.querySelector(`[data-bug-status="${id}"]`);
        if (sb) { sb.textContent = "PASSED ✓"; sb.className = "badge badge-live"; }
        saveStore();
        checkAllStage3Passed();
      });
    });

    // Wire Stage 4 Paradox Lab
    const s4Input = document.getElementById("s4-pred-input");
    const s4RunBtn = document.getElementById("s4-run-btn");
    s4Input.addEventListener("input", () => {
      ms.stage4Prediction = s4Input.value;
      saveStore();
      updateReceiptBox();
    });
    document.getElementById("s4-lock-pred-btn").addEventListener("click", () => {
      if ((s4Input.value || "").trim().length < 5) {
        s4Input.placeholder = "Write at least 5 characters predicting the output!";
        return;
      }
      ms.stage4Prediction = s4Input.value;
      ms.stage4PredLocked = true;
      s4RunBtn.disabled = false;
      saveStore();
      updateReceiptBox();
    });
    s4RunBtn.addEventListener("click", async () => {
      const actualEl = document.getElementById("s4-actual-view");
      document.getElementById("s4-diff-box").hidden = false;
      document.getElementById("s4-pred-view").textContent = ms.stage4Prediction;
      actualEl.textContent = "Running in Pyodide Worker...";
      const res = await runInPyodideWorker(s4.code || "", "", () => {
        actualEl.textContent = "Booting Pyodide Worker...";
      });
      ms.stage4Result = res;
      actualEl.style.color = res.ok ? "var(--emerald)" : "var(--rose)";
      actualEl.textContent = `${res.stdout || ""}${res.stderr ? "\n" + res.stderr : ""}\n[${res.elapsedMs} ms — Web Worker]`;
      document.getElementById("s4-explain-box").hidden = false;
      if (ms.unlockedStage < 5) ms.unlockedStage = 5;
      saveStore();
      syncStageLocks();
    });

    // Wire Stage 5 Checklist & JSON Export
    root.querySelectorAll("[data-audit-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const cid = btn.getAttribute("data-audit-id");
        const val = btn.getAttribute("data-audit-val");
        ms.stage5Checklist[cid] = val;
        root.querySelectorAll(`[data-audit-id="${cid}"]`).forEach((b) => {
          b.classList.toggle("is-active", b.getAttribute("data-audit-val") === val);
        });
        saveStore();
        updateReceiptBox();
      });
    });

    document.getElementById("copy-json-receipt").addEventListener("click", async () => {
      const txt = document.getElementById("json-receipt-box").textContent;
      try {
        await navigator.clipboard.writeText(txt);
        const btn = document.getElementById("copy-json-receipt");
        btn.textContent = "Copied JSON ✓";
        setTimeout(() => { btn.textContent = "Copy JSON Receipt"; }, 1800);
      } catch {}
    });

    document.getElementById("dl-json-receipt").addEventListener("click", () => {
      const txt = document.getElementById("json-receipt-box").textContent;
      const blob = new Blob([txt], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `readiness_receipt_${slug}.json`;
      a.click();
      URL.revokeObjectURL(url);
    });

    document.getElementById("reset-mod-btn").addEventListener("click", () => {
      if (!confirm(`Reset all saved stages for Module ${spec.module_id}?`)) return;
      delete store.modules[moduleId];
      saveStore();
      renderCartridge(moduleId);
    });

    // Wire Pin Buttons
    root.querySelectorAll("[data-pin-json]").forEach((btn) => {
      btn.addEventListener("click", () => togglePin(JSON.parse(btn.getAttribute("data-pin-json"))));
    });
    syncPinButtons();
    syncStageLocks();
    renderMath(root);
  }

  /* ================= Router & Boot ================= */
  function route() {
    const hash = window.location.hash || "";
    const match = hash.match(/module=([0-9.]+)/);
    if (match) renderCartridge(match[1]);
    else renderHub();
  }

  document.getElementById("cache-wasm-btn")?.addEventListener("click", cachePyodideOffline);
  window.addEventListener("hashchange", route);
  initPWA();
  route();
})();
