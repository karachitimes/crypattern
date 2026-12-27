(function (globalScope) {
  "use strict";

  // "Is this a baby crying?" using Google's YAMNet, via the cry-matcher port (see vendor/cry-matcher).
  // It does not say WHY a baby cries; that port's own author found reasons no better than chance.

  const SCRIPTS = [
    "./vendor/cry-matcher/tf.min.js",
    "./vendor/cry-matcher/engine.js",
    "./vendor/cry-matcher/yamnet-weights.js"
  ];
  const MAX_SECONDS = 30;

  let modelPromise = null;

  function addScript(src) {
    return new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = src;
      script.onload = resolve;
      script.onerror = () => {
        script.remove();
        reject(new Error("Could not load " + src));
      };
      document.head.appendChild(script);
    });
  }

  function load() {
    if (!modelPromise) {
      modelPromise = (async () => {
        // TensorFlow.js assigns this global and, if it is undeclared, falls back to eval, which our CSP blocks.
        globalScope.regeneratorRuntime = globalScope.regeneratorRuntime || null;
        for (const src of SCRIPTS) {
          await addScript(src);
        }
        await globalScope.tf.ready();
        const engine = globalScope.CryEngine;
        return { engine, model: new engine.Model(globalScope.tf, globalScope.YAMNET) };
      })();
      modelPromise.catch(() => {
        modelPromise = null;
      });
    }
    return modelPromise;
  }

  // Score is the strongest "crying" probability in any one-second window of 16 kHz mono sound.
  async function detect(wave16k, sensitivity) {
    const { engine, model } = await load();
    const result = model.run(wave16k.subarray(0, engine.SR * MAX_SECONDS));
    const score = Math.max(...result.cry.map((pair) => Math.max(pair[0], pair[1])));
    const threshold = 0.55 - 0.5 * Math.min(0.95, Math.max(0.05, sensitivity));
    return { isCry: score >= threshold, score: Number(score.toFixed(3)), threshold };
  }

  globalScope.CryPatternDetector = { load, detect };
})(typeof window !== "undefined" ? window : globalThis);
