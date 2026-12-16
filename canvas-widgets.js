/* Reusable 90fps HTML5 <canvas> Simulators for Clinical AI Studio Cartridges */
(function () {
  "use strict";

  function drawArrow(ctx, x1, y1, x2, y2, color, label) {
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    if (Math.hypot(x2 - x1, y2 - y1) > 8) {
      const ang = Math.atan2(y2 - y1, x2 - x1);
      ctx.beginPath();
      ctx.moveTo(x2, y2);
      ctx.lineTo(x2 - 10 * Math.cos(ang - 0.42), y2 - 10 * Math.sin(ang - 0.42));
      ctx.lineTo(x2 - 10 * Math.cos(ang + 0.42), y2 - 10 * Math.sin(ang + 0.42));
      ctx.closePath();
      ctx.fill();
    }
    if (label) {
      ctx.font = "bold 12px ui-monospace, monospace";
      ctx.fillText(label, x2 + 6, y2 - 6);
    }
  }

  function renderMath(el) {
    if (typeof window.renderMathInElement === "function" && el) {
      window.renderMathInElement(el, {
        delimiters: [
          { left: "$$", right: "$$", display: true },
          { left: "$", right: "$", display: false }
        ],
        throwOnError: false
      });
    }
  }

  /* Widget 1: Module 3.0.1 — 2D Vector Dot Product + 2x2 Linear Transform Grid */
  function mountVectorAndTransform(hostEl, widgetSpec, onInteract) {
    const startTab = (widgetSpec && widgetSpec.initialTab === "tf") ? "tf" : "dot";
    hostEl.innerHTML = `
      <div class="stack" style="gap:0.9rem;">
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:0.5rem;">
          <span class="badge badge-cyan">Interactive Geometry Lab</span>
          <div class="seg-group">
            <button type="button" class="seg-btn ${startTab === "dot" ? "is-active" : ""}" data-tone="cyan" data-vtab="dot">1. Patient Dot Product &amp; Angle</button>
            <button type="button" class="seg-btn ${startTab === "tf" ? "is-active" : ""}" data-tone="cyan" data-vtab="tf">2. 2×2 Transform, Det &amp; Eigen Preview</button>
          </div>
        </div>

        <div data-vpanel="dot" ${startTab === "dot" ? "" : "hidden"} class="stack" style="gap:0.75rem;">
          <div class="canvas-box"><canvas data-vec-canvas class="sim-canvas"></canvas></div>
          <div class="grid-2" style="gap:0.65rem;">
            <div class="slider-row">
              <label class="slider-label"><span>Patient A: ($a_1$, $a_2$)</span><code data-lbl-a>[3.0, 1.0]</code></label>
              <input data-sl="ax" type="range" min="-4" max="4" step="0.5" value="3" />
              <input data-sl="ay" type="range" min="-4" max="4" step="0.5" value="1" />
            </div>
            <div class="slider-row">
              <label class="slider-label"><span>Patient B: ($b_1$, $b_2$)</span><code data-lbl-b>[1.0, 3.0]</code></label>
              <input data-sl="bx" type="range" min="-4" max="4" step="0.5" value="1" />
              <input data-sl="by" type="range" min="-4" max="4" step="0.5" value="3" />
            </div>
          </div>
          <div class="card-sub" data-dot-readout></div>
        </div>

        <div data-vpanel="tf" ${startTab === "tf" ? "" : "hidden"} class="stack" style="gap:0.75rem;">
          <div class="seg-group">
            <button type="button" class="seg-btn is-active" data-tone="cyan" data-tf="id">Identity $I$</button>
            <button type="button" class="seg-btn" data-tone="safe" data-tf="stretch">Stretch</button>
            <button type="button" class="seg-btn" data-tone="cyan" data-tf="shear">Shear</button>
            <button type="button" class="seg-btn" data-tone="bug" data-tf="singular">Singular ($\\det=0$)</button>
            <button type="button" class="seg-btn" data-tone="safe" data-tf="sym">Symmetric (2 Eigen Axes)</button>
          </div>
          <div class="canvas-box"><canvas data-tf-canvas class="sim-canvas"></canvas></div>
          <div class="card-sub" data-tf-readout></div>
        </div>
      </div>`;

    renderMath(hostEl);

    const vecPanel = hostEl.querySelector('[data-vpanel="dot"]');
    const tfPanel = hostEl.querySelector('[data-vpanel="tf"]');
    const vecCanvas = hostEl.querySelector("[data-vec-canvas]");
    const tfCanvas = hostEl.querySelector("[data-tf-canvas]");
    const vCtx = vecCanvas.getContext("2d");
    const tCtx = tfCanvas.getContext("2d");

    const sliders = {
      ax: hostEl.querySelector('[data-sl="ax"]'),
      ay: hostEl.querySelector('[data-sl="ay"]'),
      bx: hostEl.querySelector('[data-sl="bx"]'),
      by: hostEl.querySelector('[data-sl="by"]')
    };

    const TRANSFORMS = {
      id:       { m: [[1, 0], [0, 1]],     desc: "Identity $I$: area factor $\\det(I)=1$, space unchanged." },
      stretch:  { m: [[1.8, 0], [0, 0.7]], desc: "Stretches X by $1.8\\times$ and shrinks Y by $0.7\\times$. Area scales by $\\det = 1.26$." },
      shear:    { m: [[1, 0.9], [0, 1]],   desc: "Shear keeps area equal ($\\det=1.0$) while tilting vertical lines diagonally." },
      singular: { m: [[1.4, 1.4], [0.7, 0.7]], desc: "SINGULAR ($\\det=0$): collapses the 2D lab plane onto a 1D line — no inverse exists!" },
      sym:      { m: [[1.5, 0.6], [0.6, 1.5]], desc: "Symmetric Matrix: dashed green/violet arrows stay on their own direction lines ($A\\boldsymbol{v}=\\lambda\\boldsymbol{v}$) — geometric Eigenvectors!" }
    };
    let curTf = "id";

    function drawVec() {
      const ax = Number(sliders.ax.value), ay = Number(sliders.ay.value);
      const bx = Number(sliders.bx.value), by = Number(sliders.by.value);
      hostEl.querySelector("[data-lbl-a]").textContent = `[${ax.toFixed(1)}, ${ay.toFixed(1)}]`;
      hostEl.querySelector("[data-lbl-b]").textContent = `[${bx.toFixed(1)}, ${by.toFixed(1)}]`;

      const dot = ax * bx + ay * by;
      const nA = Math.hypot(ax, ay), nB = Math.hypot(bx, by);
      const cosT = nA * nB > 1e-9 ? Math.max(-1, Math.min(1, dot / (nA * nB))) : NaN;
      const deg = Number.isNaN(cosT) ? NaN : (Math.acos(cosT) * 180) / Math.PI;
      const ro = hostEl.querySelector("[data-dot-readout]");
      ro.innerHTML = `<div class="text-sm mono"><strong>Dot Product:</strong> $(${ax})(${bx})+(${ay})(${by}) = $ <strong style="color:var(--amber);">${dot.toFixed(2)}</strong> &nbsp;|&nbsp; $\\|A\\|_2=${nA.toFixed(2)}$, $\\|B\\|_2=${nB.toFixed(2)}$</div>
        <div class="text-sm mt-1"><strong>Cosine Similarity:</strong> <code>${Number.isNaN(cosT) ? "NaN (Zero-norm guard!)" : cosT.toFixed(3)}</code> &nbsp;|&nbsp; Angle: <strong>${Number.isNaN(deg) ? "undefined" : deg.toFixed(1) + "°"}</strong></div>`;
      renderMath(ro);

      const rect = vecCanvas.getBoundingClientRect();
      if (!rect.width) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      vecCanvas.width = Math.round(rect.width * dpr);
      vecCanvas.height = Math.round(340 * dpr);
      vCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const W = rect.width, H = 340, cx = W / 2, cy = H / 2, u = 32;
      vCtx.clearRect(0, 0, W, H);
      vCtx.strokeStyle = "#141e30"; vCtx.lineWidth = 1;
      for (let k = -8; k <= 8; k++) {
        vCtx.beginPath(); vCtx.moveTo(cx + k * u, 0); vCtx.lineTo(cx + k * u, H); vCtx.stroke();
        vCtx.beginPath(); vCtx.moveTo(0, cy - k * u); vCtx.lineTo(W, cy - k * u); vCtx.stroke();
      }
      vCtx.strokeStyle = "#334155";
      vCtx.beginPath(); vCtx.moveTo(12, cy); vCtx.lineTo(W - 12, cy);
      vCtx.moveTo(cx, 12); vCtx.lineTo(cx, H - 12); vCtx.stroke();
      drawArrow(vCtx, cx, cy, cx + ax * u, cy - ay * u, "#38BDF8", `A [${ax},${ay}]`);
      drawArrow(vCtx, cx, cy, cx + bx * u, cy - by * u, "#34D399", `B [${bx},${by}]`);
    }

    function drawTf(key) {
      curTf = key;
      const spec = TRANSFORMS[key];
      const [[a, b], [c, d]] = spec.m;
      const det = a * d - b * c;
      const isSing = Math.abs(det) < 1e-6;
      const ro = hostEl.querySelector("[data-tf-readout]");
      ro.innerHTML = `<div class="text-sm">$A = \\begin{bmatrix}${a}&${b}\\\\${c}&${d}\\end{bmatrix}, \\ \\det(A)=${det.toFixed(2)}$ <span class="badge ${isSing ? "badge-rose" : "badge-live"}">${isSing ? "Singular (Non-Invertible)" : "Invertible"}</span></div>
        <p class="text-sm muted mt-1 mb-0">${spec.desc}</p>`;
      renderMath(ro);

      const rect = tfCanvas.getBoundingClientRect();
      if (!rect.width) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      tfCanvas.width = Math.round(rect.width * dpr);
      tfCanvas.height = Math.round(340 * dpr);
      tCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const W = rect.width, H = 340, cx = W / 2, cy = H / 2, u = 40;
      tCtx.clearRect(0, 0, W, H);
      const mp = (x, y) => [cx + (a * x + b * y) * u, cy - (c * x + d * y) * u];
      tCtx.strokeStyle = isSing ? "rgba(251,113,133,0.4)" : "rgba(56,189,248,0.28)";
      tCtx.lineWidth = 1.2;
      for (let k = -4; k <= 4; k++) {
        let p = mp(k, -4), q = mp(k, 4);
        tCtx.beginPath(); tCtx.moveTo(p[0], p[1]); tCtx.lineTo(q[0], q[1]); tCtx.stroke();
        p = mp(-4, k); q = mp(4, k);
        tCtx.beginPath(); tCtx.moveTo(p[0], p[1]); tCtx.lineTo(q[0], q[1]); tCtx.stroke();
      }
      const e1 = mp(1, 0), e2 = mp(0, 1);
      drawArrow(tCtx, cx, cy, e1[0], e1[1], "#38BDF8", "T(i)");
      drawArrow(tCtx, cx, cy, e2[0], e2[1], "#FBBF24", "T(j)");
      if (key === "sym") {
        tCtx.setLineDash([6, 4]);
        let p = mp(-1.5, -1.5), q = mp(1.5, 1.5);
        tCtx.strokeStyle = "#34D399"; tCtx.lineWidth = 2;
        tCtx.beginPath(); tCtx.moveTo(p[0], p[1]); tCtx.lineTo(q[0], q[1]); tCtx.stroke();
        p = mp(-1.5, 1.5); q = mp(1.5, -1.5);
        tCtx.strokeStyle = "#A78BFA";
        tCtx.beginPath(); tCtx.moveTo(p[0], p[1]); tCtx.lineTo(q[0], q[1]); tCtx.stroke();
        tCtx.setLineDash([]);
      }
    }

    function redraw() {
      if (!vecPanel.hidden) drawVec(); else drawTf(curTf);
    }

    hostEl.querySelectorAll("[data-vtab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        hostEl.querySelectorAll("[data-vtab]").forEach((b) => b.classList.remove("is-active"));
        btn.classList.add("is-active");
        const isDot = btn.getAttribute("data-vtab") === "dot";
        vecPanel.hidden = !isDot;
        tfPanel.hidden = isDot;
        redraw();
        onInteract && onInteract();
      });
    });

    Object.values(sliders).forEach((s) => s.addEventListener("input", () => {
      drawVec();
      onInteract && onInteract();
    }));

    hostEl.querySelectorAll("[data-tf]").forEach((btn) => {
      btn.addEventListener("click", () => {
        hostEl.querySelectorAll("[data-tf]").forEach((b) => b.classList.remove("is-active"));
        btn.classList.add("is-active");
        drawTf(btn.getAttribute("data-tf"));
        onInteract && onInteract();
      });
    });

    hostEl._studioRedraw = redraw;
    window.addEventListener("resize", redraw);
    redraw();
  }

  /* Widget 2: Module 3.1.1 — Clinical PCA Unscaled Biomarker Simulator */
  function mountPCASlider(hostEl, widgetSpec, onInteract) {
    const param = (widgetSpec.params && widgetSpec.params[0]) || { label: "Platelet / Creatinine Scale Ratio", min: 1, max: 1000, step: 1, default: 1000 };
    hostEl.innerHTML = `
      <div class="stack" style="gap:0.8rem;">
        <div class="seg-group">
          <button type="button" class="seg-btn is-active" data-tone="bug" data-pca-preset="raw">1. Raw Units Trap (1000×)</button>
          <button type="button" class="seg-btn" data-tone="safe" data-pca-preset="zscore">2. Train Z-Scored (1×)</button>
        </div>
        <div class="canvas-box"><canvas data-pca-canvas class="sim-canvas"></canvas></div>
        <div class="grid-2" style="gap:0.65rem;">
          <div class="slider-row">
            <label class="slider-label"><span>${param.label}</span><code data-pca-scale-lbl>${param.default}×</code></label>
            <input data-pca-scale type="range" min="${param.min}" max="${param.max}" step="${param.step}" value="${param.default}" />
          </div>
          <div class="slider-row">
            <label class="slider-label"><span>True Biomarker Correlation $r$</span><code data-pca-corr-lbl>0.68</code></label>
            <input data-pca-corr type="range" min="-0.85" max="0.85" step="0.01" value="0.68" />
          </div>
        </div>
        <div class="card-sub">
          <div style="display:flex; justify-content:space-between; font-size:0.84rem; font-weight:700;">
            <span>PC1 Explained Variance</span><code data-pc1-txt style="color:var(--rose);">99.98%</code>
          </div>
          <div class="bar-track mt-1"><div data-pc1-bar class="bar-fill bar-fill-rose" style="width:99.98%;"></div></div>
          <p data-pca-msg class="text-xs muted mt-2 mb-0"></p>
        </div>
      </div>`;
    renderMath(hostEl);

    const canvas = hostEl.querySelector("[data-pca-canvas]");
    const ctx = canvas.getContext("2d");
    const slScale = hostEl.querySelector("[data-pca-scale]");
    const slCorr = hostEl.querySelector("[data-pca-corr]");

    const ptsBase = [];
    let seed = 1337;
    const rand = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
    const randn = () => Math.sqrt(-2 * Math.log(Math.max(1e-7, rand()))) * Math.cos(2 * Math.PI * rand());
    for (let i = 0; i < 110; i++) ptsBase.push([randn(), randn()]);

    function draw() {
      const s = Number(slScale.value), r = Number(slCorr.value);
      hostEl.querySelector("[data-pca-scale-lbl]").textContent = s <= 1 ? "1× (Train Z-Scored)" : `${s}× (Raw Trap)`;
      hostEl.querySelector("[data-pca-corr-lbl]").textContent = r.toFixed(2);

      const sq = Math.sqrt(Math.max(0, 1 - r * r));
      const pts = ptsBase.map(([u, v]) => [u * s, r * u + sq * v]);
      let mx = 0, my = 0;
      for (const [x, y] of pts) { mx += x; my += y; }
      mx /= pts.length; my /= pts.length;
      let cxx = 0, cyy = 0, cxy = 0;
      for (const [x, y] of pts) {
        const dx = x - mx, dy = y - my;
        cxx += dx * dx; cyy += dy * dy; cxy += dx * dy;
      }
      cxx /= (pts.length - 1); cyy /= (pts.length - 1); cxy /= (pts.length - 1);
      const tr = cxx + cyy, disc = Math.sqrt(Math.max(0, (cxx - cyy) ** 2 + 4 * cxy * cxy));
      const l1 = 0.5 * (tr + disc), l2 = Math.max(0, 0.5 * (tr - disc));
      const theta = 0.5 * Math.atan2(2 * cxy, cxx - cyy);
      const pc1Pct = (l1 / Math.max(1e-12, l1 + l2)) * 100;
      const isIllusion = s > 15;

      const txtEl = hostEl.querySelector("[data-pc1-txt]");
      txtEl.textContent = `${pc1Pct.toFixed(2)}% ${isIllusion ? "(Unit Noise Illusion!)" : "(Balanced Axis)"}`;
      txtEl.style.color = isIllusion ? "var(--rose)" : "var(--emerald)";
      const bar = hostEl.querySelector("[data-pc1-bar]");
      bar.style.width = `${Math.min(100, pc1Pct).toFixed(2)}%`;
      bar.className = isIllusion ? "bar-fill bar-fill-rose" : "bar-fill";
      hostEl.querySelector("[data-pca-msg]").textContent = isIllusion
        ? `Raw Platelet variance dominates by ${s}²× — PC1 locks horizontally onto unit scale noise.`
        : `Standardized to unit variance — PC1 captures true correlated renal-inflammatory severity (${pc1Pct.toFixed(1)}%).`;

      const rect = canvas.getBoundingClientRect();
      if (!rect.width) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(rect.width * dpr);
      canvas.height = Math.round(340 * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const W = rect.width, H = 340, cx = W / 2, cy = H / 2;
      ctx.clearRect(0, 0, W, H);
      ctx.strokeStyle = "#1E293B"; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(16, cy); ctx.lineTo(W - 16, cy); ctx.moveTo(cx, 16); ctx.lineTo(cx, H - 16); ctx.stroke();

      const xSpan = W * 0.42, ySpan = (H * 0.36) / Math.pow(s, 0.45);
      ctx.fillStyle = "rgba(56, 189, 248, 0.72)";
      for (const [x, y] of pts) {
        ctx.beginPath();
        ctx.arc(cx + ((x / Math.max(1, s)) / 3.2) * xSpan, cy - (y / 3.2) * ySpan, 3.5, 0, Math.PI * 2);
        ctx.fill();
      }
      const v1x = Math.cos(theta) * xSpan / Math.max(1, s) * 2.2, v1y = -Math.sin(theta) * ySpan * 2.2;
      const n1 = Math.hypot(v1x, v1y) || 1, L1 = Math.min(W * 0.34, 145);
      drawArrow(ctx, cx, cy, cx + (v1x / n1) * L1, cy + (v1y / n1) * L1, isIllusion ? "#FB7185" : "#34D399", "PC1");
      const v2x = -Math.sin(theta) * xSpan / Math.max(1, s) * 2.2, v2y = -Math.cos(theta) * ySpan * 2.2;
      const n2 = Math.hypot(v2x, v2y) || 1, L2 = Math.max(24, L1 * Math.sqrt(l2 / Math.max(1e-9, l1)));
      drawArrow(ctx, cx, cy, cx + (v2x / n2) * L2, cy + (v2y / n2) * L2, "#FBBF24", "PC2");
    }

    hostEl.querySelectorAll("[data-pca-preset]").forEach((btn) => {
      btn.addEventListener("click", () => {
        slScale.value = btn.getAttribute("data-pca-preset") === "raw" ? 1000 : 1;
        hostEl.querySelectorAll("[data-pca-preset]").forEach((b) => b.classList.remove("is-active"));
        btn.classList.add("is-active");
        draw();
        onInteract && onInteract();
      });
    });
    slScale.addEventListener("input", () => {
      const isRaw = Number(slScale.value) > 15;
      hostEl.querySelector('[data-pca-preset="raw"]').classList.toggle("is-active", isRaw);
      hostEl.querySelector('[data-pca-preset="zscore"]').classList.toggle("is-active", !isRaw);
      draw();
      onInteract && onInteract();
    });
    slCorr.addEventListener("input", () => { draw(); onInteract && onInteract(); });
    hostEl._studioRedraw = draw;
    window.addEventListener("resize", draw);
    draw();
  }

  /* Widget 3: Module 3.0.2 — Sigmoid/Log-Loss + 1D Convex Gradient Descent */
  function mountCalculusDescentAndSigmoid(hostEl, widgetSpec, onInteract) {
    const startTab = (widgetSpec && widgetSpec.initialTab === "descent") ? "descent" : "sigmoid";
    hostEl.innerHTML = `
      <div class="stack" style="gap:0.9rem;">
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:0.5rem;">
          <span class="badge badge-cyan">Interactive Calculus Lab</span>
          <div class="seg-group">
            <button type="button" class="seg-btn ${startTab === "sigmoid" ? "is-active" : ""}" data-tone="cyan" data-ctab="sigmoid">1. Sigmoid &amp; Log-Loss</button>
            <button type="button" class="seg-btn ${startTab === "descent" ? "is-active" : ""}" data-tone="cyan" data-ctab="descent">2. Gradient Descent</button>
          </div>
        </div>

        <div data-cpanel="sigmoid" ${startTab === "sigmoid" ? "" : "hidden"} class="stack" style="gap:0.75rem;">
          <div class="canvas-box"><canvas data-sig-canvas class="sim-canvas"></canvas></div>
          <div class="grid-2" style="gap:0.65rem;">
            <div class="slider-row">
              <label class="slider-label"><span>Clinical Logit $z = w^\\top x + b$</span><code data-sig-z-lbl>1.5</code></label>
              <input data-sig-z type="range" min="-8" max="8" step="0.25" value="1.5" />
            </div>
            <div class="slider-row">
              <span class="slider-label"><span>True Outcome $y$</span></span>
              <div class="seg-group">
                <button type="button" class="seg-btn is-active" data-tone="safe" data-sig-y="1">y = 1 (Sepsis)</button>
                <button type="button" class="seg-btn" data-tone="bug" data-sig-y="0">y = 0 (Stable)</button>
              </div>
            </div>
          </div>
          <div class="card-sub" data-sig-readout></div>
        </div>

        <div data-cpanel="descent" ${startTab === "descent" ? "" : "hidden"} class="stack" style="gap:0.75rem;">
          <div class="canvas-box"><canvas data-gd-canvas class="sim-canvas"></canvas></div>
          <div class="grid-2" style="gap:0.65rem;">
            <div class="slider-row">
              <label class="slider-label"><span>Learning Rate $\\eta$</span><code data-gd-lr-lbl>0.25</code></label>
              <input data-gd-lr type="range" min="0.05" max="1.15" step="0.05" value="0.25" />
            </div>
            <div class="slider-row">
              <label class="slider-label"><span>Start Weight $w_0$</span><code data-gd-w0-lbl>-2.5</code></label>
              <input data-gd-w0 type="range" min="-3.5" max="3.5" step="0.25" value="-2.5" />
            </div>
          </div>
          <div style="display:flex; gap:0.5rem; flex-wrap:wrap;">
            <button type="button" class="btn btn-sm btn-primary" data-gd-step>Take 1 Gradient Step</button>
            <button type="button" class="btn btn-sm btn-emerald" data-gd-run>Run 8 Steps</button>
            <button type="button" class="btn btn-sm btn-ghost" data-gd-reset>Reset</button>
          </div>
          <div class="card-sub" data-gd-readout></div>
        </div>
      </div>`;
    renderMath(hostEl);

    const sigPanel = hostEl.querySelector('[data-cpanel="sigmoid"]');
    const gdPanel = hostEl.querySelector('[data-cpanel="descent"]');
    const sigCanvas = hostEl.querySelector("[data-sig-canvas]");
    const gdCanvas = hostEl.querySelector("[data-gd-canvas]");
    const sCtx = sigCanvas.getContext("2d");
    const gCtx = gdCanvas.getContext("2d");
    const zSlider = hostEl.querySelector("[data-sig-z]");
    const lrSlider = hostEl.querySelector("[data-gd-lr]");
    const w0Slider = hostEl.querySelector("[data-gd-w0]");

    let trueY = 1;
    let wHist = [-2.5];

    function drawSigmoid() {
      const z = Number(zSlider.value);
      hostEl.querySelector("[data-sig-z-lbl]").textContent = z.toFixed(2);
      const p = z >= 0 ? 1 / (1 + Math.exp(-z)) : Math.exp(z) / (1 + Math.exp(z));
      const slope = p * (1 - p);
      const odds = Math.exp(Math.min(20, z));
      const pSafe = Math.max(1e-12, Math.min(1 - 1e-12, p));
      const bce = trueY === 1 ? -Math.log(pSafe) : -Math.log(1 - pSafe);

      const ro = hostEl.querySelector("[data-sig-readout]");
      ro.innerHTML = `<div class="text-sm mono">$\\hat{p}=\\sigma(${z.toFixed(2)})=$ <strong style="color:var(--cyan);">${(p * 100).toFixed(1)}%</strong> &nbsp;|&nbsp; Odds $e^z=${odds > 1000 ? odds.toExponential(1) : odds.toFixed(2)}$ &nbsp;|&nbsp; Slope $\\sigma'(z)=${slope.toFixed(4)}$</div>
        <div class="text-sm mt-1"><strong>Binary Cross-Entropy Loss ($y=${trueY}$):</strong> <strong style="color:${bce > 2 ? "var(--rose)" : "var(--emerald)"};">${bce.toFixed(3)}</strong> ${bce > 2 ? "— High penalty for confident clinical mistake!" : "(flat saturated tail when confident & right)"}</div>`;
      renderMath(ro);

      const rect = sigCanvas.getBoundingClientRect();
      if (!rect.width) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      sigCanvas.width = Math.round(rect.width * dpr);
      sigCanvas.height = Math.round(340 * dpr);
      sCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const W = rect.width, H = 340, padX = 46, padY = 34;
      const mapX = (zv) => padX + ((zv + 8) / 16) * (W - 2 * padX);
      const mapY = (pv) => H - padY - pv * (H - 2 * padY);
      sCtx.clearRect(0, 0, W, H);

      sCtx.strokeStyle = "#1E293B"; sCtx.lineWidth = 1;
      for (const py of [0, 0.25, 0.5, 0.75, 1]) {
        sCtx.beginPath(); sCtx.moveTo(padX, mapY(py)); sCtx.lineTo(W - padX, mapY(py)); sCtx.stroke();
      }
      sCtx.beginPath(); sCtx.moveTo(mapX(0), padY); sCtx.lineTo(mapX(0), H - padY); sCtx.stroke();

      sCtx.strokeStyle = "#38BDF8"; sCtx.lineWidth = 3;
      sCtx.beginPath();
      for (let i = 0; i <= 120; i++) {
        const zv = -8 + (16 * i) / 120;
        const pv = 1 / (1 + Math.exp(-zv));
        if (i === 0) sCtx.moveTo(mapX(zv), mapY(pv));
        else sCtx.lineTo(mapX(zv), mapY(pv));
      }
      sCtx.stroke();

      // Tangent segment around active z
      const dz = 1.6;
      sCtx.strokeStyle = "#FBBF24"; sCtx.lineWidth = 2; sCtx.setLineDash([5, 4]);
      sCtx.beginPath();
      sCtx.moveTo(mapX(z - dz), mapY(p - slope * dz));
      sCtx.lineTo(mapX(z + dz), mapY(p + slope * dz));
      sCtx.stroke();
      sCtx.setLineDash([]);

      sCtx.fillStyle = bce > 2 ? "#FB7185" : "#34D399";
      sCtx.beginPath();
      sCtx.arc(mapX(z), mapY(p), 7, 0, Math.PI * 2);
      sCtx.fill();
      sCtx.fillStyle = "#F1F5F9";
      sCtx.font = "12px ui-monospace, monospace";
      sCtx.fillText(`z=${z.toFixed(1)}, p=${p.toFixed(2)}`, Math.min(W - 140, mapX(z) + 10), Math.max(24, mapY(p) - 10));
    }

    const lossFn = (w) => (w - 1.5) * (w - 1.5) + 0.5;
    const gradFn = (w) => 2 * (w - 1.5);

    function drawGd() {
      const lr = Number(lrSlider.value);
      const w0 = Number(w0Slider.value);
      hostEl.querySelector("[data-gd-lr-lbl]").textContent = lr.toFixed(2);
      hostEl.querySelector("[data-gd-w0-lbl]").textContent = w0.toFixed(2);
      const curW = wHist[wHist.length - 1];
      const g = gradFn(curW);
      const diverges = lr > 1.0;

      const ro = hostEl.querySelector("[data-gd-readout]");
      ro.innerHTML = `<div class="text-sm mono">Step <strong>${wHist.length - 1}</strong>: $w = ${curW.toFixed(3)}$, $L(w) = ${lossFn(curW).toFixed(3)}$, Slope $L'(w) = ${g.toFixed(3)}$ <span class="badge ${diverges ? "badge-rose" : "badge-live"}">${diverges ? "Overshoot Warning (eta > 1.0)!" : "Converging Toward w*=1.5"}</span></div>`;
      renderMath(ro);

      const rect = gdCanvas.getBoundingClientRect();
      if (!rect.width) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      gdCanvas.width = Math.round(rect.width * dpr);
      gdCanvas.height = Math.round(340 * dpr);
      gCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const W = rect.width, H = 340, padX = 44, padY = 30;
      const mapX = (w) => padX + ((w + 5) / 11) * (W - 2 * padX);
      const mapY = (l) => H - padY - (Math.min(40, l) / 40) * (H - 2 * padY);
      gCtx.clearRect(0, 0, W, H);

      gCtx.strokeStyle = "#1E293B"; gCtx.lineWidth = 1;
      gCtx.beginPath(); gCtx.moveTo(padX, mapY(0)); gCtx.lineTo(W - padX, mapY(0)); gCtx.stroke();
      gCtx.beginPath(); gCtx.moveTo(mapX(1.5), padY); gCtx.lineTo(mapX(1.5), H - padY); gCtx.stroke();

      gCtx.strokeStyle = "#38BDF8"; gCtx.lineWidth = 3;
      gCtx.beginPath();
      for (let i = 0; i <= 120; i++) {
        const w = -4.5 + (10 * i) / 120;
        const lv = lossFn(w);
        if (i === 0) gCtx.moveTo(mapX(w), mapY(lv));
        else gCtx.lineTo(mapX(w), mapY(lv));
      }
      gCtx.stroke();

      for (let i = 0; i < wHist.length; i++) {
        const wi = Math.max(-4.5, Math.min(5.5, wHist[i]));
        if (i > 0) {
          const wp = Math.max(-4.5, Math.min(5.5, wHist[i - 1]));
          drawArrow(gCtx, mapX(wp), mapY(lossFn(wp)), mapX(wi), mapY(lossFn(wi)), "#FBBF24");
        }
        gCtx.fillStyle = i === wHist.length - 1 ? "#34D399" : "#FBBF24";
        gCtx.beginPath();
        gCtx.arc(mapX(wi), mapY(lossFn(wi)), i === wHist.length - 1 ? 7 : 4.5, 0, Math.PI * 2);
        gCtx.fill();
      }
      gCtx.fillStyle = "#34D399";
      gCtx.font = "12px ui-monospace, monospace";
      gCtx.fillText("Minimum w*=1.5", mapX(1.5) + 6, mapY(0.5) + 16);
    }

    function takeStep() {
      const cur = wHist[wHist.length - 1];
      const next = cur - Number(lrSlider.value) * gradFn(cur);
      wHist.push(Math.max(-6, Math.min(8, next)));
      drawGd();
      onInteract && onInteract();
    }

    function redraw() {
      if (!sigPanel.hidden) drawSigmoid(); else drawGd();
    }

    hostEl.querySelectorAll("[data-ctab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        hostEl.querySelectorAll("[data-ctab]").forEach((b) => b.classList.remove("is-active"));
        btn.classList.add("is-active");
        const isSig = btn.getAttribute("data-ctab") === "sigmoid";
        sigPanel.hidden = !isSig;
        gdPanel.hidden = isSig;
        redraw();
        onInteract && onInteract();
      });
    });

    zSlider.addEventListener("input", () => { drawSigmoid(); onInteract && onInteract(); });
    hostEl.querySelectorAll("[data-sig-y]").forEach((btn) => {
      btn.addEventListener("click", () => {
        trueY = Number(btn.getAttribute("data-sig-y"));
        hostEl.querySelectorAll("[data-sig-y]").forEach((b) => b.classList.remove("is-active"));
        btn.classList.add("is-active");
        drawSigmoid();
        onInteract && onInteract();
      });
    });

    lrSlider.addEventListener("input", () => { drawGd(); onInteract && onInteract(); });
    w0Slider.addEventListener("input", () => { wHist = [Number(w0Slider.value)]; drawGd(); onInteract && onInteract(); });
    hostEl.querySelector("[data-gd-step]").addEventListener("click", takeStep);
    hostEl.querySelector("[data-gd-run]").addEventListener("click", () => {
      for (let i = 0; i < 8; i++) {
        const cur = wHist[wHist.length - 1];
        wHist.push(Math.max(-6, Math.min(8, cur - Number(lrSlider.value) * gradFn(cur))));
      }
      drawGd();
      onInteract && onInteract();
    });
    hostEl.querySelector("[data-gd-reset]").addEventListener("click", () => {
      wHist = [Number(w0Slider.value)];
      drawGd();
      onInteract && onInteract();
    });

    hostEl._studioRedraw = redraw;
    window.addEventListener("resize", redraw);
    redraw();
  }

  /* Widget 4: Module 3.0.3 — Clinical Bayes PPV Grid + Live Covariance vs Correlation */
  function mountBayesAndCovariance(hostEl, widgetSpec, onInteract) {
    const startTab = (widgetSpec && widgetSpec.initialTab === "cov") ? "cov" : "bayes";
    hostEl.innerHTML = `
      <div class="stack" style="gap:0.9rem;">
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:0.5rem;">
          <span class="badge badge-cyan">Interactive Probability &amp; Covariance Lab</span>
          <div class="seg-group">
            <button type="button" class="seg-btn ${startTab === "bayes" ? "is-active" : ""}" data-tone="cyan" data-btab="bayes">1. Bayes Base-Rate Grid</button>
            <button type="button" class="seg-btn ${startTab === "cov" ? "is-active" : ""}" data-tone="cyan" data-btab="cov">2. Covariance vs Correlation</button>
          </div>
        </div>

        <div data-bpanel="bayes" ${startTab === "bayes" ? "" : "hidden"} class="stack" style="gap:0.75rem;">
          <div class="canvas-box"><canvas data-bayes-canvas class="sim-canvas"></canvas></div>
          <div class="grid-3" style="gap:0.6rem;">
            <div class="slider-row">
              <label class="slider-label"><span>Prevalence $P(D+)$</span><code data-by-prev-lbl>1.0%</code></label>
              <input data-by-prev type="range" min="0.5" max="40" step="0.5" value="1.0" />
            </div>
            <div class="slider-row">
              <label class="slider-label"><span>Sensitivity</span><code data-by-sens-lbl>95%</code></label>
              <input data-by-sens type="range" min="50" max="99" step="1" value="95" />
            </div>
            <div class="slider-row">
              <label class="slider-label"><span>Specificity</span><code data-by-spec-lbl>95%</code></label>
              <input data-by-spec type="range" min="50" max="99" step="1" value="95" />
            </div>
          </div>
          <div class="card-sub" data-bayes-readout></div>
        </div>

        <div data-bpanel="cov" ${startTab === "cov" ? "" : "hidden"} class="stack" style="gap:0.75rem;">
          <div class="canvas-box"><canvas data-cov-canvas class="sim-canvas"></canvas></div>
          <div class="grid-3" style="gap:0.6rem;">
            <div class="slider-row">
              <label class="slider-label"><span>Correlation $r$</span><code data-cv-r-lbl>0.75</code></label>
              <input data-cv-r type="range" min="-0.95" max="0.95" step="0.05" value="0.75" />
            </div>
            <div class="slider-row">
              <label class="slider-label"><span>Std $X$ ($\\sigma_x$)</span><code data-cv-sx-lbl>10</code></label>
              <input data-cv-sx type="range" min="1" max="50" step="1" value="10" />
            </div>
            <div class="slider-row">
              <label class="slider-label"><span>Std $Y$ ($\\sigma_y$)</span><code data-cv-sy-lbl>2</code></label>
              <input data-cv-sy type="range" min="1" max="50" step="1" value="2" />
            </div>
          </div>
          <div class="card-sub" data-cov-readout></div>
        </div>
      </div>`;
    renderMath(hostEl);

    const bPanel = hostEl.querySelector('[data-bpanel="bayes"]');
    const cPanel = hostEl.querySelector('[data-bpanel="cov"]');
    const bCanvas = hostEl.querySelector("[data-bayes-canvas]");
    const cCanvas = hostEl.querySelector("[data-cov-canvas]");
    const bCtx = bCanvas.getContext("2d");
    const cCtx = cCanvas.getContext("2d");

    const slPrev = hostEl.querySelector("[data-by-prev]");
    const slSens = hostEl.querySelector("[data-by-sens]");
    const slSpec = hostEl.querySelector("[data-by-spec]");
    const slR = hostEl.querySelector("[data-cv-r]");
    const slSx = hostEl.querySelector("[data-cv-sx]");
    const slSy = hostEl.querySelector("[data-cv-sy]");

    const basePts = [];
    let seed = 4242;
    const rand = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
    const randn = () => Math.sqrt(-2 * Math.log(Math.max(1e-7, rand()))) * Math.cos(2 * Math.PI * rand());
    for (let i = 0; i < 80; i++) basePts.push([randn(), randn()]);

    function drawBayes() {
      const prev = Number(slPrev.value) / 100;
      const sens = Number(slSens.value) / 100;
      const spec = Number(slSpec.value) / 100;
      hostEl.querySelector("[data-by-prev-lbl]").textContent = `${(prev * 100).toFixed(1)}%`;
      hostEl.querySelector("[data-by-sens-lbl]").textContent = `${(sens * 100).toFixed(0)}%`;
      hostEl.querySelector("[data-by-spec-lbl]").textContent = `${(spec * 100).toFixed(0)}%`;

      const N = 10000;
      const pos = N * prev, neg = N - pos;
      const tp = pos * sens, fn = pos - tp;
      const fp = neg * (1 - spec), tn = neg - fp;
      const ppv = tp / Math.max(1e-9, tp + fp);

      const ro = hostEl.querySelector("[data-bayes-readout]");
      ro.innerHTML = `<div class="text-sm mono">Cohort $N=10{,}000$: <strong style="color:var(--emerald);">TP=${Math.round(tp)}</strong> | <strong style="color:var(--rose);">FP=${Math.round(fp)}</strong> | <strong style="color:var(--amber);">FN=${Math.round(fn)}</strong> | TN=${Math.round(tn)}</div>
        <div class="text-sm mt-1"><strong>True Bayes PPV $P(D+|+)=$</strong> <strong style="color:${ppv < 0.35 ? "var(--rose)" : "var(--emerald)"};">${(ppv * 100).toFixed(1)}%</strong> (${Math.round(tp)} true positives out of ${Math.round(tp + fp)} positive alerts!)</div>`;
      renderMath(ro);

      const rect = bCanvas.getBoundingClientRect();
      if (!rect.width) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      bCanvas.width = Math.round(rect.width * dpr);
      bCanvas.height = Math.round(340 * dpr);
      bCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const W = rect.width, H = 340;
      bCtx.clearRect(0, 0, W, H);

      const cols = 20, rows = 10, total = cols * rows;
      const cellW = Math.min(26, (W - 40) / cols), cellH = 24;
      const startX = (W - cols * cellW) / 2, startY = 34;
      const nTP = Math.max(1, Math.round((tp / N) * total));
      const nFN = Math.round((fn / N) * total);
      const nFP = Math.max(1, Math.round((fp / N) * total));

      for (let i = 0; i < total; i++) {
        const r = Math.floor(i / cols), c = i % cols;
        const x = startX + c * cellW, y = startY + r * cellH;
        let fill = "#1E293B";
        if (i < nTP) fill = "#34D399";
        else if (i < nTP + nFN) fill = "#FBBF24";
        else if (i < nTP + nFN + nFP) fill = "#FB7185";
        bCtx.fillStyle = fill;
        bCtx.beginPath();
        bCtx.roundRect(x + 2, y + 2, cellW - 5, cellH - 5, 4);
        bCtx.fill();
      }
      bCtx.fillStyle = "#94A3B8"; bCtx.font = "12px system-ui, sans-serif";
      bCtx.fillText("200-tile scaled view: Green = TP | Red = FP (false alarms) | Amber = FN | Slate = TN", startX, H - 22);
    }

    function drawCov() {
      const r = Number(slR.value), sx = Number(slSx.value), sy = Number(slSy.value);
      hostEl.querySelector("[data-cv-r-lbl]").textContent = r.toFixed(2);
      hostEl.querySelector("[data-cv-sx-lbl]").textContent = String(sx);
      hostEl.querySelector("[data-cv-sy-lbl]").textContent = String(sy);

      const varX = sx * sx, varY = sy * sy, covXY = r * sx * sy;
      const ro = hostEl.querySelector("[data-cov-readout]");
      ro.innerHTML = `<div class="text-sm">$C = \\begin{bmatrix} ${varX.toFixed(0)} & ${covXY.toFixed(1)} \\\\ ${covXY.toFixed(1)} & ${varY.toFixed(0)} \\end{bmatrix}$, while Pearson $r = \\frac{${covXY.toFixed(1)}}{${sx} \\cdot ${sy}} = $ <strong style="color:var(--cyan);">${r.toFixed(2)}</strong></div>
        <p class="text-xs muted mt-1 mb-0">Changing $\\sigma_x$ or $\\sigma_y$ explodes Covariance $C_{xy}$ without changing direction correlation $r$.</p>`;
      renderMath(ro);

      const rect = cCanvas.getBoundingClientRect();
      if (!rect.width) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      cCanvas.width = Math.round(rect.width * dpr);
      cCanvas.height = Math.round(340 * dpr);
      cCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const W = rect.width, H = 340, cx = W / 2, cy = H / 2;
      cCtx.clearRect(0, 0, W, H);
      cCtx.strokeStyle = "#1E293B"; cCtx.lineWidth = 1;
      cCtx.beginPath(); cCtx.moveTo(16, cy); cCtx.lineTo(W - 16, cy); cCtx.moveTo(cx, 16); cCtx.lineTo(cx, H - 16); cCtx.stroke();

      const sq = Math.sqrt(Math.max(0, 1 - r * r));
      const scaleX = (sx / 50) * (W * 0.16) + 22;
      const scaleY = (sy / 50) * (H * 0.16) + 18;
      cCtx.fillStyle = "rgba(56, 189, 248, 0.78)";
      for (const [u, v] of basePts) {
        const zx = u, zy = r * u + sq * v;
        cCtx.beginPath();
        cCtx.arc(cx + zx * scaleX, cy - zy * scaleY, 4, 0, Math.PI * 2);
        cCtx.fill();
      }
    }

    function redraw() {
      if (!bPanel.hidden) drawBayes(); else drawCov();
    }

    hostEl.querySelectorAll("[data-btab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        hostEl.querySelectorAll("[data-btab]").forEach((b) => b.classList.remove("is-active"));
        btn.classList.add("is-active");
        const isB = btn.getAttribute("data-btab") === "bayes";
        bPanel.hidden = !isB;
        cPanel.hidden = isB;
        redraw();
        onInteract && onInteract();
      });
    });

    [slPrev, slSens, slSpec].forEach((s) => s.addEventListener("input", () => { drawBayes(); onInteract && onInteract(); }));
    [slR, slSx, slSy].forEach((s) => s.addEventListener("input", () => { drawCov(); onInteract && onInteract(); }));

    hostEl._studioRedraw = redraw;
    window.addEventListener("resize", redraw);
    redraw();
  }

  function mount(hostEl, widgetSpec, onInteract) {
    if (!hostEl || !widgetSpec) return;
    if (widgetSpec.type === "vector_dot_and_transform") {
      mountVectorAndTransform(hostEl, widgetSpec, onInteract);
    } else if (widgetSpec.type === "pca_variance_slider") {
      mountPCASlider(hostEl, widgetSpec, onInteract);
    } else if (widgetSpec.type === "calculus_descent_and_sigmoid") {
      mountCalculusDescentAndSigmoid(hostEl, widgetSpec, onInteract);
    } else if (widgetSpec.type === "bayes_ppv_and_covariance") {
      mountBayesAndCovariance(hostEl, widgetSpec, onInteract);
    }
  }

  window.StudioCanvasWidgets = { mount };
})();
