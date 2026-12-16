/* Lazy-Loaded Pyodide + NumPy Web Worker (100% Offline Vendored WASM) */
let pyodideReadyPromise = null;

async function ensurePyodide() {
  if (pyodideReadyPromise) return pyodideReadyPromise;
  pyodideReadyPromise = (async () => {
    importScripts("./assets/vendor/pyodide/pyodide.js");
    const py = await loadPyodide({ indexURL: "./assets/vendor/pyodide/" });
    await py.loadPackage(["numpy"]);
    self.postMessage({ type: "ready" });
    return py;
  })().catch((err) => {
    pyodideReadyPromise = null;
    throw err;
  });
  return pyodideReadyPromise;
}

self.onmessage = async (event) => {
  const msg = event.data || {};
  if (msg.type === "init") {
    try {
      await ensurePyodide();
    } catch (err) {
      self.postMessage({ type: "error", id: msg.id || null, error: String(err) });
    }
    return;
  }

  if (msg.type === "run") {
    const id = msg.id;
    let tStart = performance.now();
    try {
      const py = await ensurePyodide();
      tStart = performance.now();
      self.postMessage({ type: "executing", id });

      let stdout = "";
      let stderr = "";
      py.setStdout({ batched: (line) => { stdout += line + "\n"; } });
      py.setStderr({ batched: (line) => { stderr += line + "\n"; } });

      const ns = py.globals.get("dict")();
      try {
        await py.runPythonAsync(msg.code || "", { globals: ns });
      } catch (execErr) {
        const dt = Math.round(performance.now() - tStart);
        ns.destroy();
        self.postMessage({
          type: "result",
          id,
          ok: false,
          assertsPassed: false,
          stdout,
          stderr: (stderr ? stderr + "\n" : "") + (execErr.message || String(execErr)),
          elapsedMs: dt
        });
        return;
      }

      let assertsPassed = true;
      let assertErrMsg = "";
      if (msg.hiddenAssertCode && msg.hiddenAssertCode.trim()) {
        try {
          await py.runPythonAsync(msg.hiddenAssertCode, { globals: ns });
        } catch (aErr) {
          assertsPassed = false;
          assertErrMsg = aErr.message || String(aErr);
        }
      }
      ns.destroy();
      const dt = Math.round(performance.now() - tStart);
      self.postMessage({
        type: "result",
        id,
        ok: true,
        assertsPassed,
        stdout,
        stderr: stderr + (assertErrMsg ? "\nHIDDEN TEST FAILED:\n" + assertErrMsg : ""),
        elapsedMs: dt
      });
    } catch (bootErr) {
      self.postMessage({
        type: "result",
        id,
        ok: false,
        assertsPassed: false,
        stdout: "",
        stderr: bootErr.message || String(bootErr),
        elapsedMs: Math.round(performance.now() - tStart)
      });
    }
  }
};
