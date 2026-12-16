/* Hardware Palm-Rejected S Pen HTML5 <canvas> Controller (Galaxy Tab S10 FE+ 2880x1800) */
(function () {
  "use strict";

  function attach(canvasEl, controlsHost) {
    if (!canvasEl) return null;
    const ctx = canvasEl.getContext("2d");
    let strokes = [];
    let current = null;
    let activeMode = "pen"; // "pen" | "erase"
    let activeColor = "#38BDF8";
    let fingerMode = false; // Default OFF = strict hardware S Pen palm rejection

    if (controlsHost) {
      controlsHost.innerHTML = `
        <div style="display:flex; flex-wrap:wrap; gap:0.4rem; align-items:center; justify-content:space-between; width:100%;">
          <div style="display:flex; flex-wrap:wrap; gap:0.35rem; align-items:center;">
            <button type="button" class="btn btn-sm seg-btn is-active" data-tone="cyan" data-spen-tool="pen" data-spen-color="#38BDF8">Cyan Pen</button>
            <button type="button" class="btn btn-sm seg-btn" data-tone="cyan" data-spen-tool="pen" data-spen-color="#FBBF24">Amber</button>
            <button type="button" class="btn btn-sm seg-btn" data-tone="cyan" data-spen-tool="pen" data-spen-color="#FB7185">Rose</button>
            <button type="button" class="btn btn-sm seg-btn" data-tone="bug" data-spen-tool="erase">Eraser</button>
          </div>
          <div style="display:flex; flex-wrap:wrap; gap:0.35rem; align-items:center;">
            <button type="button" class="btn btn-sm btn-ghost" data-spen-action="finger" aria-pressed="false">Finger Mode: OFF</button>
            <button type="button" class="btn btn-sm btn-ghost" data-spen-action="undo">Undo</button>
            <button type="button" class="btn btn-sm btn-ghost" data-spen-action="clear">Clear</button>
          </div>
        </div>
        <div class="text-xs muted mt-1" data-spen-status>Hardware Palm Rejection Active: S Pen (or mouse) draws; touch ignored.</div>`;
    }

    function updateStatus(msg) {
      const s = controlsHost && controlsHost.querySelector("[data-spen-status]");
      if (s) s.textContent = msg;
    }

    function resize() {
      const rect = canvasEl.getBoundingClientRect();
      if (!rect.width) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
      canvasEl.width = Math.round(rect.width * dpr);
      canvasEl.height = Math.round(270 * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      redraw();
    }

    function drawSegment(p1, p2, mode, color) {
      ctx.save();
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      if (mode === "erase") {
        ctx.globalCompositeOperation = "destination-out";
        ctx.strokeStyle = "rgba(0,0,0,1)";
        ctx.lineWidth = 18;
      } else {
        ctx.globalCompositeOperation = "source-over";
        ctx.strokeStyle = color;
        ctx.lineWidth = Math.max(1.6, Math.min(5.5, (p2.p || 0.55) * 4.8));
      }
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.stroke();
      ctx.restore();
    }

    function redraw() {
      const rect = canvasEl.getBoundingClientRect();
      ctx.clearRect(0, 0, rect.width || canvasEl.width, 270);
      for (const s of strokes) {
        for (let i = 1; i < s.pts.length; i++) {
          drawSegment(s.pts[i - 1], s.pts[i], s.mode, s.color);
        }
      }
    }

    function ptFrom(e) {
      const rect = canvasEl.getBoundingClientRect();
      return {
        x: e.clientX - rect.left,
        y: e.clientY - rect.top,
        p: e.pointerType === "pen" ? (e.pressure || 0.6) : 0.55
      };
    }

    canvasEl.addEventListener("pointerdown", (e) => {
      if (!fingerMode && e.pointerType === "touch") {
        updateStatus("Palm/touch ignored (Finger Mode OFF) — use S Pen or toggle Finger Mode.");
        return;
      }
      e.preventDefault();
      try { canvasEl.setPointerCapture(e.pointerId); } catch {}
      current = { mode: activeMode, color: activeColor, pts: [ptFrom(e)] };
      strokes.push(current);
    });

    canvasEl.addEventListener("pointermove", (e) => {
      if (!current) return;
      if (!fingerMode && e.pointerType === "touch") return;
      e.preventDefault();
      const pt = ptFrom(e);
      const prev = current.pts[current.pts.length - 1];
      current.pts.push(pt);
      drawSegment(prev, pt, current.mode, current.color);
    });

    const endStroke = () => { current = null; };
    canvasEl.addEventListener("pointerup", endStroke);
    canvasEl.addEventListener("pointercancel", endStroke);

    if (controlsHost) {
      controlsHost.querySelectorAll("[data-spen-tool]").forEach((btn) => {
        btn.addEventListener("click", () => {
          controlsHost.querySelectorAll("[data-spen-tool]").forEach((b) => b.classList.remove("is-active"));
          btn.classList.add("is-active");
          activeMode = btn.getAttribute("data-spen-tool");
          if (activeMode === "pen") {
            activeColor = btn.getAttribute("data-spen-color") || "#38BDF8";
          }
        });
      });

      const fingerBtn = controlsHost.querySelector('[data-spen-action="finger"]');
      fingerBtn?.addEventListener("click", () => {
        fingerMode = !fingerMode;
        fingerBtn.setAttribute("aria-pressed", fingerMode ? "true" : "false");
        fingerBtn.textContent = fingerMode ? "Finger Mode: ON" : "Finger Mode: OFF";
        fingerBtn.className = fingerMode ? "btn btn-sm btn-amber" : "btn btn-sm btn-ghost";
        updateStatus(fingerMode
          ? "Finger Mode ON: touch & S Pen both draw."
          : "Hardware Palm Rejection Active: S Pen (or mouse) draws; touch ignored.");
      });

      controlsHost.querySelector('[data-spen-action="undo"]')?.addEventListener("click", () => {
        strokes.pop();
        redraw();
      });

      controlsHost.querySelector('[data-spen-action="clear"]')?.addEventListener("click", () => {
        strokes = [];
        redraw();
      });
    }

    window.addEventListener("resize", resize);
    resize();
    return { resize, clear: () => { strokes = []; redraw(); } };
  }

  window.SPenCanvas = { attach };
})();
