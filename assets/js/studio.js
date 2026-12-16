/* Clinical AI Studio Core Runtime — State, Pin Deck, S Pen Scratchpad, Local Pyodide & PWA */
(function () {
  "use strict";

  const STORAGE_KEY = "clinical_ai_studio_v1";
  const DEFAULT_STATE = {
    pinned: [],
    completedModules: [],
    module301: {
      stepsUnlocked: 1,
      matStepsUnlocked: 1,
      simInteracted: false,
      transformVisited: [],
      twinSeen: false,
      bugs: {},
      pyRun: false,
      specChecks: {}
    },
    module311: {
      coldRecallDone: [],
      mathGatePassed: false,
      twinTraceSeen: false,
      bugs: {},
      paradoxRun: false,
      specChecks: {}
    }
  };

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return structuredClone(DEFAULT_STATE);
      const parsed = JSON.parse(raw);
      return {
        ...structuredClone(DEFAULT_STATE),
        ...parsed,
        module301: { ...structuredClone(DEFAULT_STATE.module301), ...(parsed.module301 || {}) },
        module311: { ...structuredClone(DEFAULT_STATE.module311), ...(parsed.module311 || {}) }
      };
    } catch {
      return structuredClone(DEFAULT_STATE);
    }
  }

  function saveState(state) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore storage quota errors cleanly
    }
  }

  const state = loadState();

  function renderMath(target = document.body) {
    if (typeof window.renderMathInElement === "function") {
      window.renderMathInElement(target, {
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

  // Register Service Worker & wire Offline Warmup
  function initPWA(swPath = "./sw.js") {
    if (!("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register(swPath).catch(() => {});
    navigator.serviceWorker.addEventListener("message", (evt) => {
      if (evt.data && evt.data.type === "PYODIDE_CACHED") {
        const badge = document.getElementById("offline-cache-status");
        if (badge) {
          badge.textContent = evt.data.ok
            ? "Offline Ready (KaTeX + Pyodide NumPy Cached)"
            : "Offline shell cached (tap Run NumPy online once to cache WASM)";
          badge.className = evt.data.ok ? "badge badge-live" : "badge badge-amber";
        }
      }
    });
  }

  function cachePyodideForOffline() {
    if (!("serviceWorker" in navigator) || !navigator.serviceWorker.controller) {
      const badge = document.getElementById("offline-cache-status");
      if (badge) badge.textContent = "Reload once after install to activate offline WASM caching";
      return;
    }
    const badge = document.getElementById("offline-cache-status");
    if (badge) badge.textContent = "Caching 24 MB local NumPy WASM for Airplane Mode...";
    navigator.serviceWorker.controller.postMessage({ type: "CACHE_PYODIDE" });
  }

  // Pinned Invariants Deck
  function isPinned(id) {
    return state.pinned.some((item) => item.id === id);
  }

  function togglePin(item) {
    const idx = state.pinned.findIndex((p) => p.id === item.id);
    if (idx >= 0) {
      state.pinned.splice(idx, 1);
    } else {
      state.pinned.unshift(item);
    }
    saveState(state);
    syncPinButtons();
    document.dispatchEvent(new CustomEvent("studio:pins-changed", { detail: state.pinned }));
  }

  function syncPinButtons() {
    document.querySelectorAll("[data-pin-id]").forEach((btn) => {
      const id = btn.getAttribute("data-pin-id");
      const active = isPinned(id);
      btn.setAttribute("aria-pressed", active ? "true" : "false");
      btn.textContent = active ? "★ Pinned" : "☆ Pin Invariant";
    });
  }

  function initPinButtons() {
    document.querySelectorAll("[data-pin-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
        togglePin({
          id: btn.getAttribute("data-pin-id"),
          module: btn.getAttribute("data-pin-module") || "Module 3.1.1",
          title: btn.getAttribute("data-pin-title") || "Clinical Invariant",
          summary: btn.getAttribute("data-pin-summary") || ""
        });
      });
    });
    syncPinButtons();
  }

  // Fallback for browsers without hidden="until-found"
  function initSearchableDisclosures() {
    if (!("onbeforematch" in HTMLElement.prototype)) {
      document.querySelectorAll('[hidden="until-found"]').forEach((el) => {
        el.removeAttribute("hidden");
      });
    } else {
      document.querySelectorAll('[hidden="until-found"]').forEach((el) => {
        el.addEventListener("beforematch", () => {
          const ctrlId = el.getAttribute("aria-labelledby");
          if (ctrlId) {
            const btn = document.getElementById(ctrlId);
            if (btn) btn.setAttribute("aria-expanded", "true");
          }
        });
      });
    }
  }

  // S Pen Dot-Grid Scratchpad (PointerEvents)
  function initSPenPad(canvasId, undoId, clearId, colorSelector) {
    const canvas = document.getElementById(canvasId);
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    let strokes = [];
    let current = null;
    let activeColor = "#38BDF8";

    function resize() {
      const rect = canvas.getBoundingClientRect();
      if (!rect.width) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(rect.width * dpr);
      canvas.height = Math.round(260 * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      redraw();
    }

    function redraw() {
      const rect = canvas.getBoundingClientRect();
      ctx.clearRect(0, 0, rect.width, 260);
      for (const stroke of strokes) {
        if (stroke.pts.length < 2) continue;
        ctx.strokeStyle = stroke.color;
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        for (let i = 1; i < stroke.pts.length; i++) {
          const prev = stroke.pts[i - 1];
          const curr = stroke.pts[i];
          ctx.lineWidth = Math.max(1.6, Math.min(5.2, (curr.p || 0.5) * 4.5));
          ctx.beginPath();
          ctx.moveTo(prev.x, prev.y);
          ctx.lineTo(curr.x, curr.y);
          ctx.stroke();
        }
      }
    }

    function posFromEvent(e) {
      const rect = canvas.getBoundingClientRect();
      return {
        x: e.clientX - rect.left,
        y: e.clientY - rect.top,
        p: e.pointerType === "pen" ? e.pressure || 0.6 : 0.55
      };
    }

    canvas.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      canvas.setPointerCapture(e.pointerId);
      current = { color: activeColor, pts: [posFromEvent(e)] };
      strokes.push(current);
    });

    canvas.addEventListener("pointermove", (e) => {
      if (!current) return;
      e.preventDefault();
      const pt = posFromEvent(e);
      const prev = current.pts[current.pts.length - 1];
      current.pts.push(pt);
      ctx.strokeStyle = current.color;
      ctx.lineCap = "round";
      ctx.lineWidth = Math.max(1.6, Math.min(5.2, (pt.p || 0.5) * 4.5));
      ctx.beginPath();
      ctx.moveTo(prev.x, prev.y);
      ctx.lineTo(pt.x, pt.y);
      ctx.stroke();
    });

    const endStroke = () => { current = null; };
    canvas.addEventListener("pointerup", endStroke);
    canvas.addEventListener("pointercancel", endStroke);

    document.getElementById(undoId)?.addEventListener("click", () => {
      strokes.pop();
      redraw();
    });
    document.getElementById(clearId)?.addEventListener("click", () => {
      strokes = [];
      redraw();
    });
    document.querySelectorAll(colorSelector).forEach((btn) => {
      btn.addEventListener("click", () => {
        activeColor = btn.getAttribute("data-pen-color") || "#38BDF8";
        document.querySelectorAll(colorSelector).forEach((b) => b.classList.remove("is-active"));
        btn.classList.add("is-active");
      });
    });

    window.addEventListener("resize", resize);
    resize();
  }

  // Lazy-Loaded Local Pyodide + NumPy Engine
  let pyodidePromise = null;

  async function ensurePyodide(vendorBase, statusEl) {
    if (pyodidePromise) return pyodidePromise;
    pyodidePromise = (async () => {
      if (statusEl) statusEl.textContent = "Booting local Pyodide + NumPy WebAssembly (~2-4s first run)...";
      if (typeof window.loadPyodide !== "function") {
        await new Promise((resolve, reject) => {
          const s = document.createElement("script");
          s.src = vendorBase + "pyodide.js";
          s.onload = resolve;
          s.onerror = () => reject(new Error("Could not load local pyodide.js"));
          document.head.appendChild(s);
        });
      }
      const py = await window.loadPyodide({ indexURL: vendorBase });
      await py.loadPackage(["numpy"]);
      if (statusEl) statusEl.textContent = "Local NumPy WASM Ready (100% Client-Side)";
      return py;
    })().catch((err) => {
      pyodidePromise = null;
      throw err;
    });
    return pyodidePromise;
  }

  async function runPythonSnippet({ vendorBase, code, outputEl, statusEl }) {
    const t0 = performance.now();
    try {
      const py = await ensurePyodide(vendorBase, statusEl);
      let stdout = "";
      let stderr = "";
      py.setStdout({ batched: (msg) => { stdout += msg + "\n"; } });
      py.setStderr({ batched: (msg) => { stderr += msg + "\n"; } });
      await py.runPythonAsync(code);
      const dt = Math.round(performance.now() - t0);
      outputEl.style.color = stderr ? "var(--rose)" : "var(--emerald)";
      outputEl.textContent = (stdout || "(executed with no stdout)") + (stderr ? "\nSTDERR:\n" + stderr : "") + `\n[Executed in ${dt} ms — Local WASM]`;
      return { ok: !stderr, stdout, stderr };
    } catch (err) {
      outputEl.style.color = "var(--rose)";
      outputEl.textContent = "Execution error:\n" + (err && err.message ? err.message : String(err));
      return { ok: false };
    }
  }

  window.ClinicalStudio = {
    state,
    saveState,
    renderMath,
    initPWA,
    cachePyodideForOffline,
    initPinButtons,
    initSearchableDisclosures,
    initSPenPad,
    runPythonSnippet
  };
})();
