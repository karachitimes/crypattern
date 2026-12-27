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
    return { total: pool.length, right, guess: Math.max(...Object.values(countLabels(pool))) };
  }

  function computeContextMultipliers(labels, context) {
    const multipliers = {};
    const appliedNotes = [];
    for (const lbl of labels) {
      multipliers[lbl] = 1.0;
    }

    if (!context || typeof context !== "object") {
      return { multipliers, appliedNotes };
    }

    const hoursSinceFeed =
      context.hoursSinceFeed !== "" && context.hoursSinceFeed !== null && context.hoursSinceFeed !== undefined
        ? Number(context.hoursSinceFeed)
        : NaN;
    const hoursSinceSleep =
      context.hoursSinceSleep !== "" && context.hoursSinceSleep !== null && context.hoursSinceSleep !== undefined
        ? Number(context.hoursSinceSleep)
        : NaN;

    if (Number.isFinite(hoursSinceFeed) && hoursSinceFeed >= 0) {
      if (hoursSinceFeed >= 2.5) {
        if (multipliers.hungry !== undefined) {
          multipliers.hungry *= 1.38;
          appliedNotes.push(t("Feed overdue ({hours}h): nudged Hungry up", { hours: hoursSinceFeed.toFixed(1) }));
        }
      } else if (hoursSinceFeed <= 0.75) {
        if (multipliers.hungry !== undefined) {
          multipliers.hungry *= 0.80;
        }
        if (context.burpedAfterFeed === "no" && multipliers.gas !== undefined) {
          multipliers.gas *= 1.35;
          appliedNotes.push(t("Recent feed without burp: nudged Gas / Burp up"));
        } else {
          appliedNotes.push(t("Recently fed ({hours}h ago): lowered Hungry weight", { hours: hoursSinceFeed.toFixed(1) }));
        }
      }
    }

    if (Number.isFinite(hoursSinceSleep) && hoursSinceSleep >= 0) {
      if (hoursSinceSleep >= 2.0 && multipliers.sleepy !== undefined) {
        multipliers.sleepy *= 1.32;
        appliedNotes.push(t("Awake {hours}h: nudged Sleepy up", { hours: hoursSinceSleep.toFixed(1) }));
      } else if (hoursSinceSleep <= 0.5 && multipliers.sleepy !== undefined) {
        multipliers.sleepy *= 0.82;
      }
    }

    if (context.diaperWet === "yes" && multipliers.discomfort !== undefined) {
      multipliers.discomfort *= 1.35;
      appliedNotes.push(t("Wet diaper noted: nudged Discomfort up"));
    }

    return { multipliers, appliedNotes };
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

  function predictCry(featureVector, verifiedSamples, context, config) {
    const minSamples = Math.max(1, Number(config && config.minSamplesPerLabel) || 3);
    const minClarity = Math.min(0.9, Math.max(0.05, Number(config && config.matchClarity) || 0.25));

    const eligibleLabels = {};
    for (const sample of verifiedSamples) {
      if (sample.verified && sample.label) {
        eligibleLabels[sample.label] = (eligibleLabels[sample.label] || 0) + 1;
      }
    }
    const readyLabels = Object.keys(eligibleLabels).filter((lbl) => eligibleLabels[lbl] >= minSamples);

    if (readyLabels.length < MIN_REQUIRED_LABELS) {
      return {
        status: "cold_start",
        suggestedLabel: null,
        clarity: 0,
        readyLabels,
        labelCounts: eligibleLabels,
        minSamplesPerLabel: minSamples,
        minRequiredLabels: MIN_REQUIRED_LABELS,
        reason:
          t(
            "Learning mode: record and confirm at least {min} cries in at least {labels} categories (e.g. Hungry & Sleepy) to unlock suggestions.",
            { min: minSamples, labels: MIN_REQUIRED_LABELS }
          )
      };
    }

    // Score strictly across categories that have reached the minimum sample count.
    const trainingPool = verifiedSamples.filter(
      (s) => s.verified && readyLabels.includes(s.label) && Array.isArray(s.features)
    );
    const acousticScores = scoreSound(featureVector, trainingPool, readyLabels);

    const faceScores = scoreFace(
      config && config.faceFeatures,
      trainingPool,
      readyLabels,
      minSamples
    );

    const { multipliers, appliedNotes } = computeContextMultipliers(readyLabels, context);
    if (faceScores) {
      appliedNotes.push(t("Face compared with this baby's earlier faces"));
    }
    const fusedRaw = {};
    for (const lbl of readyLabels) {
      const senses = faceScores
        ? (1 - FACE_WEIGHT) * acousticScores[lbl] + FACE_WEIGHT * faceScores[lbl]
        : acousticScores[lbl];
      fusedRaw[lbl] = senses * multipliers[lbl];
    }
    const finalScores = normalizeScores(fusedRaw);

    const ranked = readyLabels
      .map((lbl) => ({
        label: lbl,
        name: getLabelName(lbl),
        finalScore: finalScores[lbl],
        acousticScore: acousticScores[lbl]
      }))
      .sort((a, b) => b.finalScore - a.finalScore);

    const top = ranked[0];
    const secondScore = ranked.length > 1 ? ranked[1].finalScore : 0;
    const margin = top.finalScore - secondScore;
    // 0 = no better than an even split between the labels, 1 = only one label fits.
    // A raw score cannot be used here: with two labels the winner always has at least half.
    const even = 1 / readyLabels.length;
    const clarity = (top.finalScore - even) / (1 - even);

    if (clarity < minClarity || margin < MIN_CONFIDENCE_MARGIN) {
      return {
        status: "low_confidence",
        suggestedLabel: null,
        clarity: Number(clarity.toFixed(3)),
        margin: Number(margin.toFixed(3)),
        ranked,
        contextNotes: appliedNotes,
        reason:
          t("No clear match with earlier cries. Rather than guessing, please pick the real reason below to teach the app.")
      };
    }

    return {
      status: "suggested",
      suggestedLabel: top.label,
      suggestedName: top.name,
      clarity: Number(clarity.toFixed(3)),
      margin: Number(margin.toFixed(3)),
      ranked,
      contextNotes: appliedNotes,
      comparedWith: trainingPool.length
    };
  }

  globalScope.CryPatternClassifier = {
    CRY_LABELS,
    MIN_REQUIRED_LABELS,
    getLabelName,
    buildProfileModel,
    predictCry
  };
})(typeof window !== "undefined" ? window : globalThis);
