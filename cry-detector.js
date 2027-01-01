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

  // Measured on 120 home recordings of real cries and 490 other sounds (donateacry, ESC-50): asking for 30%
  // turned away 10% of the cries, and 41% once they were made very quiet. Asking for 10% turns away 5% and 24%,
  // and lets through 4-5% of other sounds instead of 2%. The middle setting is therefore 10%.
  function getThreshold(sensitivity) {
    return 0.5 * Math.pow(0.04, Math.min(0.95, Math.max(0.05, sensitivity)));
  }

  function makeLouder(wave) {
    let peak = 0;
    for (const value of wave) {
      peak = Math.max(peak, Math.abs(value));
    }
    return peak > 0 ? wave.map((value) => (value * 0.9) / peak) : wave;
  }

  // Far-away cries are sometimes recognised only when made louder, others only as recorded, so try both.
  function findCry(getScore, wave, sensitivity) {
    const threshold = getThreshold(sensitivity);
    let score = getScore(wave);
    if (score < threshold) {
      score = Math.max(score, getScore(makeLouder(wave)));
    }
    return { isCry: score >= threshold, score: Number(score.toFixed(3)), threshold };
  }

  // Score is the strongest "crying" probability in any one-second window of 16 kHz mono sound.
  async function detect(wave16k, sensitivity) {
    const { engine, model } = await load();
    const getScore = (wave) => Math.max(...model.run(wave).cry.map((pair) => Math.max(pair[0], pair[1])));
    return findCry(getScore, wave16k.subarray(0, engine.SR * MAX_SECONDS), sensitivity);
  }

  globalScope.CryPatternDetector = { load, detect, findCry, getThreshold };
})(typeof window !== "undefined" ? window : globalThis);
