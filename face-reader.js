(function (globalScope) {
  "use strict";

  // Reads lips, eyes and brows on-device with MediaPipe Face Landmarker (see vendor/mediapipe).
  // It reports what the face DID. It cannot read words: babies this young have none.

  const BUNDLE_PATH = "./vendor/mediapipe/vision_bundle.mjs";
  const WASM_PATH = "./vendor/mediapipe/wasm";
  const MODEL_PATH = "./vendor/mediapipe/face_landmarker.task";

  const FACE_VERSION = 1;
  const MIN_FACE_FRAMES = 12;
  const MIN_FACE_COVERAGE = 0.35;
  // The model was made mainly for adult faces, so accept weaker detections than its 0.5 default.
  const MIN_CONFIDENCE = 0.3;
  const FRAME_INTERVAL_MS = 80;
  const MISSES_BEFORE_ROTATING = 4;
  const ROTATIONS = [0, 90, 270, 180];
  const MAX_VIDEO_SECONDS = 30;

  const MOUTH_OPEN_DELTA = 0.07;
  const MOUTH_IS_OPEN = 0.1;
  const MOUTH_WIDE_OPEN = 0.32;
  const EYES_SHUT = 0.14;
  // Calm open eyes measured 0.52. Tightly shut newborn eyes can still measure 0.20-0.28, so that
  // range is reported as "narrow or shut" instead of claiming to know.
  const EYES_OPEN = 0.35;
  // Two photos of crying infants measured mouth 0.20-0.22, eyes 0.07-0.17, brow 0.29-0.73. Provisional.
  const DISTRESS_MOUTH = 0.17;
  const DISTRESS_EYES = 0.2;
  const DISTRESS_BROW = 0.25;
  const YAWN_MIN_SECONDS = 1.5;
  const MAX_LIP_MOVE_SECONDS = 1.2;

  const FACE_FEATURE_NAMES = [
    "mouth_open_mean",
    "mouth_open_std",
    "mouth_width_mean",
    "mouth_width_std",
    "eye_open_mean",
    "brow_down_mean",
    "mouth_moves_per_sec",
    "quiet_mouth_moves_per_sec",
    "eyes_shut_ratio"
  ];

  let landmarkerPromise = null;
  let lastTimestamp = 0;

  function load() {
    if (!landmarkerPromise) {
      landmarkerPromise = (async () => {
        const vision = await import(BUNDLE_PATH);
        const fileset = await vision.FilesetResolver.forVisionTasks(WASM_PATH);
        return vision.FaceLandmarker.createFromOptions(fileset, {
          baseOptions: { modelAssetPath: MODEL_PATH, delegate: "CPU" },
          runningMode: "VIDEO",
          numFaces: 1,
          minFaceDetectionConfidence: MIN_CONFIDENCE,
          minFacePresenceConfidence: MIN_CONFIDENCE,
          minTrackingConfidence: MIN_CONFIDENCE,
          outputFaceBlendshapes: true
        });
      })();
      landmarkerPromise.catch(() => {
        landmarkerPromise = null;
      });
    }
    return landmarkerPromise;
  }

  // All lengths are divided by the eye-corner distance, so camera distance and rotation cancel out.
  function measureFace(landmarks, blendshapes, width, height) {
    const dist = (a, b) =>
      Math.hypot((landmarks[a].x - landmarks[b].x) * width, (landmarks[a].y - landmarks[b].y) * height);
    const eyeSpan = dist(33, 263);
    if (!(eyeSpan > 0)) {
      return null;
    }
    const shape = {};
    for (const item of blendshapes || []) {
      shape[item.categoryName] = item.score;
    }
    const pair = (name) => ((shape[name + "Left"] || 0) + (shape[name + "Right"] || 0)) / 2;
    const eyeRatio = (top, bottom, outer, inner) => dist(top, bottom) / Math.max(1e-6, dist(outer, inner));

    return {
      mouthOpen: dist(13, 14) / eyeSpan,
      mouthWidth: dist(61, 291) / eyeSpan,
      eyeOpen: (eyeRatio(159, 145, 33, 133) + eyeRatio(386, 374, 263, 362)) / 2,
      browDown: pair("browDown")
    };
  }

  function mouthState(mouthOpen) {
    return mouthOpen >= MOUTH_WIDE_OPEN ? "wide" : mouthOpen >= MOUTH_IS_OPEN ? "open" : "closed";
  }

  function eyesState(eyeOpen) {
    return eyeOpen < EYES_SHUT ? "shut" : eyeOpen < EYES_OPEN ? "narrow" : "open";
  }

  // The few points needed to draw the face later. Positions are shares of width and height; radii of width.
  function describeShape(landmarks, width, height) {
    const point = (i) => [landmarks[i].x, landmarks[i].y];
    const middle = (a, b) => [(landmarks[a].x + landmarks[b].x) / 2, (landmarks[a].y + landmarks[b].y) / 2];
    const dx = (a, b) => (landmarks[b].x - landmarks[a].x) * width;
    const dy = (a, b) => (landmarks[b].y - landmarks[a].y) * height;
    const half = (a, b) => Math.hypot(dx(a, b), dy(a, b)) / 2 / width;
    return {
      ratio: height / width,
      center: middle(10, 152),
      radius: half(10, 152),
      eyes: [[point(33), point(133)], [point(362), point(263)]],
      mouth: {
        center: middle(13, 14),
        halfWidth: half(61, 291),
        halfHeight: half(13, 14),
        angle: Math.atan2(dy(61, 291), dx(61, 291))
      }
    };
  }

  // Babies lie sideways or upside down relative to the phone; try each quarter turn until a face appears.
  function createTracker(landmarker) {
    let rotationIdx = 0;
    let misses = 0;
    return function detect(source, width, height) {
      lastTimestamp = Math.max(lastTimestamp + 1, performance.now());
      const result = landmarker.detectForVideo(
        source,
        lastTimestamp,
        { rotationDegrees: ROTATIONS[rotationIdx] }
      );
      const landmarks = result.faceLandmarks && result.faceLandmarks[0];
      if (!landmarks) {
        misses += 1;
        if (misses >= MISSES_BEFORE_ROTATING) {
          misses = 0;
          rotationIdx = (rotationIdx + 1) % ROTATIONS.length;
        }
        return null;
      }
      misses = 0;
      const shapes = result.faceBlendshapes && result.faceBlendshapes[0];
      const measures = measureFace(landmarks, shapes && shapes.categories, width, height);
      return measures ? { measures, shape: describeShape(landmarks, width, height) } : null;
    };
  }

  // Follows a live <video>. onFrame receives each measured frame so the page can draw it.
  async function startLive(videoEl, onFrame) {
    const detect = createTracker(await load());
    const frames = [];
    let startMs = performance.now();

    // A slow phone simply skips ticks; browsers never stack up overlapping interval calls.
    function tick() {
      if (videoEl.readyState < 2 || !videoEl.videoWidth) {
        return;
      }
      const t = (performance.now() - startMs) / 1000;
      const hit = detect(videoEl, videoEl.videoWidth, videoEl.videoHeight);
      const frame = { t, m: hit ? hit.measures : null, shape: hit ? hit.shape : null };
      frames.push(frame);
      if (onFrame) {
        onFrame(frame);
      }
    }
    const timerId = setInterval(tick, FRAME_INTERVAL_MS);

    return {
      // Call when audio recording begins, so face times and sound times share one zero point.
      markStart() {
        startMs = performance.now();
        frames.length = 0;
      },
      stop() {
        clearInterval(timerId);
        return frames;
      }
    };
  }

  function waitForEvent(target, name, timeoutMs) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => finish(new Error("Video took too long to respond.")), timeoutMs);
      const onOk = () => finish(null);
      const onError = () => finish(new Error("This video format cannot be opened."));
      function finish(err) {
        clearTimeout(timer);
        target.removeEventListener(name, onOk);
        target.removeEventListener("error", onError);
        if (err) {
          reject(err);
        } else {
          resolve();
        }
      }
      target.addEventListener(name, onOk);
      target.addEventListener("error", onError);
    });
  }

  async function readVideoFile(blob, onProgress) {
    const detect = createTracker(await load());
    const video = document.createElement("video");
    const url = URL.createObjectURL(blob);
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    const frames = [];
    try {
      const ready = waitForEvent(video, "loadeddata", 15000);
      video.src = url;
      await ready;
      // Browser-recorded clips can report an infinite length; the seek loop then stops at the real end.
      const length = Number.isFinite(video.duration) ? video.duration : MAX_VIDEO_SECONDS;
      const limit = Math.min(length, MAX_VIDEO_SECONDS);
      for (let t = 0; t < limit; t += 0.1) {
        const seeked = waitForEvent(video, "seeked", 5000);
        video.currentTime = t;
        await seeked;
        if (video.currentTime < t - 0.2) {
          break;
        }
        const hit = detect(video, video.videoWidth, video.videoHeight);
        frames.push({ t, m: hit ? hit.measures : null, shape: hit ? hit.shape : null });
        if (onProgress) {
          onProgress(Math.min(1, t / limit));
        }
      }
    } finally {
      video.removeAttribute("src");
      video.load();
      URL.revokeObjectURL(url);
    }
    return frames;
  }

  function stats(values) {
    if (!values.length) {
      return { mean: 0, std: 0 };
    }
    const mean = values.reduce((sum, v) => sum + v, 0) / values.length;
    const variance = values.reduce((sum, v) => sum + (v - mean) * (v - mean), 0) / values.length;
    return { mean, std: Math.sqrt(variance) };
  }

  function percentile(values, p) {
    const sorted = values.slice().sort((a, b) => a - b);
    return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
  }

  function createLoudnessTest(envelope) {
    if (!envelope || !envelope.values.length) {
      return null;
    }
    const level = Math.max(0.01, percentile(envelope.values, 0.95) * 0.25);
    return (t) => {
      const idx = Math.round(t / envelope.stepSeconds);
      return (envelope.values[idx] || 0) >= level;
    };
  }

  function findMouthMoves(seen, restOpen) {
    const openAt = restOpen + MOUTH_OPEN_DELTA;
    const closeAt = restOpen + MOUTH_OPEN_DELTA * 0.6;
    const moves = [];
    let current = null;
    for (const frame of seen) {
      const open = frame.m.mouthOpen;
      if (!current && open >= openAt) {
        current = { start: frame.t, end: frame.t, peak: open, startedClosed: frame !== seen[0] };
      } else if (current) {
        current.end = frame.t;
        current.peak = Math.max(current.peak, open);
        if (open < closeAt) {
          moves.push(Object.assign(current, { finished: true }));
          current = null;
        }
      }
    }
    if (current) {
      moves.push(Object.assign(current, { finished: false }));
    }
    return moves;
  }

  // Pure function: turns timed face measures plus the sound envelope into observations and features.
  function summarize(frames, envelope) {
    const seen = frames.filter((f) => f.m);
    const coverage = frames.length ? seen.length / frames.length : 0;
    if (seen.length < MIN_FACE_FRAMES || coverage < MIN_FACE_COVERAGE) {
      return {
        version: FACE_VERSION,
        ok: false,
        coverage,
        reason:
          "The baby's face was not visible long enough to read. Hold the phone closer, in good light, with the whole face in view.",
        observations: [],
        features: null
      };
    }

    const isLoud = createLoudnessTest(envelope);
    const pick = (key) => seen.map((f) => f.m[key]);
    const seconds = Math.max(0.5, seen[seen.length - 1].t - seen[0].t);
    const restOpen = percentile(pick("mouthOpen"), 0.1);
    const moves = findMouthMoves(seen, restOpen);
    const isQuietMove = (mv) => {
      if (!isLoud) {
        return false;
      }
      for (let t = mv.start; t <= mv.end + 0.001; t += 0.05) {
        if (isLoud(t)) {
          return false;
        }
      }
      return true;
    };

    const loudFrame = isLoud ? seen.find((f) => isLoud(f.t)) : null;
    const cryStart = loudFrame ? loudFrame.t : null;
    const quietMoves = moves.filter(isQuietMove);
    // Once crying starts, a silent open mouth or shut eyes is a pause for breath, not a cue.
    const earlyMoves = quietMoves.filter((mv) => cryStart === null || mv.end <= cryStart);
    const lipMoves = earlyMoves.filter(
      (mv) => mv.finished && mv.startedClosed && mv.end - mv.start <= MAX_LIP_MOVE_SECONDS
    );
    const yawns = earlyMoves.filter(
      (mv) => mv.end - mv.start >= YAWN_MIN_SECONDS && mv.peak >= MOUTH_WIDE_OPEN
    );

    const cryFrames = isLoud ? seen.filter((f) => isLoud(f.t)) : [];
    const share = (list, test) => (list.length ? list.filter(test).length / list.length : 0);
    const eyesShut = (f) => f.m.eyeOpen < EYES_SHUT;
    const strongFace = share(
      cryFrames,
      (f) =>
        f.m.eyeOpen < DISTRESS_EYES &&
        f.m.mouthOpen >= DISTRESS_MOUTH &&
        f.m.browDown >= DISTRESS_BROW
    );
    const lipMovesBeforeCry = cryStart === null ? 0 : lipMoves.length;

    const observations = [];
    if (lipMoves.length >= 2) {
      observations.push({ id: "lip_moves", count: lipMoves.length, beforeCry: lipMovesBeforeCry });
    }
    if (yawns.length > 0) {
      observations.push({ id: "yawn", count: yawns.length });
    }
    if (cryFrames.length >= 5 && strongFace >= 0.4) {
      observations.push({ id: "strong_distress", share: strongFace });
    }
    if (isLoud && cryStart === null && share(seen, eyesShut) >= 0.6) {
      observations.push({ id: "eyes_closing", share: share(seen, eyesShut) });
    }

    const mouthOpen = stats(pick("mouthOpen"));
    const mouthWidth = stats(pick("mouthWidth"));
    const features = [
      mouthOpen.mean,
      mouthOpen.std,
      mouthWidth.mean,
      mouthWidth.std,
      stats(pick("eyeOpen")).mean,
      stats(pick("browDown")).mean,
      moves.length / seconds,
      quietMoves.length / seconds,
      share(seen, eyesShut)
    ].map((v) => Number(v.toFixed(5)));

    return {
      version: FACE_VERSION,
      ok: true,
      coverage: Number(coverage.toFixed(3)),
      seconds: Number(seconds.toFixed(2)),
      cryStart: cryStart === null ? null : Number(cryStart.toFixed(2)),
      mouthMoves: moves.length,
      mouthOpenShare: Number(share(seen, (f) => f.m.mouthOpen >= MOUTH_IS_OPEN).toFixed(3)),
      lipMoves: lipMoves.length,
      lipMovesBeforeCry,
      eyesNarrowShare: Number(share(seen, (f) => f.m.eyeOpen < EYES_OPEN).toFixed(3)),
      eyesShutShare: Number(share(seen, eyesShut).toFixed(3)),
      widestMouth: Number(Math.max(...pick("mouthOpen")).toFixed(3)),
      observations,
      features
    };
  }

  globalScope.CryPatternFace = {
    FACE_VERSION,
    FACE_FEATURE_NAMES,
    load,
    createTracker,
    startLive,
    readVideoFile,
    summarize,
    createLoudnessTest,
    mouthState,
    eyesState
  };
})(typeof window !== "undefined" ? window : globalThis);
