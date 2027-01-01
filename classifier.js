(function (globalScope) {
  "use strict";

  const { t } = globalScope.CryPatternI18n;

  const CRY_LABELS = [
    { id: "hungry", name: "Hungry", hint: "Feeding rhythm or overdue feed" },
    { id: "sleepy", name: "Sleepy / Tired", hint: "Over-tired, long wake window" },
    { id: "discomfort", name: "Discomfort / Diaper", hint: "Wet diaper, temperature, tight clothes" },
    { id: "soothing", name: "Needs Soothing", hint: "Wants holding, closeness, or calm" },
    { id: "gas", name: "Gas / Burp", hint: "Post-feed discomfort or trapped air" },
    { id: "pain", name: "Pain / Unwell", hint: "Sudden sharp cry — check baby closely" }
  ];

  const LABEL_MAP = CRY_LABELS.reduce((acc, item) => {
    acc[item.id] = item;
    return acc;
  }, {});

  const VARIANCE_FLOOR = 1e-4;
  const MIN_REQUIRED_LABELS = 2;
  const MIN_CONFIDENCE_MARGIN = 0.08;
  const MIN_CLARITY = 0.25;
  // Sound may move the percentages only if its hits would come from luck less than 1 time in 20.
  const MAX_LUCK = 0.05;
  const KNN_WEIGHT = 0.6;
  const CENTROID_WEIGHT = 0.4;
  const MAX_K = 5;
  // Sound stays in charge; the face only nudges, because face models are weaker on babies.
  const FACE_WEIGHT = 0.25;

  function getLabelName(labelId) {
    return LABEL_MAP[labelId] ? t(LABEL_MAP[labelId].name) : labelId;
  }

  function computeNormalization(samples) {
    const dims = samples[0].features.length;
    const means = new Array(dims).fill(0);
    const varSums = new Array(dims).fill(0);
    const stds = new Array(dims).fill(1);

    for (const sample of samples) {
      for (let d = 0; d < dims; d += 1) {
        means[d] += sample.features[d] || 0;
      }
    }
    for (let d = 0; d < dims; d += 1) {
      means[d] /= samples.length;
    }

    for (const sample of samples) {
      for (let d = 0; d < dims; d += 1) {
        const diff = (sample.features[d] || 0) - means[d];
        varSums[d] += diff * diff;
      }
    }
    for (let d = 0; d < dims; d += 1) {
      const variance = varSums[d] / Math.max(1, samples.length);
      stds[d] = Math.sqrt(Math.max(VARIANCE_FLOOR, variance));
    }

    return { means, stds };
  }

  function normalizeVector(vec, means, stds) {
    const out = new Array(means.length);
    for (let d = 0; d < means.length; d += 1) {
      out[d] = ((vec[d] || 0) - means[d]) / (stds[d] || 1);
    }
    return out;
  }

  function euclideanDistance(a, b) {
    let sumSq = 0;
    for (let i = 0; i < a.length; i += 1) {
      const diff = a[i] - b[i];
      sumSq += diff * diff;
    }
    return Math.sqrt(sumSq);
  }

  function buildProfileModel(profileId, allSamples, minSamplesPerLabel, previousModel) {
    const threshold = Math.max(1, Number(minSamplesPerLabel) || 3);
    const verified = allSamples.filter((s) => s.verified && s.label && Array.isArray(s.features));
    const labelCounts = {};

    for (const sample of verified) {
      labelCounts[sample.label] = (labelCounts[sample.label] || 0) + 1;
    }

    const readyLabels = Object.keys(labelCounts).filter((lbl) => labelCounts[lbl] >= threshold);
    const isReady = readyLabels.length >= MIN_REQUIRED_LABELS;

    const feedbackConfirmed = verified.filter((s) => s.feedbackOutcome === "confirmed").length;
    const feedbackCorrected = verified.filter((s) => s.feedbackOutcome === "corrected").length;

    const selfCheck = isReady
      ? runSelfCheck(verified.filter((s) => readyLabels.includes(s.label)), readyLabels)
      : null;

    return {
      profileId,
      algorithm: "distance-weighted-knn-plus-centroid-v2",
      updatedAt: new Date().toISOString(),
      totalVerified: verified.length,
      labelCounts,
      readyLabels,
      minSamplesPerLabel: threshold,
      isReady,
      selfCheck,
      feedbackStats: {
        confirmed: feedbackConfirmed,
        corrected: feedbackCorrected,
        previousVersion: previousModel ? (previousModel.version || 0) : 0
      },
      version: previousModel ? (previousModel.version || 0) + 1 : 1
    };
  }

  function countLabels(samples) {
    const counts = {};
    for (const sample of samples) {
      counts[sample.label] = (counts[sample.label] || 0) + 1;
    }
    return counts;
  }

  // Shares out a total of 1 between the labels by closeness of sound. Not a probability.
  function scoreSound(featureVector, pool, labels) {
    const { means, stds } = computeNormalization(pool);
    const target = normalizeVector(featureVector, means, stds);
    const rows = pool.map((s) => ({
      label: s.label,
      vector: normalizeVector(s.features, means, stds)
    }));

    const nearest = rows
      .map((row) => ({ label: row.label, distance: euclideanDistance(target, row.vector) }))
      .sort((a, b) => a.distance - b.distance)
      .slice(0, MAX_K);
    const knnRaw = {};
    const centroidRaw = {};
    for (const lbl of labels) {
      knnRaw[lbl] = 0;
      const own = rows.filter((row) => row.label === lbl);
      const centroid = target.map((_, d) => own.reduce((sum, row) => sum + row.vector[d], 0) / own.length);
      const distance = euclideanDistance(target, centroid) / Math.sqrt(target.length);
      centroidRaw[lbl] = Math.exp(-distance * 1.4);
    }
    for (const neighbor of nearest) {
      knnRaw[neighbor.label] += 1 / (neighbor.distance + 0.15);
    }

    const knn = normalizeScores(knnRaw);
    const centroid = normalizeScores(centroidRaw);
    const scores = {};
    for (const lbl of labels) {
      scores[lbl] = KNN_WEIGHT * knn[lbl] + CENTROID_WEIGHT * centroid[lbl];
    }
    return scores;
  }

  // Hides each saved cry in turn and checks whether the others name it correctly.
  // "guess" is what always answering the most common label would have scored.
  function runSelfCheck(pool, labels) {
    let right = 0;
    for (const sample of pool) {
      const scores = scoreSound(sample.features, pool.filter((s) => s !== sample), labels);
      const top = labels.reduce((best, lbl) => (scores[lbl] > scores[best] ? lbl : best), labels[0]);
      right += top === sample.label ? 1 : 0;
    }
    const total = pool.length;
    const guess = Math.max(...Object.values(countLabels(pool)));
    return { total, right, guess, proven: right > guess && chanceOfLuck(right, total, guess / total) < MAX_LUCK };
  }

  // How often luck alone would be right at least `right` times.
  function chanceOfLuck(right, total, luckRate) {
    let term = Math.pow(1 - luckRate, total);
    let below = 0;
    for (let k = 0; k < right; k += 1) {
      below += term;
      term *= ((total - k) / (k + 1)) * (luckRate / (1 - luckRate));
    }
    return Math.max(0, 1 - below);
  }

  const hoursOrNaN = (value) => (value === "" || value == null ? NaN : Number(value));

  function toBin(hours, low, high) {
    return hours >= high ? "long" : hours < low ? "short" : hours >= low ? "middle" : null;
  }

  // Facts a parent can check. "usual" is how often each answer is expected for a reason. These are starting
  // guesses based on common care advice, not study results; each baby's own records gradually replace them.
  const CARE_FACTS = [
    {
      read: (c) => toBin(hoursOrNaN(c.hoursSinceFeed), 1, 2.5),
      usual: { hungry: { short: 0.05, middle: 0.35, long: 0.6 }, gas: { short: 0.5, middle: 0.3, long: 0.2 } },
      other: { short: 0.3, middle: 0.4, long: 0.3 },
      note: (c) => t("Last feed {hours}h ago", { hours: c.hoursSinceFeed })
    },
    {
      read: (c) => toBin(hoursOrNaN(c.hoursSinceSleep), 0.5, 1.5),
      usual: { sleepy: { short: 0.05, middle: 0.25, long: 0.7 } },
      other: { short: 0.3, middle: 0.4, long: 0.3 },
      note: (c) => t("Awake for {hours}h", { hours: c.hoursSinceSleep })
    },
    {
      read: (c) => (c.diaperWet === "yes" || c.diaperWet === "dry" ? c.diaperWet : null),
      usual: { discomfort: { yes: 0.7, dry: 0.3 } },
      other: { yes: 0.25, dry: 0.75 },
      note: (c) => t(c.diaperWet === "yes" ? "Diaper is wet" : "Diaper is dry")
    },
    {
      read: (c) => (c.burpedAfterFeed === "yes" || c.burpedAfterFeed === "no" ? c.burpedAfterFeed : null),
      usual: { gas: { yes: 0.15, no: 0.85 } },
      other: { yes: 0.6, no: 0.4 },
      note: (c) => t(c.burpedAfterFeed === "yes" ? "Has burped" : "Has not burped")
    }
  ];
  // Only signs that were seen count: a sign nobody tapped may simply not have been noticed.
  const SIGNS = {
    hands_mouth: { usual: { hungry: 0.6 }, other: 0.15 },
    turns_away: { usual: { soothing: 0.4, gas: 0.3, pain: 0.3 }, other: 0.12 },
    yawns: { usual: { sleepy: 0.65 }, other: 0.12 }
  };
  // The starting guess counts as this many of the baby's own cries.
  const GUESS_STRENGTH = 4;
  // The facts overlap (a long gap since a feed and hands at the mouth), so never claim near-certainty.
  const MAX_PROBABILITY = 0.95;

  function learnRate(matching, asked, guess) {
    return (matching + GUESS_STRENGTH * guess) / (asked + GUESS_STRENGTH);
  }

  // Chance of each reason before listening: how often this baby had it, then the facts and signs of this cry.
  function weighFacts(samples, context, clueIds) {
    const weights = {};
    const evidence = [];
    const own = {};
    for (const { id } of CRY_LABELS) {
      own[id] = samples.filter((s) => s.label === id);
      weights[id] = own[id].length + 1;
    }
    if (samples.length) {
      evidence.push(t("{count} earlier cries of this baby", { count: samples.length }));
    }
    for (const fact of CARE_FACTS) {
      const answer = fact.read(context);
      if (!answer) {
        continue;
      }
      for (const { id } of CRY_LABELS) {
        const answers = own[id].map((s) => fact.read(s.context || {})).filter(Boolean);
        const guess = (fact.usual[id] || fact.other)[answer];
        weights[id] *= learnRate(answers.filter((a) => a === answer).length, answers.length, guess);
      }
      evidence.push(fact.note(context));
    }
    for (const clueId of clueIds.filter((id) => SIGNS[id])) {
      const sign = SIGNS[clueId];
      for (const { id } of CRY_LABELS) {
        const asked = own[id].filter((s) => Array.isArray(s.clues));
        weights[id] *= learnRate(asked.filter((s) => s.clues.includes(clueId)).length, asked.length, sign.usual[id] || sign.other);
      }
      evidence.push(t(globalScope.CryPatternClues.getClue(clueId).name));
    }
    return { weights, evidence };
  }

  function normalizeScores(rawMap) {
    const keys = Object.keys(rawMap);
    let total = 0;
    for (const k of keys) {
      total += Math.max(0, rawMap[k]);
    }
    const normalized = {};
    for (const k of keys) {
      normalized[k] = total > 0 ? Math.max(0, rawMap[k]) / total : 0;
    }
    return normalized;
  }

  // Compares this face with the baby's own earlier faces. Returns null until every ready label has enough.
  function scoreFace(faceFeatures, samples, readyLabels, minSamples) {
    if (!Array.isArray(faceFeatures)) {
      return null;
    }
    const pool = samples
      .filter(
        (s) =>
          readyLabels.includes(s.label) &&
          s.face &&
          Array.isArray(s.face.features) &&
          s.face.features.length === faceFeatures.length
      )
      .map((s) => ({ label: s.label, features: s.face.features }));
    const enough = readyLabels.every(
      (lbl) => pool.filter((s) => s.label === lbl).length >= minSamples
    );
    if (!enough) {
      return null;
    }

    const { means, stds } = computeNormalization(pool);
    const target = normalizeVector(faceFeatures, means, stds);
    const raw = {};
    for (const lbl of readyLabels) {
      const rows = pool.filter((s) => s.label === lbl);
      const centroid = means.map(
        (_, d) => rows.reduce((sum, s) => sum + s.features[d], 0) / rows.length
      );
      const dist = euclideanDistance(target, normalizeVector(centroid, means, stds));
      raw[lbl] = Math.exp((-dist / Math.sqrt(target.length)) * 1.4);
    }
    return normalizeScores(raw);
  }

  // Which earlier cries does this one sound like? Returns null unless sound has beaten luck for this baby.
  // On 457 labelled cries from 221 babies, sound alone named the reason no better than chance, so it must earn its say.
  function hearReason(featureVector, soundSamples, minSamples, faceFeatures) {
    const counts = countLabels(soundSamples);
    const labels = Object.keys(counts).filter((lbl) => counts[lbl] >= minSamples);
    if (labels.length < MIN_REQUIRED_LABELS) {
      return null;
    }
    const pool = soundSamples.filter((s) => labels.includes(s.label));
    const selfCheck = runSelfCheck(pool, labels);
    if (!selfCheck.proven) {
      return null;
    }
    const sound = scoreSound(featureVector, pool, labels);
    const face = scoreFace(faceFeatures, pool, labels, minSamples);
    const score = (lbl) => (face ? (1 - FACE_WEIGHT) * sound[lbl] + FACE_WEIGHT * face[lbl] : sound[lbl]);
    const [top, second] = labels.map((lbl) => ({ label: lbl, score: score(lbl) })).sort((a, b) => b.score - a.score);
    // 0 = an even split between the reasons, 1 = only one fits.
    const clarity = (top.score - 1 / labels.length) / (1 - 1 / labels.length);
    if (clarity < MIN_CLARITY || top.score - second.score < MIN_CONFIDENCE_MARGIN) {
      return null;
    }
    // How much a sound match is worth: its hit rate, pulled towards luck while there are few cries.
    const luck = selfCheck.guess / selfCheck.total;
    const hitRate = (selfCheck.right + 6 * luck) / (selfCheck.total + 6);
    return { label: top.label, weight: hitRate / (1 - hitRate) / (luck / (1 - luck)), selfCheck };
  }

  // Chance of every reason for this cry. Suggests one only when it reaches config.minProbability.
  // config.soundSamples: the cries whose sound may be compared (default: all verified ones).
  function predictCry(featureVector, samples, context, config) {
    const usable = (list) => list.filter((s) => s.verified && LABEL_MAP[s.label]);
    const minSamples = Math.max(1, Number(config.minSamplesPerLabel) || 3);
    const minProbability = Math.min(MAX_PROBABILITY, Math.max(0.5, Number(config.minProbability) || 0.75));

    const { weights, evidence } = weighFacts(usable(samples), context || {}, config.clues || []);
    const heard = hearReason(
      featureVector,
      usable(config.soundSamples || samples).filter((s) => Array.isArray(s.features)),
      minSamples,
      config.faceFeatures
    );
    if (heard) {
      weights[heard.label] *= heard.weight;
      evidence.push(
        t("Sounds like earlier \"{name}\" cries (right {right} of {total} times in the self-check)", {
          name: getLabelName(heard.label),
          right: heard.selfCheck.right,
          total: heard.selfCheck.total
        })
      );
    }

    const shares = normalizeScores(weights);
    const ranked = CRY_LABELS.map(({ id }) => ({ label: id, name: getLabelName(id), probability: shares[id] })).sort(
      (a, b) => b.probability - a.probability
    );
    if (ranked[0].probability > MAX_PROBABILITY) {
      const shrink = (1 - MAX_PROBABILITY) / (1 - ranked[0].probability);
      ranked.forEach((r, i) => (r.probability = i ? r.probability * shrink : MAX_PROBABILITY));
    }
    const top = ranked[0];
    const isSure = top.probability >= minProbability;
    return {
      status: isSure ? "suggested" : "low_confidence",
      suggestedLabel: isSure ? top.label : null,
      probability: Number(top.probability.toFixed(3)),
      minProbability,
      ranked,
      evidence,
      usedSound: Boolean(heard)
    };
  }

  // How often earlier suggestions made with a percentage turned out right.
  function getTrackRecord(samples) {
    const judged = samples.filter((s) => s.verified && s.suggestedLabel && typeof s.probability === "number");
    return { total: judged.length, right: judged.filter((s) => s.suggestedLabel === s.label).length };
  }

  globalScope.CryPatternClassifier = {
    CRY_LABELS,
    MIN_REQUIRED_LABELS,
    getLabelName,
    buildProfileModel,
    predictCry,
    getTrackRecord
  };
})(typeof window !== "undefined" ? window : globalThis);
