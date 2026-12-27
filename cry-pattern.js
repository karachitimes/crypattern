(function (globalScope) {
  "use strict";

  // Describes the rhythm of a cry. Studies link longer cry sounds to more distress across groups of babies,
  // but have no cut-off for one clip and no link to the reason, so this only describes and compares.

  const MIN_SOUND_SECONDS = 0.25;
  const MIN_PAUSE_SECONDS = 0.1;
  const MAX_PAUSE_SECONDS = 3;
  const MIN_SECONDS_FOR_RATE = 10;
  const MIN_SECONDS_FOR_TREND = 8;
  const MIN_EARLIER_CRIES = 5;

  function median(values) {
    const sorted = values.slice().sort((a, b) => a - b);
    return sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0;
  }

  function measure(picture, envelope) {
    const isLoud = globalScope.CryPatternFace.createLoudnessTest(envelope);
    if (!picture || !isLoud) {
      return null;
    }
    const step = envelope.stepSeconds;
    const runs = [];
    envelope.values.forEach((_, i) => {
      const loud = isLoud(i * step);
      const last = runs[runs.length - 1];
      if (last && last.loud === loud) {
        last.seconds += step;
      } else {
        runs.push({ loud, seconds: step });
      }
    });
    // Join sounds split by a dip too short to be a breath.
    const joined = [];
    for (const run of runs) {
      const last = joined[joined.length - 1];
      if (last && (last.loud === run.loud || (!run.loud && run.seconds < MIN_PAUSE_SECONDS - 0.001))) {
        last.seconds += run.seconds;
      } else {
        joined.push(Object.assign({}, run));
      }
    }
    const isCry = (run) => run && run.loud && run.seconds >= MIN_SOUND_SECONDS;
    const cries = joined.filter(isCry);
    if (!cries.length) {
      return null;
    }
    const pauses = joined.filter(
      (run, i) => !run.loud && run.seconds <= MAX_PAUSE_SECONDS && isCry(joined[i - 1]) && isCry(joined[i + 1])
    );

    let trend = null;
    if (picture.seconds >= MIN_SECONDS_FOR_TREND) {
      const third = Math.floor(picture.columns / 3);
      const first = picture.pitch.slice(0, third).filter(Boolean);
      const last = picture.pitch.slice(-third).filter(Boolean);
      if (first.length >= 10 && last.length >= 10) {
        const ratio = median(last) / median(first);
        trend = ratio >= 1.15 ? "rising" : ratio <= 0.87 ? "falling" : "steady";
      }
    }
    const round = (v) => Number(v.toFixed(2));
    return {
      crySeconds: round(median(cries.map((run) => run.seconds))),
      pauseSeconds: pauses.length ? round(median(pauses.map((run) => run.seconds))) : null,
      perMinute: picture.seconds >= MIN_SECONDS_FOR_RATE ? Math.round((cries.length / picture.seconds) * 60) : null,
      trend
    };
  }

  function clean(raw) {
    if (!raw || !Number.isFinite(raw.crySeconds)) {
      return null;
    }
    const numberOrNull = (v) => (Number.isFinite(v) ? v : null);
    return {
      crySeconds: raw.crySeconds,
      pauseSeconds: numberOrNull(raw.pauseSeconds),
      perMinute: numberOrNull(raw.perMinute),
      trend: ["rising", "falling", "steady"].includes(raw.trend) ? raw.trend : null
    };
  }

  // Compares with this baby's own earlier cries only; babies differ too much from each other.
  function compareWithUsual(pattern, samples) {
    const earlier = samples.filter((s) => s.pattern).map((s) => s.pattern.crySeconds);
    if (!pattern || earlier.length < MIN_EARLIER_CRIES) {
      return null;
    }
    const ratio = pattern.crySeconds / median(earlier);
    return ratio >= 1.4 ? "longer" : ratio <= 0.7 ? "shorter" : "usual";
  }

  globalScope.CryPatternRhythm = { measure, clean, compareWithUsual };
})(typeof window !== "undefined" ? window : globalThis);
