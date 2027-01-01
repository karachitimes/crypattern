(function () {
  "use strict";

  const { t, setLanguage, collectStaticTexts } = window.CryPatternI18n;
  const DB = window.CryPatternDB;
  const AudioEngine = window.CryPatternAudio;
  const Classifier = window.CryPatternClassifier;
  const FaceReader = window.CryPatternFace;
  const CryDetector = window.CryPatternDetector;
  const Replay = window.CryPatternReplay;
  const Soothe = window.CryPatternSoothe;
  const Clues = window.CryPatternClues;
  const Rhythm = window.CryPatternRhythm;

  const state = {
    settings: Object.assign({}, DB.DEFAULT_SETTINGS),
    profiles: [],
    samples: [],
    model: null,
    activeTab: "analyze",
    mediaRecorder: null,
    mediaStream: null,
    audioChunks: [],
    recordStartMs: 0,
    recordTimerId: null,
    vizCtx: null,
    vizAnalyser: null,
    vizRafId: null,
    pendingAudioBlob: null,
    pendingAudioSource: "mic",
    pendingAnalysis: null,
    pendingPrediction: null,
    pendingFace: null,
    replay: null,
    // tried: step ids that did not work for the current cry. settledBy: step waiting for its time.
    // clues: what the parent noticed. timerEnd: when the current step's 5 minutes are over.
    soothe: { tried: [], settledBy: null, clues: [], timerEnd: null },
    isSaving: false,
    faceSession: null,
    isStarting: false,
    previewObjectUrl: null,
    historyObjectUrls: [],
    pendingImportPayload: null,
    toastTimeoutId: null
  };

  function el(id) {
    return document.getElementById(id);
  }

  function showToast(message) {
    const toastEl = el("toast");
    toastEl.textContent = message;
    toastEl.classList.add("visible");
    if (state.toastTimeoutId) {
      clearTimeout(state.toastTimeoutId);
    }
    state.toastTimeoutId = setTimeout(() => {
      toastEl.classList.remove("visible");
    }, 3200);
  }

  function showBanner(message, tone) {
    const banner = el("global-banner");
    banner.textContent = message;
    banner.className = "banner " + (tone || "warm");
    banner.hidden = false;
  }

  function clearBanner() {
    el("global-banner").hidden = true;
  }

  function applyTheme(theme) {
    const resolved = theme === "light" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", resolved);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute("content", resolved === "light" ? "#f4f6f8" : "#141d2b");
    }
  }

  function updateConnectionStatus() {
    const pill = el("connection-status");
    if (navigator.onLine) {
      pill.textContent = t("Ready • Local Only");
      pill.classList.remove("offline");
    } else {
      pill.textContent = t("Offline Mode Active");
      pill.classList.add("offline");
    }
  }

  function formatTimer(seconds) {
    const clamped = Math.max(0, Math.floor(seconds));
    const mins = String(Math.floor(clamped / 60)).padStart(2, "0");
    const secs = String(clamped % 60).padStart(2, "0");
    return mins + ":" + secs;
  }

  function formatRelativeAge(birthDateStr) {
    const birth = birthDateStr ? new Date(birthDateStr + "T00:00:00") : new Date(NaN);
    if (Number.isNaN(birth.getTime())) {
      return t("Age not set");
    }
    const diffDays = Math.floor((Date.now() - birth.getTime()) / (1000 * 60 * 60 * 24));
    if (diffDays < 0) {
      return t("Expected soon");
    }
    if (diffDays < 14) {
      return t("{n} days old", { n: diffDays });
    }
    const weeks = Math.floor(diffDays / 7);
    if (weeks < 12) {
      return t("{n} weeks old", { n: weeks });
    }
    return t("{n} months old", { n: Math.floor(diffDays / 30.4) });
  }

  function formatDateTime(iso) {
    if (!iso) {
      return "";
    }
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) {
      return iso;
    }
    return dt.toLocaleString(undefined, {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit"
    });
  }

  function clearHistoryObjectUrls() {
    for (const url of state.historyObjectUrls) {
      URL.revokeObjectURL(url);
    }
    state.historyObjectUrls = [];
  }

  function clearPreviewAudio() {
    const audioEl = el("preview-audio");
    state.replay.clear();
    if (state.previewObjectUrl) {
      URL.revokeObjectURL(state.previewObjectUrl);
      state.previewObjectUrl = null;
    }
    audioEl.removeAttribute("src");
    audioEl.hidden = true;
  }

  function setPreviewAudio(blob) {
    clearPreviewAudio();
    const url = URL.createObjectURL(blob);
    state.previewObjectUrl = url;
    const audioEl = el("preview-audio");
    audioEl.src = url;
    audioEl.hidden = false;
  }

  function clearIdleCanvas() {
    const canvas = el("waveform-canvas");
    const ctx = canvas.getContext("2d");
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = getComputedStyle(document.documentElement).getPropertyValue("--border").trim() || "#2a3a54";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, canvas.height / 2);
    ctx.lineTo(canvas.width, canvas.height / 2);
    ctx.stroke();
  }

  function stopVisualizer() {
    if (state.vizRafId) {
      cancelAnimationFrame(state.vizRafId);
      state.vizRafId = null;
    }
    if (state.vizCtx && typeof state.vizCtx.close === "function") {
      state.vizCtx.close().catch(() => {});
    }
    state.vizCtx = null;
    state.vizAnalyser = null;
  }

  function startVisualizer(stream) {
    stopVisualizer();
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) {
      return;
    }
    const ctxAudio = new AudioCtx();
    const source = ctxAudio.createMediaStreamSource(stream);
    const analyser = ctxAudio.createAnalyser();
    analyser.fftSize = 256;
    source.connect(analyser);

    state.vizCtx = ctxAudio;
    state.vizAnalyser = analyser;

    const canvas = el("waveform-canvas");
    const ctx = canvas.getContext("2d");
    const data = new Uint8Array(analyser.frequencyBinCount);

    function draw() {
      if (!state.vizAnalyser) {
        return;
      }
      state.vizRafId = requestAnimationFrame(draw);
      analyser.getByteTimeDomainData(data);

      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = getComputedStyle(document.documentElement).getPropertyValue("--accent").trim() || "#68c3b8";
      ctx.beginPath();

      const sliceWidth = canvas.width / data.length;
      let x = 0;
      for (let i = 0; i < data.length; i += 1) {
        const y = (data[i] / 128.0) * (canvas.height / 2);
        if (i === 0) {
          ctx.moveTo(x, y);
        } else {
          ctx.lineTo(x, y);
        }
        x += sliceWidth;
      }
      ctx.lineTo(canvas.width, canvas.height / 2);
      ctx.stroke();
    }

    draw();
  }

  function stopMediaStream() {
    if (state.mediaStream) {
      state.mediaStream.getTracks().forEach((track) => track.stop());
      state.mediaStream = null;
    }
  }

  function getSupportedRecorderMimeType() {
    if (typeof MediaRecorder === "undefined" || typeof MediaRecorder.isTypeSupported !== "function") {
      return "";
    }
    const candidates = [
      "audio/webm;codecs=opus",
      "audio/webm",
      "audio/mp4",
      "audio/ogg;codecs=opus"
    ];
    for (const mime of candidates) {
      if (MediaRecorder.isTypeSupported(mime)) {
        return mime;
      }
    }
    return "";
  }

  function collectContextInputs() {
    return {
      hoursSinceFeed: el("ctx-feed").value.trim(),
      hoursSinceSleep: el("ctx-sleep").value.trim(),
      diaperWet: el("ctx-diaper").value,
      burpedAfterFeed: el("ctx-burp").value
    };
  }

  function clearContextInputs() {
    el("ctx-feed").value = "";
    el("ctx-sleep").value = "";
    el("ctx-diaper").value = "unknown";
    el("ctx-burp").value = "unknown";
    el("ctx-notes").value = "";
  }

  // Asks the browser not to evict the baby's records when the phone runs low on space.
  async function protectStorage() {
    if (!navigator.storage || !navigator.storage.persist) {
      return;
    }
    if (!(await navigator.storage.persisted()) && state.profiles.length) {
      await navigator.storage.persist();
    }
    await renderStorageStatus();
  }

  async function renderStorageStatus() {
    const isSafe = Boolean(
      navigator.storage && navigator.storage.persisted && (await navigator.storage.persisted())
    );
    el("storage-status").textContent = isSafe
      ? t("Storage: protected. The browser will not clear this data by itself.")
      : t("Storage: not protected yet. The browser may clear this data if the phone runs low on space, so keep backups. Installing the app helps.");
  }

  function hasCurrentFeatures(sample) {
    return sample.featureVersion === AudioEngine.FEATURE_VERSION;
  }

  // Cries saved by an older version were measured differently. Re-measure those whose recording was kept.
  async function upgradeOldSamples(samples) {
    for (const sample of samples) {
      if (hasCurrentFeatures(sample) || !(sample.audioBlob instanceof Blob)) {
        continue;
      }
      try {
        const analysis = await AudioEngine.analyzeAudioBlob(sample.audioBlob, state.settings.crySensitivity);
        if (hasUsableSound(analysis)) {
          await DB.updateSampleFeatures(sample.id, analysis.features, AudioEngine.FEATURE_VERSION);
          sample.features = analysis.features;
          sample.featureVersion = AudioEngine.FEATURE_VERSION;
        }
      } catch (err) {
        console.warn("Could not re-measure an older recording", err);
      }
    }
  }

  function getTrainingSamples() {
    return state.samples.filter((s) => s.verified && s.label && hasCurrentFeatures(s));
  }

  function getActiveProfile() {
    return state.profiles.find((p) => p.id === state.settings.activeProfileId) || null;
  }

  async function refreshProfileData() {
    const active = getActiveProfile();
    if (!active) {
      state.samples = [];
      state.model = null;
      return;
    }
    state.samples = await DB.listSamplesByProfile(active.id);
    await upgradeOldSamples(state.samples);
    const existingModel = await DB.getModel(active.id);
    const rebuilt = Classifier.buildProfileModel(
      active.id,
      getTrainingSamples(),
      state.settings.minSamplesPerLabel,
      existingModel
    );
    state.model = await DB.saveModel(rebuilt);
  }

  async function reloadAllState() {
    state.settings = await DB.getSettings();
    applyTheme(state.settings.theme);
    setLanguage(state.settings.language);
    updateConnectionStatus();

    state.profiles = await DB.listProfiles();
    if (state.profiles.length > 0) {
      const stillExists = state.profiles.some((p) => p.id === state.settings.activeProfileId);
      if (!stillExists) {
        state.settings.activeProfileId = state.profiles[0].id;
        await DB.saveSetting("activeProfileId", state.settings.activeProfileId);
      }
    } else if (state.settings.activeProfileId !== null) {
      state.settings.activeProfileId = null;
      await DB.saveSetting("activeProfileId", null);
    }

    await refreshProfileData();
    renderAll();
  }

  function renderProfileSelect() {
    const select = el("active-profile-select");
    select.innerHTML = "";
    if (!state.profiles.length) {
      const opt = document.createElement("option");
      opt.value = "";
      opt.textContent = t("No baby yet");
      select.appendChild(opt);
      select.disabled = true;
      return;
    }

    select.disabled = false;
    for (const profile of state.profiles) {
      const opt = document.createElement("option");
      opt.value = profile.id;
      opt.textContent = profile.name;
      if (profile.id === state.settings.activeProfileId) {
        opt.selected = true;
      }
      select.appendChild(opt);
    }
  }

  function renderAnalyzeVisibility() {
    const hasProfile = Boolean(getActiveProfile());
    el("no-profile-card").hidden = hasProfile;
    el("analyze-workspace").hidden = !hasProfile;
  }

  function renderReadinessCard() {
    const textEl = el("readiness-summary-text");
    const barsEl = el("readiness-bars");
    barsEl.innerHTML = "";

    const active = getActiveProfile();
    if (!active) {
      return;
    }

    const minPerLabel = Number(state.settings.minSamplesPerLabel) || 3;
    const counts = state.model ? state.model.labelCounts : {};
    const readyCount = state.model ? state.model.readyLabels.length : 0;

    if (state.model && state.model.isReady) {
      textEl.textContent = t("{name}: {count} cries saved. The sound of {labels} reasons can be compared.", {
        name: active.name,
        count: state.model.totalVerified,
        labels: readyCount
      });
    } else {
      textEl.textContent = t(
        "{name}: percentages already work and improve with every saved cry. To compare sounds too, save at least {min} cries each for {labels} reasons.",
        { name: active.name, min: minPerLabel, labels: Classifier.MIN_REQUIRED_LABELS }
      );
    }

    const check = state.model && state.model.selfCheck;
    const checkEl = el("self-check-text");
    checkEl.hidden = !check;
    if (check) {
      checkEl.textContent =
        t(
          "Self-check on saved cries: the match was right {right} of {total} times. Always answering the most common reason would be right {guess} times.",
          check
        ) +
        " " +
        t(
          check.proven
            ? "This is better than guessing, so sound counts in the percentages."
            : "This does not yet beat guessing, so sound is left out of the percentages."
        );
    }

    const oldCount = state.samples.filter((s) => s.verified && !hasCurrentFeatures(s)).length;
    const oldEl = el("old-samples-text");
    oldEl.hidden = oldCount === 0;
    oldEl.textContent = t(
      "{count} older cries stay in History but are not used for matching, because the way sound is measured has improved.",
      { count: oldCount }
    );

    for (const cat of Classifier.CRY_LABELS) {
      const count = counts[cat.id] || 0;
      const pct = Math.min(100, Math.round((count / minPerLabel) * 100));

      const row = document.createElement("div");
      row.className = "progress-row";

      const head = document.createElement("div");
      head.className = "score-bar-head";
      const nameSpan = document.createElement("span");
      nameSpan.textContent = t(cat.name);
      const valSpan = document.createElement("span");
      valSpan.textContent =
        count >= minPerLabel
          ? t("{count} / {min} ready", { count, min: minPerLabel })
          : count + " / " + minPerLabel;
      head.appendChild(nameSpan);
      head.appendChild(valSpan);

      const track = document.createElement("div");
      track.className = "score-track";
      const fill = document.createElement("div");
      fill.className = count >= minPerLabel ? "score-fill" : "score-fill warm";
      fill.style.width = pct + "%";
      track.appendChild(fill);

      row.appendChild(head);
      row.appendChild(track);
      barsEl.appendChild(row);
    }
  }

  // What was seen, and how far that can honestly be taken. No face sign proves a cause, so none is stated as one.
  function describeFaceObservation(obs) {
    if (obs.id === "lip_moves") {
      return {
        title: t(
          obs.beforeCry > 0
            ? "Lips opened and closed {count} times without sound ({before} before crying began)"
            : "Lips opened and closed {count} times without sound",
          { count: obs.count, before: obs.beforeCry }
        ),
        meaning:
          t("Possible early hunger cue. Check when the last feed was.")
      };
    }
    if (obs.id === "yawn") {
      return {
        title: t("Long, quiet, wide mouth opening (looks like a yawn)"),
        meaning: t("May be tired. Babies also yawn at other times, such as before a feed.")
      };
    }
    if (obs.id === "eyes_closing") {
      return {
        title: t("Eyes mostly closed while quiet"),
        meaning: t("The baby may be drowsy.")
      };
    }
    return {
      title: t("Strong distress face: eyes squeezed, brows pulled down, mouth wide open"),
      meaning:
        t("The baby is very upset. This face appears with pain, but the same face appears with other distress, so it cannot tell you the cause. Check the baby and the urgent signs below.")
    };
  }

  function renderFaceResult() {
    const box = el("face-result");
    const face = state.pendingFace;
    box.hidden = !face;
    if (!face) {
      return;
    }
    const summaryEl = el("face-summary");
    const listEl = el("face-observations");
    listEl.innerHTML = "";

    if (!face.ok) {
      summaryEl.textContent = t(face.reason);
      return;
    }
    summaryEl.textContent =
      t("Face seen {seen}% of the time. Mouth open {open}%, eyes narrow or shut {shut}%.", {
        seen: Math.round(face.coverage * 100),
        open: Math.round(face.mouthOpenShare * 100),
        shut: Math.round(face.eyesNarrowShare * 100)
      });

    const items = face.observations.length
      ? face.observations.map(describeFaceObservation)
      : [{ title: t("No clear face sign"), meaning: t("This does not mean nothing is wrong. A calm face does not rule out pain.") }];
    for (const item of items) {
      const li = document.createElement("li");
      const strong = document.createElement("strong");
      strong.textContent = item.title;
      const meaning = document.createElement("div");
      meaning.className = "muted";
      meaning.textContent = item.meaning;
      li.appendChild(strong);
      li.appendChild(meaning);
      listEl.appendChild(li);
    }
  }

  function toPercent(probability) {
    return Math.round(probability * 100);
  }

  // Works out the chances again whenever the parent adds a fact, so the answer always uses all that is known.
  function updatePrediction() {
    const analysis = state.pendingAnalysis;
    if (!analysis) {
      return;
    }
    const face = state.pendingFace;
    // Without a cry there is no reason to look for.
    state.pendingPrediction = !analysis.isCryLikely
      ? null
      : Classifier.predictCry(analysis.features, state.samples, collectContextInputs(), {
          soundSamples: getTrainingSamples(),
          clues: state.soothe.clues,
          minSamplesPerLabel: state.settings.minSamplesPerLabel,
          minProbability: state.settings.minProbability,
          faceFeatures: face && face.ok ? face.features : null
        });
  }

  function refreshPrediction() {
    updatePrediction();
    renderAnalysisResult();
  }

  // The parent was there, so their word beats the detector's.
  function handleConfirmCry() {
    const analysis = state.pendingAnalysis;
    if (!analysis) {
      return;
    }
    analysis.isCryLikely = true;
    analysis.reason = "You confirmed that this was your baby crying.";
    analysis.pattern = Rhythm.measure(analysis.picture, analysis.envelope);
    refreshPrediction();
  }

  function renderAnalysisResult() {
    const card = el("analysis-result-card");
    if (!state.pendingAnalysis) {
      card.hidden = true;
      return;
    }

    card.hidden = false;
    renderFaceResult();
    const analysis = state.pendingAnalysis;
    const prediction = state.pendingPrediction;

    el("metric-cry-score").textContent = Math.round(analysis.cryScore * 100) + "%";
    el("metric-voiced").textContent = analysis.voicedSeconds.toFixed(2) + "s";
    el("metric-pitch").textContent =
      analysis.diagnostics.f0MedianHz > 0 ? Math.round(analysis.diagnostics.f0MedianHz) + " Hz" : "—";

    const statusBanner = el("analysis-status-banner");
    statusBanner.className = analysis.isCryLikely ? "banner success" : "banner warm";
    statusBanner.textContent = t(analysis.reason);
    if (!analysis.isCryLikely) {
      statusBanner.textContent +=
        " " +
        (hasUsableSound(analysis)
          ? t("If it really was your baby, tap the button and the app will work out the reason.")
          : t("Nothing to learn from this clip, so it cannot be saved."));
    }

    el("confirm-cry-btn").hidden = analysis.isCryLikely || !hasUsableSound(analysis);

    const predBox = el("prediction-box");
    const suggestEl = el("suggestion-highlight");
    const breakdownEl = el("score-breakdown");
    const ctxNotesEl = el("context-notes-list");
    breakdownEl.innerHTML = "";
    ctxNotesEl.textContent = "";

    if (prediction) {
      predBox.hidden = false;
      suggestEl.hidden = false;
      const top = prediction.ranked[0];
      if (prediction.status === "suggested") {
        suggestEl.className = "banner success";
        suggestEl.textContent = t("Most likely: {name}, about {pct}%.", { name: top.name, pct: toPercent(top.probability) });
        if (top.label === "pain") {
          suggestEl.className = "banner danger";
          suggestEl.textContent += " " + t("Check the urgent signs below now.");
        }
        const record = Classifier.getTrackRecord(state.samples);
        if (record.total >= 3) {
          suggestEl.textContent +=
            " " + t("When the app was this sure before, it was right {right} of {total} times.", record);
        }
      } else {
        suggestEl.className = "banner warm";
        suggestEl.textContent =
          (prediction.evidence.length
            ? t("Not sure yet. Closest: {name}, about {pct}% (a suggestion needs {min}%).", {
                name: top.name,
                pct: toPercent(top.probability),
                min: toPercent(prediction.minProbability)
              })
            : t("Nothing is known about this cry yet, so every reason is equally likely.")) +
          " " +
          t("Fill in feeding, sleep and diaper above, and tap the signs you see below. The percentages update at once.");
      }

      for (const item of prediction.ranked) {
        const row = document.createElement("div");
        row.className = "score-bar-row";

        const head = document.createElement("div");
        head.className = "score-bar-head";
        const lbl = document.createElement("span");
        lbl.textContent = item.name;
        const pct = document.createElement("span");
        pct.textContent = toPercent(item.probability) + "%";
        head.appendChild(lbl);
        head.appendChild(pct);

        const track = document.createElement("div");
        track.className = "score-track";
        const fill = document.createElement("div");
        fill.className =
          prediction.suggestedLabel === item.label ? "score-fill" : "score-fill warm";
        fill.style.width = toPercent(item.probability) + "%";
        track.appendChild(fill);

        row.appendChild(head);
        row.appendChild(track);
        breakdownEl.appendChild(row);
      }

      ctxNotesEl.textContent = [
        prediction.evidence.length ? t("Based on: {notes}.", { notes: prediction.evidence.join(" • ") }) : "",
        prediction.usedSound ? "" : t("The sound itself does not point to a reason yet."),
        t("An estimate, not a diagnosis.")
      ]
        .filter(Boolean)
        .join(" ");
    } else {
      predBox.hidden = true;
    }

    renderPattern();
    renderSoothe();
    const labelGrid = el("label-buttons-grid");
    labelGrid.innerHTML = "";
    el("teach-section").hidden = !hasUsableSound(analysis);
    for (const cat of Classifier.CRY_LABELS) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className =
        prediction && prediction.suggestedLabel === cat.id ? "label-btn suggested" : "label-btn";

      const title = document.createElement("span");
      title.className = "label-btn-title";
      title.textContent =
        prediction && prediction.suggestedLabel === cat.id
          ? t("Confirm: {name}", { name: t(cat.name) })
          : t(cat.name);

      const hint = document.createElement("span");
      hint.className = "label-btn-hint";
      hint.textContent = t(cat.hint);

      btn.appendChild(title);
      btn.appendChild(hint);
      btn.addEventListener("click", () => handleSaveLabeledSample(cat.id));
      labelGrid.appendChild(btn);
    }
  }

  function renderPattern() {
    const box = el("cry-pattern-text");
    const pattern = state.pendingAnalysis.pattern;
    box.hidden = !pattern;
    if (!pattern) {
      return;
    }
    const parts = [t("Each cry sound lasts about {n} seconds.", { n: pattern.crySeconds.toFixed(1) })];
    if (pattern.pauseSeconds !== null) {
      parts.push(t("Pauses last about {n} seconds.", { n: pattern.pauseSeconds.toFixed(1) }));
    }
    if (pattern.perMinute !== null) {
      parts.push(t("About {n} cry sounds a minute.", { n: pattern.perMinute }));
    }
    if (pattern.trend === "rising" || pattern.trend === "falling") {
      parts.push(t(pattern.trend === "rising" ? "The pitch is rising." : "The pitch is falling."));
    }
    const usual = Rhythm.compareWithUsual(pattern, state.samples);
    if (usual === "longer") {
      parts.push(t("The cry sounds are longer than usual for this baby."));
    } else if (usual === "shorter") {
      parts.push(t("The cry sounds are shorter than usual for this baby."));
    }
    parts.push(t("This describes the cry, not its reason. A mild cry does not mean all is well."));
    box.textContent = parts.join(" ");
  }

  function renderClues() {
    for (const [boxId, kind] of [["clue-signs", "sign"], ["clue-tips", "tip"]]) {
      const box = el(boxId);
      box.innerHTML = "";
      for (const clue of Clues.CLUES.filter((c) => c.kind === kind)) {
        const chosen = state.soothe.clues.includes(clue.id);
        const button = document.createElement("button");
        button.type = "button";
        button.className = "clue-btn";
        button.setAttribute("aria-pressed", String(chosen));
        button.textContent = t(clue.name);
        // Noted afterwards, a clue would be coloured by knowing what worked.
        button.disabled = Boolean(state.soothe.settledBy);
        button.addEventListener("click", () => {
          const { clues } = state.soothe;
          state.soothe.clues = chosen ? clues.filter((id) => id !== clue.id) : clues.concat(clue.id);
          // Only visible signs can change the suggested step, so a running timer survives a sound tip.
          if (kind === "sign") {
            state.soothe.timerEnd = null;
          }
          refreshPrediction();
        });
        box.appendChild(button);
      }
    }
  }

  function renderSootheTimer() {
    const box = el("soothe-timer");
    const { timerEnd, settledBy } = state.soothe;
    box.hidden = !timerEnd || Boolean(settledBy);
    if (box.hidden) {
      return;
    }
    const left = Math.ceil((timerEnd - Date.now()) / 1000);
    box.textContent =
      left > 0
        ? t("Keep going: {time}", { time: formatTimer(left) })
        : t("{n} minutes are over. Still crying? Try the next step.", { n: Soothe.TRY_MINUTES });
  }

  function renderClueStats() {
    const results = Clues.testClues(state.samples);
    el("clue-stats-card").hidden = !results.length;
    const list = el("clue-stats-list");
    list.innerHTML = "";
    for (const result of results) {
      const item = document.createElement("li");
      const name = document.createElement("strong");
      name.textContent = t(result.clue.name);
      const counts = document.createElement("div");
      counts.className = "muted";
      const step = t(Soothe.getStep(result.clue.step).name);
      counts.textContent = [
        t("With this clue: {step} worked {hits} of {noted} times.", { step, hits: result.hits, noted: result.noted }),
        result.others
          ? t("Without it: {hits} of {noted} times.", { hits: result.otherHits, noted: result.others })
          : "",
        t(result.holds ? "It seems to hold for this baby." : "Not shown for this baby so far.")
      ].join(" ");
      item.append(name, counts);
      list.appendChild(item);
    }
  }

  function renderAgeCard() {
    const active = getActiveProfile();
    const facts = active ? Clues.getAgeFacts(active.birthDate, Date.now()).map((fact) => t(fact)) : [];
    const { total, evening } = Clues.countEvening(state.samples);
    if (facts.length && total >= 5) {
      facts.push(t("In your records, {evening} of {total} live recordings were between 4 pm and midnight.", { evening, total }));
    }
    el("age-card").hidden = !facts.length;
    const list = el("age-facts");
    list.innerHTML = "";
    for (const fact of facts) {
      const item = document.createElement("li");
      item.textContent = fact;
      list.appendChild(item);
    }
  }

  function renderSoothe() {
    if (!state.pendingAnalysis) {
      return;
    }
    const { tried, settledBy } = state.soothe;
    const stepEl = el("soothe-step");
    const noteEl = el("soothe-note");
    const buttonsEl = el("soothe-buttons");
    buttonsEl.innerHTML = "";
    const addButton = (text, style, onClick) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "btn " + style;
      button.textContent = text;
      button.addEventListener("click", onClick);
      buttonsEl.appendChild(button);
    };
    renderClues();
    renderSootheTimer();
    const update = (change) => {
      Object.assign(state.soothe, { timerEnd: null }, change);
      renderSoothe();
    };

    el("soothe-tried").textContent = tried.length
      ? t("Did not work: {steps}", { steps: tried.map((id) => t(Soothe.getStep(id).name)).join(", ") })
      : "";

    if (settledBy) {
      stepEl.textContent = t("Settled with: {step}. How long did it take?", { step: t(Soothe.getStep(settledBy).name) });
      noteEl.textContent = t("Wait a few minutes before you choose. A hungry baby can settle in arms for a moment and then cry again.");
      for (const speed of Soothe.SPEEDS) {
        addButton(t(speed.name), "btn-primary", () =>
          handleSaveLabeledSample(Soothe.getStep(settledBy).label, { helped: settledBy, tried, speed: speed.id })
        );
      }
      addButton(t("Started crying again"), "btn-secondary", () =>
        update({ tried: tried.concat(settledBy), settledBy: null })
      );
      return;
    }

    const next = Soothe.orderSteps(
      state.samples,
      collectContextInputs(),
      state.soothe.clues,
      state.pendingPrediction && state.pendingPrediction.suggestedLabel
    ).find(
      (item) => !tried.includes(item.step.id)
    );
    if (!next) {
      stepEl.textContent = t("Nothing has worked yet. Check the urgent signs below, and call a doctor if you are worried.");
      noteEl.textContent = t("If you feel overwhelmed, lay the baby on their back in the cot and step away for a few minutes. Never shake a baby.");
      document.querySelector(".urgent-card").open = true;
      addButton(t("Start again"), "btn-secondary", () => update({ tried: [] }));
      return;
    }
    stepEl.textContent = t("Step {n} of {total}: {action}", {
      n: tried.length + 1,
      total: Soothe.STEPS.length,
      action: t(next.step.action)
    });
    noteEl.textContent = next.tried
      ? t("Worked {worked} of the {tried} times you tried it recently.", next)
      : t("Not tried yet for this baby.");
    if (next.step.tip) {
      noteEl.textContent += " " + t(next.step.tip);
    }
    if (next.step.timed) {
      noteEl.textContent +=
        " " +
        t("Practical rule: stay with one thing for about {n} minutes. Change sooner if the baby gets more upset.", {
          n: Soothe.TRY_MINUTES
        });
    }
    addButton(t("Baby settled"), "btn-primary", () => update({ settledBy: next.step.id }));
    addButton(t("Did not work, next"), "btn-secondary", () => update({ tried: tried.concat(next.step.id) }));
    if (next.step.timed && !state.soothe.timerEnd) {
      addButton(t("Start {n} minute timer", { n: Soothe.TRY_MINUTES }), "btn-secondary", () =>
        update({ timerEnd: Date.now() + Soothe.TRY_MINUTES * 60 * 1000 })
      );
    }
  }

  function renderSootheStats() {
    const summary = Soothe.summarize(state.samples);
    el("soothe-stats-card").hidden = summary.total === 0;
    const barsEl = el("soothe-stats-bars");
    barsEl.innerHTML = "";
    if (!summary.total) {
      return;
    }
    const best = summary.steps.reduce((a, b) => (b.worked > a.worked ? b : a));
    el("soothe-stats-text").textContent = best.worked
      ? t("In the last {total} cries recorded step by step, {worked} settled with: {step}.", {
          total: summary.total,
          worked: best.worked,
          step: t(best.step.name)
        })
      : t("Nothing has settled the baby yet in the {total} cries recorded step by step.", { total: summary.total });
    if (summary.total < 5) {
      el("soothe-stats-text").textContent += " " + t("That is still too few to see a habit.");
    }
    for (const item of summary.steps.filter((s) => s.tried).sort((a, b) => b.worked - a.worked)) {
      const row = document.createElement("div");
      row.className = "score-bar-row";
      const head = document.createElement("div");
      head.className = "score-bar-head";
      const name = document.createElement("span");
      name.textContent = t(item.step.name);
      const count = document.createElement("span");
      count.textContent = t("worked {worked} of {tried} tries", item);
      head.append(name, count);
      const track = document.createElement("div");
      track.className = "score-track";
      const fill = document.createElement("div");
      fill.className = "score-fill";
      fill.style.width = Math.round((item.worked / item.tried) * 100) + "%";
      track.appendChild(fill);
      row.append(head, track);
      barsEl.appendChild(row);
    }
  }

  function describeSoothe(soothe) {
    const parts = [];
    if (soothe.helped) {
      const speed = Soothe.SPEEDS.find((s) => s.id === soothe.speed);
      parts.push(t("Settled with: {step}", { step: t(Soothe.getStep(soothe.helped).name) }) + (speed ? " (" + t(speed.name) + ")" : ""));
    }
    if (soothe.tried.length) {
      parts.push(t("Did not work: {steps}", { steps: soothe.tried.map((id) => t(Soothe.getStep(id).name)).join(", ") }));
    }
    return parts.join(" • ");
  }

  function renderHistoryFilter() {
    const filterEl = el("history-filter");
    const current = filterEl.value || "all";
    filterEl.innerHTML = "";

    const allOpt = document.createElement("option");
    allOpt.value = "all";
    allOpt.textContent = t("All categories");
    filterEl.appendChild(allOpt);

    for (const cat of Classifier.CRY_LABELS) {
      const opt = document.createElement("option");
      opt.value = cat.id;
      opt.textContent = t(cat.name);
      if (cat.id === current) {
        opt.selected = true;
      }
      filterEl.appendChild(opt);
    }
  }

  function renderHistory() {
    clearHistoryObjectUrls();
    renderSootheStats();
    renderClueStats();
    const listEl = el("history-list");
    listEl.innerHTML = "";

    const verified = state.samples.filter((s) => s.verified);
    const confirmed = verified.filter((s) => s.feedbackOutcome === "confirmed").length;
    const corrected = verified.filter((s) => s.feedbackOutcome === "corrected").length;
    const judged = confirmed + corrected;

    el("hist-total").textContent = String(verified.length);
    el("hist-confirmed").textContent = String(confirmed);
    el("hist-accuracy").textContent =
      judged > 0 ? Math.round((confirmed / judged) * 100) + "%" : "—";

    const filter = el("history-filter").value || "all";
    const rows =
      filter === "all" ? state.samples : state.samples.filter((s) => s.label === filter);

    if (!getActiveProfile()) {
      const empty = document.createElement("div");
      empty.className = "card empty-state";
      empty.textContent = t("Add a baby profile first to record cry logs.");
      listEl.appendChild(empty);
      return;
    }

    if (!rows.length) {
      const empty = document.createElement("div");
      empty.className = "card empty-state";
      empty.textContent = t("No cry logs recorded yet for this baby.");
      listEl.appendChild(empty);
      return;
    }

    for (const sample of rows) {
      const card = document.createElement("div");
      card.className = "list-item";

      const head = document.createElement("div");
      head.className = "list-item-head";

      const left = document.createElement("div");
      const tag = document.createElement("span");
      tag.className =
        sample.feedbackOutcome === "confirmed"
          ? "tag success"
          : sample.feedbackOutcome === "corrected"
            ? "tag warm"
            : "tag";
      tag.textContent = Classifier.getLabelName(sample.label || "unlabeled");
      left.appendChild(tag);

      const meta = document.createElement("div");
      meta.className = "muted";
      meta.style.marginTop = "4px";
      const parts = [
        formatDateTime(sample.createdAt),
        t(sample.source === "upload" ? "Uploaded" : sample.source === "camera" ? "Live camera" : "Live mic"),
        sample.durationSeconds.toFixed(1) + "s"
      ];
      if (sample.feedbackOutcome === "confirmed") {
        parts.push(t("Confirmed suggestion"));
      } else if (sample.feedbackOutcome === "corrected" && sample.suggestedLabel) {
        parts.push(t("Corrected from {name}", { name: Classifier.getLabelName(sample.suggestedLabel) }));
      }
      meta.textContent = parts.join(" • ");
      left.appendChild(meta);

      const deleteBtn = document.createElement("button");
      deleteBtn.type = "button";
      deleteBtn.className = "btn btn-danger btn-sm";
      deleteBtn.textContent = t("Delete");
      deleteBtn.addEventListener("click", () => handleDeleteSample(sample.id));

      head.appendChild(left);
      head.appendChild(deleteBtn);
      card.appendChild(head);

      const ctxParts = [];
      if (sample.context && sample.context.hoursSinceFeed !== "" && sample.context.hoursSinceFeed != null) {
        ctxParts.push(t("Feed: {hours}h ago", { hours: sample.context.hoursSinceFeed }));
      }
      if (sample.context && sample.context.hoursSinceSleep !== "" && sample.context.hoursSinceSleep != null) {
        ctxParts.push(t("Awake: {hours}h", { hours: sample.context.hoursSinceSleep }));
      }
      if (sample.context && sample.context.diaperWet === "yes") {
        ctxParts.push(t("Diaper wet"));
      }
      if (ctxParts.length > 0) {
        const ctxEl = document.createElement("div");
        ctxEl.className = "muted";
        ctxEl.style.marginTop = "5px";
        ctxEl.textContent = ctxParts.join(" • ");
        card.appendChild(ctxEl);
      }

      if (sample.face && Array.isArray(sample.face.observations) && sample.face.observations.length) {
        const faceEl = document.createElement("div");
        faceEl.className = "muted";
        faceEl.style.marginTop = "5px";
        faceEl.textContent =
          t("Face: {signs}", {
            signs: sample.face.observations.map((o) => describeFaceObservation(o).title).join(" • ")
          });
        card.appendChild(faceEl);
      }

      if (sample.clues && sample.clues.length) {
        const clueEl = document.createElement("div");
        clueEl.className = "muted";
        clueEl.style.marginTop = "5px";
        clueEl.textContent = t("Noticed: {clues}", {
          clues: sample.clues.map((id) => t(Clues.getClue(id).name)).join(" • ")
        });
        card.appendChild(clueEl);
      }

      if (sample.soothe) {
        const sootheEl = document.createElement("div");
        sootheEl.className = "muted";
        sootheEl.style.marginTop = "5px";
        sootheEl.textContent = describeSoothe(sample.soothe);
        card.appendChild(sootheEl);
      }

      if (sample.notes) {
        const noteEl = document.createElement("div");
        noteEl.style.marginTop = "6px";
        noteEl.style.fontSize = "0.86rem";
        noteEl.textContent = sample.notes;
        card.appendChild(noteEl);
      }

      if (sample.audioBlob instanceof Blob) {
        const url = URL.createObjectURL(sample.audioBlob);
        state.historyObjectUrls.push(url);
        const audio = document.createElement("audio");
        audio.controls = true;
        audio.src = url;
        card.appendChild(audio);
      }

      const relabelRow = document.createElement("div");
      relabelRow.style.marginTop = "8px";
      relabelRow.style.display = "flex";
      relabelRow.style.gap = "8px";
      relabelRow.style.alignItems = "center";

      const relabelSelect = document.createElement("select");
      relabelSelect.className = "profile-select";
      relabelSelect.style.maxWidth = "none";
      relabelSelect.style.flex = "1";
      for (const cat of Classifier.CRY_LABELS) {
        const opt = document.createElement("option");
        opt.value = cat.id;
        opt.textContent = t("Change to: {name}", { name: t(cat.name) });
        if (cat.id === sample.label) {
          opt.selected = true;
        }
        relabelSelect.appendChild(opt);
      }

      const relabelBtn = document.createElement("button");
      relabelBtn.type = "button";
      relabelBtn.className = "btn btn-secondary btn-sm";
      relabelBtn.textContent = t("Update");
      relabelBtn.addEventListener("click", () => handleRelabelSample(sample.id, relabelSelect.value));

      relabelRow.appendChild(relabelSelect);
      relabelRow.appendChild(relabelBtn);
      card.appendChild(relabelRow);

      listEl.appendChild(card);
    }
  }

  let profilesRenderToken = 0;

  async function renderProfiles() {
    const myToken = ++profilesRenderToken;
    const listEl = el("profiles-list");

    if (!state.profiles.length) {
      listEl.innerHTML = "";
      const empty = document.createElement("div");
      empty.className = "card empty-state";
      empty.textContent = t("No baby profiles yet. Tap '+ Add Baby' to create one.");
      listEl.appendChild(empty);
      return;
    }

    const enriched = [];
    for (const profile of state.profiles) {
      const samples =
        profile.id === state.settings.activeProfileId
          ? state.samples
          : await DB.listSamplesByProfile(profile.id);
      enriched.push({ profile, sampleCount: samples.length });
    }

    if (myToken !== profilesRenderToken) {
      return;
    }

    listEl.innerHTML = "";
    for (const entry of enriched) {
      const profile = entry.profile;
      const isActive = profile.id === state.settings.activeProfileId;

      const card = document.createElement("div");
      card.className = "card";

      const head = document.createElement("div");
      head.className = "list-item-head";

      const info = document.createElement("div");
      const title = document.createElement("strong");
      title.style.fontSize = "1rem";
      title.textContent = isActive ? t("{name} (Active)", { name: profile.name }) : profile.name;
      info.appendChild(title);

      const meta = document.createElement("div");
      meta.className = "muted";
      const metaParts = [formatRelativeAge(profile.birthDate), t("{count} cries logged", { count: entry.sampleCount })];
      if (profile.note) {
        metaParts.push(profile.note);
      }
      meta.textContent = metaParts.join(" • ");
      info.appendChild(meta);

      const btnGroup = document.createElement("div");
      btnGroup.className = "btn-row";
      btnGroup.style.gap = "6px";

      if (!isActive) {
        const useBtn = document.createElement("button");
        useBtn.type = "button";
        useBtn.className = "btn btn-primary btn-sm";
        useBtn.textContent = t("Switch");
        useBtn.addEventListener("click", () => handleSwitchProfile(profile.id));
        btnGroup.appendChild(useBtn);
      }

      const editBtn = document.createElement("button");
      editBtn.type = "button";
      editBtn.className = "btn btn-secondary btn-sm";
      editBtn.textContent = t("Edit");
      editBtn.addEventListener("click", () => openProfileModal(profile));
      btnGroup.appendChild(editBtn);

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "btn btn-danger btn-sm";
      delBtn.textContent = t("Delete");
      delBtn.addEventListener("click", () => handleDeleteProfile(profile));
      btnGroup.appendChild(delBtn);

      head.appendChild(info);
      head.appendChild(btnGroup);
      card.appendChild(head);
      listEl.appendChild(card);
    }
  }

  function renderSettings() {
    const sensPct = Math.round((state.settings.crySensitivity || 0.5) * 100);
    el("setting-sensitivity").value = String(sensPct);
    el("val-sensitivity").textContent = sensPct + "%";

    const minSamples = Number(state.settings.minSamplesPerLabel) || 3;
    el("setting-min-samples").value = String(minSamples);
    el("val-min-samples").textContent = String(minSamples);

    const confPct = Math.round((state.settings.minProbability || 0.75) * 100);
    el("setting-confidence").value = String(confPct);
    el("val-confidence").textContent = confPct + "%";

    el("setting-language").value = state.settings.language;
    el("setting-save-audio").checked = Boolean(state.settings.saveAudioBlobs);
    el("setting-light-theme").checked = state.settings.theme === "light";
  }

  function renderAll() {
    renderProfileSelect();
    renderAnalyzeVisibility();
    renderReadinessCard();
    renderAgeCard();
    renderAnalysisResult();
    renderHistoryFilter();
    renderHistory();
    renderProfiles();
    renderSettings();
    renderStorageStatus();
  }

  function switchTab(tabName) {
    state.activeTab = tabName;
    document.querySelectorAll(".tab-panel").forEach((panel) => {
      panel.classList.toggle("active", panel.id === "tab-" + tabName);
    });
    document.querySelectorAll(".nav-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.getAttribute("data-tab") === tabName);
    });
    if (tabName === "history") {
      renderHistory();
    } else if (tabName === "profiles") {
      renderProfiles();
    }
  }

  // YAMNet knows a baby's cry from beeps, music and voices; the simple pitch gate does not.
  // If it cannot load (first use while offline), the pitch gate's answer stands.
  async function applyNeuralGate(analysis) {
    const wave = analysis.mono16k;
    delete analysis.mono16k;
    if (!hasUsableSound(analysis)) {
      return;
    }
    try {
      el("record-state-text").textContent = t("Checking for a baby's cry (first time takes longer)…");
      const result = await CryDetector.detect(wave, state.settings.crySensitivity);
      analysis.isCryLikely = result.isCry;
      analysis.cryScore = result.score;
      analysis.reason = result.isCry
        ? t("This sounds like a baby crying.")
        : t("This does not sound like a baby crying.");
    } catch (err) {
      console.warn("YAMNet unavailable, using the pitch gate", err);
    }
  }

  // Silent clips produce an all-zero fingerprint; matching or learning from it would be meaningless.
  function hasUsableSound(analysis) {
    return analysis.features.some((v) => v !== 0);
  }

  async function processAudioBlob(blob, source, faceFrames) {
    const active = getActiveProfile();
    if (!active) {
      openProfileModal(null);
      return;
    }

    el("record-state-text").textContent = t("Analyzing audio locally…");
    try {
      const analysis = await AudioEngine.analyzeAudioBlob(blob, state.settings.crySensitivity);
      await applyNeuralGate(analysis);
      const face = faceFrames ? FaceReader.summarize(faceFrames, analysis.envelope) : null;
      state.pendingAudioBlob = blob;
      state.pendingAudioSource = source;
      state.pendingAnalysis = analysis;
      state.pendingFace = face;
      analysis.pattern = analysis.isCryLikely ? Rhythm.measure(analysis.picture, analysis.envelope) : null;
      state.soothe = { tried: [], settledBy: null, clues: [], timerEnd: null };
      updatePrediction();

      setPreviewAudio(blob);
      renderAnalysisResult();
      state.replay.show({
        url: state.previewObjectUrl,
        isVideo: source === "upload" && blob.type.startsWith("video/"),
        frames: faceFrames,
        sound: analysis.picture,
        envelope: analysis.envelope,
        isCry: analysis.isCryLikely
      });
      el("record-state-text").textContent = t("Analysis complete — confirm or label below");
      el("analysis-result-card").scrollIntoView({ behavior: "smooth", block: "start" });
    } catch (err) {
      el("record-state-text").textContent = t("Ready to listen");
      showBanner(
        t("Could not open this clip ({error}). Try WAV, MP3, M4A, or live recording.", {
          error: describeError(err)
        }),
        "danger"
      );
    }
  }

  function setRecordingLock(locked) {
    // Switching baby mid-recording would file this cry under the wrong child.
    el("active-profile-select").disabled = locked || !state.profiles.length;
    el("header-add-baby-btn").disabled = locked;
    el("use-camera").disabled = locked;
    el("camera-facing").disabled = locked;
    el("media-file-input").disabled = locked;
    document.querySelectorAll(".nav-btn").forEach((btn) => {
      btn.disabled = locked;
    });
  }

  function stopCamera() {
    const frames = state.faceSession ? state.faceSession.stop() : null;
    state.faceSession = null;
    el("camera-video").srcObject = null;
    el("camera-stage").hidden = true;
    return frames;
  }

  async function startCamera(stream) {
    const video = el("camera-video");
    const overlay = el("camera-overlay");
    video.srcObject = new MediaStream(stream.getVideoTracks());
    el("camera-stage").hidden = false;
    await video.play();
    overlay.width = video.videoWidth || 640;
    overlay.height = video.videoHeight || 480;
    state.faceSession = await FaceReader.startLive(video, (frame) => {
      Replay.drawFace(overlay, frame);
      el("camera-hint").textContent = frame.shape
        ? t("Face found: reading lips, eyes and brows")
        : t("Looking for the baby's face…");
    });
  }

  async function handleStartRecording() {
    if (state.isStarting) {
      return;
    }
    state.isStarting = true;
    try {
      await startRecording();
    } finally {
      state.isStarting = false;
    }
  }

  async function startRecording() {
    clearBanner();

    if (!getActiveProfile()) {
      openProfileModal(null);
      return;
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      showBanner(
        t("Microphone access requires HTTPS (like GitHub Pages) or localhost. You can also upload an audio file."),
        "danger"
      );
      return;
    }

    try {
      const useCamera = el("use-camera").checked;
      const stream = await navigator.mediaDevices.getUserMedia({
        // Phone-call clean-up is tuned for speech and would reshape or remove parts of the cry.
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
        video: useCamera
          ? { facingMode: { ideal: el("camera-facing").value }, width: { ideal: 640 }, height: { ideal: 480 } }
          : false
      });
      state.mediaStream = stream;
      state.audioChunks = [];
      setRecordingLock(true);

      if (useCamera) {
        el("record-state-text").textContent = t("Loading face reader (first time takes longer)…");
        try {
          await startCamera(stream);
        } catch (err) {
          stopCamera();
          showBanner(t("Face reading could not start, so only sound is being recorded."), "warm");
        }
      }
      // The recorder only ever receives sound: camera frames are measured and dropped, never stored.
      const audioStream = new MediaStream(stream.getAudioTracks());

      const mimeType = getSupportedRecorderMimeType();
      const recorder = mimeType
        ? new MediaRecorder(audioStream, { mimeType })
        : new MediaRecorder(audioStream);

      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          state.audioChunks.push(event.data);
        }
      };

      recorder.onstop = async () => {
        const faceFrames = stopCamera();
        setRecordingLock(false);
        stopVisualizer();
        stopMediaStream();
        if (state.recordTimerId) {
          clearInterval(state.recordTimerId);
          state.recordTimerId = null;
        }
        el("record-btn").hidden = false;
        el("stop-record-btn").hidden = true;
        clearIdleCanvas();

        const blobType = recorder.mimeType || mimeType || "audio/webm";
        const recordedBlob = new Blob(state.audioChunks, { type: blobType });
        state.audioChunks = [];
        if (recordedBlob.size === 0) {
          el("record-state-text").textContent = t("No audio captured");
          return;
        }
        await processAudioBlob(recordedBlob, faceFrames ? "camera" : "mic", faceFrames);
      };

      state.mediaRecorder = recorder;
      state.recordStartMs = Date.now();
      recorder.start();
      if (state.faceSession) {
        state.faceSession.markStart();
      }
      startVisualizer(stream);

      el("record-btn").hidden = true;
      el("stop-record-btn").hidden = false;
      const stateText = el("record-state-text");
      stateText.innerHTML = "";
      const dot = document.createElement("span");
      dot.className = "record-dot";
      stateText.appendChild(dot);
      stateText.appendChild(document.createTextNode(t("Recording baby cry…")));

      state.recordTimerId = setInterval(() => {
        const elapsed = (Date.now() - state.recordStartMs) / 1000;
        el("record-timer").textContent = formatTimer(elapsed);
        if (elapsed >= 25 && state.mediaRecorder && state.mediaRecorder.state === "recording") {
          state.mediaRecorder.stop();
        }
      }, 250);
    } catch (err) {
      stopCamera();
      setRecordingLock(false);
      stopVisualizer();
      stopMediaStream();
      el("record-state-text").textContent = t("Ready to listen");
      showBanner(
        t("Microphone or camera permission was denied or unavailable ({error}).", {
          error: describeError(err)
        }),
        "danger"
      );
    }
  }

  function handleStopRecording() {
    if (state.mediaRecorder && state.mediaRecorder.state === "recording") {
      state.mediaRecorder.stop();
    }
  }

  async function handleFileUpload(event) {
    clearBanner();
    const input = event.target;
    const file = input.files && input.files[0];
    if (!file) {
      return;
    }
    input.value = "";
    el("record-timer").textContent = "FILE";
    let faceFrames = null;
    if (file.type.startsWith("video/")) {
      setRecordingLock(true);
      el("record-btn").disabled = true;
      try {
        el("record-state-text").textContent = t("Loading face reader (first time takes longer)…");
        faceFrames = await FaceReader.readVideoFile(file, (done) => {
          el("record-state-text").textContent = t("Reading face… {pct}%", { pct: Math.round(done * 100) });
        });
      } catch (err) {
        showBanner(t("Could not read the face in this video: {error}", { error: describeError(err) }), "warm");
      } finally {
        setRecordingLock(false);
        el("record-btn").disabled = false;
      }
    }
    await processAudioBlob(file, "upload", faceFrames);

  }

  async function handleSaveLabeledSample(selectedLabel, soothe) {
    const active = getActiveProfile();
    // A quick double tap must not save the same cry twice.
    if (!active || !state.pendingAnalysis || state.isSaving) {
      return;
    }
    state.isSaving = true;

    const prediction = state.pendingPrediction;
    let feedbackOutcome = "labeled_direct";
    if (prediction && prediction.status === "suggested") {
      feedbackOutcome =
        prediction.suggestedLabel === selectedLabel ? "confirmed" : "corrected";
    }

    try {
      await DB.saveSample({
        profileId: active.id,
        source: state.pendingAudioSource,
        label: selectedLabel,
        suggestedLabel: prediction ? prediction.suggestedLabel : null,
        probability: prediction ? prediction.probability : null,
        feedbackOutcome,
        cryScore: state.pendingAnalysis.cryScore,
        durationSeconds: state.pendingAnalysis.durationSeconds,
        voicedSeconds: state.pendingAnalysis.voicedSeconds,
        features: state.pendingAnalysis.features,
        featureVersion: AudioEngine.FEATURE_VERSION,
        face: state.pendingFace && state.pendingFace.ok ? state.pendingFace : null,
        context: collectContextInputs(),
        soothe: soothe || { helped: null, tried: state.soothe.tried },
        clues: state.soothe.clues,
        pattern: state.pendingAnalysis.pattern,
        notes: el("ctx-notes").value,
        audioBlob: state.settings.saveAudioBlobs ? state.pendingAudioBlob : null,
        audioMimeType:
          state.settings.saveAudioBlobs && state.pendingAudioBlob
            ? state.pendingAudioBlob.type
            : null
      });

      state.pendingAnalysis = null;
      state.pendingPrediction = null;
      state.pendingFace = null;
      state.pendingAudioBlob = null;
      clearPreviewAudio();
      clearContextInputs();
      el("record-state-text").textContent = t("Saved locally — ready for next cry");
      el("record-timer").textContent = "00:00";

      await refreshProfileData();
      renderAll();
      showToast(t("Learned as {label} for {name}", {
          label: Classifier.getLabelName(selectedLabel),
          name: active.name
        }));
    } catch (err) {
      showBanner(t("Failed to save cry sample: {error}", { error: describeError(err) }), "danger");
    } finally {
      state.isSaving = false;
    }
  }

  async function handleDeleteSample(sampleId) {
    if (!window.confirm(t("Delete this cry entry and retrain the active baby's model?"))) {
      return;
    }
    await DB.deleteSample(sampleId);
    await refreshProfileData();
    renderAll();
    showToast(t("Sample deleted and model updated"));
  }

  async function handleRelabelSample(sampleId, newLabel) {
    await DB.updateSampleLabel(sampleId, newLabel);
    await refreshProfileData();
    renderAll();
    showToast(t("Updated label to {name}", { name: Classifier.getLabelName(newLabel) }));
  }

  function describeError(err) {
    return t((err && err.message) || "unknown error");
  }

  function openProfileModal(profile) {
    el("profile-modal-title").textContent = profile ? t("Edit Baby Profile") : t("Add Baby Profile");
    el("profile-edit-id").value = profile ? profile.id : "";
    el("profile-name-input").value = profile ? profile.name : "";
    el("profile-birth-input").value = profile ? profile.birthDate || "" : "";
    el("profile-note-input").value = profile ? profile.note || "" : "";
    el("profile-modal").classList.remove("hidden");
    el("profile-name-input").focus();
  }

  function closeProfileModal() {
    el("profile-modal").classList.add("hidden");
  }

  async function handleSaveProfileForm(event) {
    event.preventDefault();
    const editId = el("profile-edit-id").value;
    const existing = state.profiles.find((p) => p.id === editId);

    try {
      const saved = await DB.saveProfile({
        id: editId || undefined,
        name: el("profile-name-input").value,
        birthDate: el("profile-birth-input").value,
        note: el("profile-note-input").value,
        createdAt: existing ? existing.createdAt : undefined
      });
      await DB.saveSetting("activeProfileId", saved.id);
      closeProfileModal();
      await reloadAllState();
      showToast(t("Saved profile: {name}", { name: saved.name }));
      await protectStorage();
    } catch (err) {
      showBanner(err.message || t("Could not save baby profile."), "danger");
    }
  }

  async function handleSwitchProfile(profileId) {
    if (!profileId || profileId === state.settings.activeProfileId) {
      return;
    }
    state.pendingAnalysis = null;
    state.pendingPrediction = null;
    state.pendingFace = null;
    state.pendingAudioBlob = null;
    clearPreviewAudio();
    clearContextInputs();

    await DB.saveSetting("activeProfileId", profileId);
    state.settings.activeProfileId = profileId;
    await refreshProfileData();
    renderAll();
    const active = getActiveProfile();
    if (active) {
      showToast(t("Switched to {name}", { name: active.name }));
    }
  }

  async function handleDeleteProfile(profile) {
    const confirmed = window.confirm(
      t("Delete profile '{name}' and all learned cry samples for this baby? This cannot be undone.", {
        name: profile.name
      })
    );
    if (!confirmed) {
      return;
    }
    await DB.deleteProfile(profile.id);
    await reloadAllState();
    showToast(t("Deleted profile: {name}", { name: profile.name }));
  }

  async function handleExportBackup() {
    try {
      const payload = await DB.exportBackup();
      const jsonText = JSON.stringify(payload, null, 2);
      const blob = new Blob([jsonText], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const dateStamp = new Date().toISOString().slice(0, 10);

      const link = document.createElement("a");
      link.href = url;
      link.download = "crypattern-backup-" + dateStamp + ".json";
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast(t("JSON backup exported (raw audio excluded)"));
    } catch (err) {
      showBanner(t("Export failed: {error}", { error: describeError(err) }), "danger");
    }
  }

  async function handleImportFileSelected(event) {
    const input = event.target;
    const file = input.files && input.files[0];
    if (!file) {
      return;
    }
    input.value = "";

    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (!parsed || parsed.app !== "CryPattern" || !parsed.data || !Array.isArray(parsed.data.profiles) || !Array.isArray(parsed.data.samples)) {
        throw new Error(t("Invalid backup format."));
      }
      state.pendingImportPayload = parsed;
      el("import-summary-text").textContent =
        t(
          "Backup contains {profiles} baby profile(s) and {samples} cry sample(s). Backups hold no sound recordings: \"Replace all\" also deletes recordings of cries that are not in this file.",
          { profiles: parsed.data.profiles.length, samples: parsed.data.samples.length }
        );
      el("import-modal").classList.remove("hidden");
    } catch (err) {
      showBanner(t("Could not read backup file: {error}", { error: describeError(err) }), "danger");
    }
  }

  async function executeImport(mode) {
    if (!state.pendingImportPayload) {
      return;
    }
    try {
      const stats = await DB.importBackup(state.pendingImportPayload, mode);
      state.pendingImportPayload = null;
      el("import-modal").classList.add("hidden");
      await reloadAllState();
      showToast(
        t(
          stats.skippedCount
            ? "Imported {profiles} profile(s) and {samples} cry sample(s). {skipped} damaged entries were skipped."
            : "Imported {profiles} profile(s) and {samples} cry sample(s)",
          { profiles: stats.profileCount, samples: stats.sampleCount, skipped: stats.skippedCount }
        )
      );
    } catch (err) {
      showBanner(t("Import failed: {error}", { error: describeError(err) }), "danger");
    }
  }

  async function handleWipeAll() {
    const first = window.confirm(
      t("Permanently delete ALL baby profiles, cry logs, learned models, and settings from this device?")
    );
    if (!first) {
      return;
    }
    const phrase = window.prompt(t("Type DELETE to confirm wiping all CryPattern data:"));
    if (phrase !== "DELETE") {
      showToast(t("Wipe cancelled"));
      return;
    }
    await DB.wipeAllData();
    state.pendingAnalysis = null;
    state.pendingPrediction = null;
    state.pendingFace = null;
    state.pendingAudioBlob = null;
    clearPreviewAudio();
    await reloadAllState();
    showToast(t("All local CryPattern data wiped"));
  }

  function wireEvents() {
    setInterval(renderSootheTimer, 1000);
    for (const id of ["ctx-feed", "ctx-sleep", "ctx-diaper", "ctx-burp"]) {
      // Not "change": that fires while a button is being pressed, and redrawing then would swallow the tap.
      el(id).addEventListener("input", refreshPrediction);
    }
    el("confirm-cry-btn").addEventListener("click", handleConfirmCry);
    window.addEventListener("online", updateConnectionStatus);
    window.addEventListener("offline", updateConnectionStatus);

    document.querySelectorAll(".nav-btn").forEach((btn) => {
      btn.addEventListener("click", () => switchTab(btn.getAttribute("data-tab")));
    });

    el("active-profile-select").addEventListener("change", (e) => handleSwitchProfile(e.target.value));
    el("header-add-baby-btn").addEventListener("click", () => openProfileModal(null));
    el("onboarding-add-baby-btn").addEventListener("click", () => openProfileModal(null));
    el("profiles-add-btn").addEventListener("click", () => openProfileModal(null));
    el("profile-cancel-btn").addEventListener("click", closeProfileModal);
    el("profile-form").addEventListener("submit", handleSaveProfileForm);

    el("record-btn").addEventListener("click", handleStartRecording);
    el("stop-record-btn").addEventListener("click", handleStopRecording);
    el("media-file-input").addEventListener("change", handleFileUpload);
    el("use-camera").addEventListener("change", (e) => {
      el("camera-facing").hidden = !e.target.checked;
    });
    el("history-filter").addEventListener("change", renderHistory);

    el("setting-sensitivity").addEventListener("input", async (e) => {
      const pct = Number(e.target.value);
      el("val-sensitivity").textContent = pct + "%";
      state.settings.crySensitivity = pct / 100;
      try {
        await DB.saveSetting("crySensitivity", state.settings.crySensitivity);
      } catch (err) {
        showToast(t("Could not save sensitivity setting"));
      }
    });

    el("setting-min-samples").addEventListener("input", async (e) => {
      const count = Number(e.target.value);
      el("val-min-samples").textContent = String(count);
      state.settings.minSamplesPerLabel = count;
      await DB.saveSetting("minSamplesPerLabel", count);
      await refreshProfileData();
      renderReadinessCard();
    });

    el("setting-confidence").addEventListener("input", async (e) => {
      const pct = Number(e.target.value);
      el("val-confidence").textContent = pct + "%";
      state.settings.minProbability = pct / 100;
      await DB.saveSetting("minProbability", state.settings.minProbability);
      refreshPrediction();
    });

    el("setting-language").addEventListener("change", async (e) => {
      state.settings.language = e.target.value;
      await DB.saveSetting("language", state.settings.language);
      setLanguage(state.settings.language);
      updateConnectionStatus();
      renderAll();
      state.replay.refresh();
    });

    el("setting-save-audio").addEventListener("change", async (e) => {
      state.settings.saveAudioBlobs = Boolean(e.target.checked);
      await DB.saveSetting("saveAudioBlobs", state.settings.saveAudioBlobs);
      showToast(state.settings.saveAudioBlobs ? t("Raw audio saving ON") : t("Raw audio saving OFF"));
    });

    el("setting-light-theme").addEventListener("change", async (e) => {
      state.settings.theme = e.target.checked ? "light" : "dark";
      applyTheme(state.settings.theme);
      await DB.saveSetting("theme", state.settings.theme);
    });

    el("export-backup-btn").addEventListener("click", handleExportBackup);
    el("import-backup-input").addEventListener("change", handleImportFileSelected);
    el("import-merge-btn").addEventListener("click", () => executeImport("merge"));
    el("import-replace-btn").addEventListener("click", () => executeImport("replace"));
    el("import-cancel-btn").addEventListener("click", () => {
      state.pendingImportPayload = null;
      el("import-modal").classList.add("hidden");
    });

    el("wipe-data-btn").addEventListener("click", handleWipeAll);
  }

  function registerServiceWorker() {
    if (!("serviceWorker" in navigator)) {
      return;
    }
    const isSecure =
      window.location.protocol === "https:" ||
      window.location.hostname === "localhost" ||
      window.location.hostname === "127.0.0.1";
    if (!isSecure) {
      return;
    }
    navigator.serviceWorker.register("./sw.js").catch(() => {
      // Service worker registration is optional; app still runs online if blocked.
    });
  }

  async function init() {
    collectStaticTexts(document.body);
    state.replay = Replay.createPlayer({
      box: el("replay-box"),
      stage: el("replay-stage"),
      video: el("replay-video"),
      audio: el("replay-audio"),
      overlay: el("replay-overlay"),
      sound: el("replay-sound"),
      caption: el("replay-caption"),
      pitch: el("replay-pitch"),
      list: el("replay-moments")
    });
    updateConnectionStatus();
    clearIdleCanvas();
    wireEvents();
    registerServiceWorker();
    try {
      await DB.openDatabase();
      await reloadAllState();
      await protectStorage();
    } catch (err) {
      showBanner(
        t("Could not open local browser storage (IndexedDB). Please disable strict private browsing or update your browser."),
        "danger"
      );
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
