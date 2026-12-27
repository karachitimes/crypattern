(function (globalScope) {
  "use strict";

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

  function getLabelName(labelId) {
    return LABEL_MAP[labelId] ? LABEL_MAP[labelId].name : labelId;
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

    let normalization = null;
    const centroids = {};

    if (verified.length >= 2) {
      normalization = computeNormalization(verified);
      const dims = normalization.means.length;
      const sums = {};
      for (const sample of verified) {
        if (!sums[sample.label]) {
          sums[sample.label] = new Array(dims).fill(0);
        }
        const norm = normalizeVector(sample.features, normalization.means, normalization.stds);
        for (let d = 0; d < dims; d += 1) {
          sums[sample.label][d] += norm[d];
        }
      }
      for (const lbl of Object.keys(sums)) {
        centroids[lbl] = sums[lbl].map((val) => Number((val / labelCounts[lbl]).toFixed(5)));
      }
    }

    return {
      profileId,
      algorithm: "distance-weighted-knn-plus-centroid-v1",
      updatedAt: new Date().toISOString(),
      totalVerified: verified.length,
      labelCounts,
      readyLabels,
      minSamplesPerLabel: threshold,
      isReady,
      normalization,
      centroids,
      feedbackStats: {
        confirmed: feedbackConfirmed,
        corrected: feedbackCorrected,
        previousVersion: previousModel ? (previousModel.version || 0) : 0
      },
      version: previousModel ? (previousModel.version || 0) + 1 : 1
    };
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
          appliedNotes.push("Feed overdue (" + hoursSinceFeed.toFixed(1) + "h): nudged Hungry up");
        }
      } else if (hoursSinceFeed <= 0.75) {
        if (multipliers.hungry !== undefined) {
          multipliers.hungry *= 0.80;
        }
        if (context.burpedAfterFeed === "no" && multipliers.gas !== undefined) {
          multipliers.gas *= 1.35;
          appliedNotes.push("Recent feed without burp: nudged Gas / Burp up");
        } else {
          appliedNotes.push("Recently fed (" + hoursSinceFeed.toFixed(1) + "h ago): lowered Hungry weight");
        }
      }
    }

    if (Number.isFinite(hoursSinceSleep) && hoursSinceSleep >= 0) {
      if (hoursSinceSleep >= 2.0 && multipliers.sleepy !== undefined) {
        multipliers.sleepy *= 1.32;
        appliedNotes.push("Awake " + hoursSinceSleep.toFixed(1) + "h: nudged Sleepy up");
      } else if (hoursSinceSleep <= 0.5 && multipliers.sleepy !== undefined) {
        multipliers.sleepy *= 0.82;
      }
    }

    if (context.diaperWet === "yes" && multipliers.discomfort !== undefined) {
      multipliers.discomfort *= 1.35;
      appliedNotes.push("Wet diaper noted: nudged Discomfort up");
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

  function predictCry(featureVector, verifiedSamples, modelState, context, config) {
    const minSamples = Math.max(1, Number(config && config.minSamplesPerLabel) || 3);
    const confThreshold = Math.min(0.95, Math.max(0.25, Number(config && config.confidenceThreshold) || 0.5));

    const eligibleLabels = {};
    for (const sample of verifiedSamples) {
      if (sample.verified && sample.label) {
        eligibleLabels[sample.label] = (eligibleLabels[sample.label] || 0) + 1;
      }
    }
    const readyLabels = Object.keys(eligibleLabels).filter((lbl) => eligibleLabels[lbl] >= minSamples);

    if (!modelState || !modelState.normalization || readyLabels.length < MIN_REQUIRED_LABELS) {
      return {
        status: "cold_start",
        suggestedLabel: null,
        confidence: 0,
        readyLabels,
        labelCounts: eligibleLabels,
        minSamplesPerLabel: minSamples,
        minRequiredLabels: MIN_REQUIRED_LABELS,
        reason:
          "Learning mode: record and confirm at least " +
          minSamples +
          " cries in at least " +
          MIN_REQUIRED_LABELS +
          " categories (e.g. Hungry & Sleepy) to unlock suggestions."
      };
    }

    // Score strictly across categories that have reached the minimum sample count.
    const trainingPool = verifiedSamples.filter(
      (s) => s.verified && readyLabels.includes(s.label) && Array.isArray(s.features)
    );
    const { means, stds } = modelState.normalization;
    const targetNorm = normalizeVector(featureVector, means, stds);

    const neighbors = trainingPool
      .map((sample) => {
        const sampleNorm = normalizeVector(sample.features, means, stds);
        return {
          id: sample.id,
          label: sample.label,
          createdAt: sample.createdAt,
          distance: euclideanDistance(targetNorm, sampleNorm)
        };
      })
      .sort((a, b) => a.distance - b.distance);

    const k = Math.min(MAX_K, neighbors.length);
    const topNeighbors = neighbors.slice(0, k);

    const knnRaw = {};
    for (const lbl of readyLabels) {
      knnRaw[lbl] = 0;
    }
    for (const neighbor of topNeighbors) {
      const weight = 1 / (neighbor.distance + 0.15);
      knnRaw[neighbor.label] += weight;
    }
    const knnScores = normalizeScores(knnRaw);

    const centroidRaw = {};
    for (const lbl of readyLabels) {
      const centroid = modelState.centroids[lbl];
      if (!centroid) {
        centroidRaw[lbl] = 0;
        continue;
      }
      const dist = euclideanDistance(targetNorm, centroid);
      // Scale distance softly relative to feature dimensionality for stable probabilities.
      const scaledDist = dist / Math.sqrt(Math.max(1, targetNorm.length));
      centroidRaw[lbl] = Math.exp(-scaledDist * 1.4);
    }
    const centroidScores = normalizeScores(centroidRaw);

    const acousticScores = {};
    for (const lbl of readyLabels) {
      acousticScores[lbl] = KNN_WEIGHT * knnScores[lbl] + CENTROID_WEIGHT * centroidScores[lbl];
    }

    const { multipliers, appliedNotes } = computeContextMultipliers(readyLabels, context);
    const fusedRaw = {};
    for (const lbl of readyLabels) {
      fusedRaw[lbl] = acousticScores[lbl] * multipliers[lbl];
    }
    const finalScores = normalizeScores(fusedRaw);

    const ranked = readyLabels
      .map((lbl) => ({
        label: lbl,
        name: getLabelName(lbl),
        finalScore: finalScores[lbl],
        acousticScore: acousticScores[lbl],
        knnScore: knnScores[lbl],
        centroidScore: centroidScores[lbl]
      }))
      .sort((a, b) => b.finalScore - a.finalScore);

    const top = ranked[0];
    const secondScore = ranked.length > 1 ? ranked[1].finalScore : 0;
    const margin = top.finalScore - secondScore;

    if (top.finalScore < confThreshold || margin < MIN_CONFIDENCE_MARGIN) {
      return {
        status: "low_confidence",
        suggestedLabel: null,
        confidence: Number(top.finalScore.toFixed(3)),
        margin: Number(margin.toFixed(3)),
        ranked,
        contextNotes: appliedNotes,
        topNeighbors: topNeighbors.slice(0, 3),
        reason:
          "Uncertain match (" +
          Math.round(top.finalScore * 100) +
          "% top score, threshold " +
          Math.round(confThreshold * 100) +
          "%). Rather than guessing, please pick the real reason below to teach the app."
      };
    }

    return {
      status: "suggested",
      suggestedLabel: top.label,
      suggestedName: top.name,
      confidence: Number(top.finalScore.toFixed(3)),
      margin: Number(margin.toFixed(3)),
      ranked,
      contextNotes: appliedNotes,
      topNeighbors: topNeighbors.slice(0, 3),
      reason: "Matched against " + trainingPool.length + " verified cries for this baby."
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
