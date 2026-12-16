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
  function mountVectorAndTransform(hostEl, onInteract) {
    hostEl.innerHTML = `
      <div class="stack" style="gap:0.9rem;">
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:0.5rem;">
          <span class="badge badge-cyan">Interactive Geometry Lab</span>
          <div class="seg-group">
            <button type="button" class="seg-btn is-active" data-tone="cyan" data-vtab="dot">1. Patient Dot Product &amp; Angle</button>
            <button type="button" class="seg-btn" data-tone="cyan" data-vtab="tf">2. 2×2 Transform, Det &amp; Eigen Preview</button>
          </div>
        </div>

        <div data-vpanel="dot" class="stack" style="gap:0.75rem;">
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

        <div data-vpanel="tf" hidden class="stack" style="gap:0.75rem;">
          <div class="seg-group">
            <button type="button" class="seg-btn is-active" data-tone="cyan" data-tf="id">Identity $I$</button>
            <button type="button" class="seg-btn" data-tone="safe" data-tf="stretch">Stretch</button>
            <button type="button" class="seg-btn" data-tone="cyan" data-tf="shear">Shear</button>
            <button type="button" class="seg-btn" data-tone="bug" data-tf="singular">Singular ($\det=0$)</button>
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

    hostEl.querySelectorAll("[data-vtab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        hostEl.querySelectorAll("[data-vtab]").forEach((b) => b.classList.remove("is-active"));
        btn.classList.add("is-active");
        const isDot = btn.getAttribute("data-vtab") === "dot";
        vecPanel.hidden = !isDot;
        tfPanel.hidden = isDot;
        if (isDot) drawVec(); else drawTf(curTf);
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

    window.addEventListener("resize", () => {
      if (!vecPanel.hidden) drawVec(); else drawTf(curTf);
    });
    drawVec();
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
    window.addEventListener("resize", draw);
    draw();
  }

  function mount(hostEl, widgetSpec, onInteract) {
    if (!hostEl || !widgetSpec) return;
    if (widgetSpec.type === "vector_dot_and_transform") {
      mountVectorAndTransform(hostEl, onInteract);
    } else if (widgetSpec.type === "pca_variance_slider") {
      mountPCASlider(hostEl, widgetSpec, onInteract);
    }
  }

  window.StudioCanvasWidgets = { mount };
})();
