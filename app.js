(function () {
  "use strict";

  const DB = window.CryPatternDB;
  const AudioEngine = window.CryPatternAudio;
  const Classifier = window.CryPatternClassifier;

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
      pill.textContent = "Ready • Local Only";
      pill.classList.remove("offline");
    } else {
      pill.textContent = "Offline Mode Active";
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
    if (!birthDateStr) {
      return "Age not set";
    }
    const birth = new Date(birthDateStr + "T00:00:00");
    if (Number.isNaN(birth.getTime())) {
      return "Age not set";
    }
    const diffDays = Math.floor((Date.now() - birth.getTime()) / (1000 * 60 * 60 * 24));
    if (diffDays < 0) {
      return "Expected soon";
    }
    if (diffDays < 14) {
      return diffDays + (diffDays === 1 ? " day old" : " days old");
    }
    const weeks = Math.floor(diffDays / 7);
    if (weeks < 12) {
      return weeks + " weeks old";
    }
    const months = Math.floor(diffDays / 30.4);
    return months + (months === 1 ? " month old" : " months old");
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
    const existingModel = await DB.getModel(active.id);
    const rebuilt = Classifier.buildProfileModel(
      active.id,
      state.samples,
      state.settings.minSamplesPerLabel,
      existingModel
    );
    state.model = await DB.saveModel(rebuilt);
  }

  async function reloadAllState() {
    state.settings = await DB.getSettings();
    applyTheme(state.settings.theme);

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
      opt.textContent = "No baby yet";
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
      textEl.textContent =
        active.name +
        " is ready for suggestions across " +
        readyCount +
        " learned categories (" +
        state.model.totalVerified +
        " verified cries saved).";
    } else {
      textEl.textContent =
        "Cold-start learning mode for " +
        active.name +
        ": confirm at least " +
        minPerLabel +
        " cries in at least " +
        Classifier.MIN_REQUIRED_LABELS +
        " categories to unlock suggestions.";
    }

    for (const cat of Classifier.CRY_LABELS) {
      const count = counts[cat.id] || 0;
      const pct = Math.min(100, Math.round((count / minPerLabel) * 100));

      const row = document.createElement("div");
      row.className = "progress-row";

      const head = document.createElement("div");
      head.className = "score-bar-head";
      const nameSpan = document.createElement("span");
      nameSpan.textContent = cat.name;
      const valSpan = document.createElement("span");
      valSpan.textContent = count + " / " + minPerLabel + (count >= minPerLabel ? " ready" : "");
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

  function renderAnalysisResult() {
    const card = el("analysis-result-card");
    if (!state.pendingAnalysis) {
      card.hidden = true;
      return;
    }

    card.hidden = false;
    const analysis = state.pendingAnalysis;
    const prediction = state.pendingPrediction;

    el("metric-cry-score").textContent = Math.round(analysis.cryScore * 100) + "%";
    el("metric-voiced").textContent = analysis.voicedSeconds.toFixed(2) + "s";
    el("metric-pitch").textContent =
      analysis.diagnostics.f0MedianHz > 0 ? Math.round(analysis.diagnostics.f0MedianHz) + " Hz" : "—";

    const statusBanner = el("analysis-status-banner");
    if (analysis.isCryLikely) {
      statusBanner.className = "banner success";
      statusBanner.textContent =
        "Stage 1 Gate passed (" + analysis.detectorMode + "): " + analysis.reason;
    } else {
      statusBanner.className = "banner warm";
      statusBanner.textContent =
        "Stage 1 Gate flagged (" +
        analysis.detectorMode +
        "): " +
        analysis.reason +
        " You can still label it manually below if it really was your baby crying.";
    }

    const predBox = el("prediction-box");
    const suggestEl = el("suggestion-highlight");
    const breakdownEl = el("score-breakdown");
    const ctxNotesEl = el("context-notes-list");
    breakdownEl.innerHTML = "";
    ctxNotesEl.textContent = "";

    if (prediction) {
      predBox.hidden = false;
      if (prediction.status === "suggested") {
        suggestEl.hidden = false;
        suggestEl.className = "banner success";
        suggestEl.textContent =
          "Suggested match: " +
          prediction.suggestedName +
          " (" +
          Math.round(prediction.confidence * 100) +
          "% confidence). Tap to confirm or pick the true reason.";
      } else {
        suggestEl.hidden = false;
        suggestEl.className = "banner warm";
        suggestEl.textContent = prediction.reason;
      }

      if (Array.isArray(prediction.ranked) && prediction.ranked.length > 0) {
        for (const item of prediction.ranked) {
          const row = document.createElement("div");
          row.className = "score-bar-row";

          const head = document.createElement("div");
          head.className = "score-bar-head";
          const lbl = document.createElement("span");
          lbl.textContent = item.name;
          const pct = document.createElement("span");
          pct.textContent =
            Math.round(item.finalScore * 100) +
            "% (sound " +
            Math.round(item.acousticScore * 100) +
            "%)";
          head.appendChild(lbl);
          head.appendChild(pct);

          const track = document.createElement("div");
          track.className = "score-track";
          const fill = document.createElement("div");
          fill.className =
            prediction.suggestedLabel === item.label ? "score-fill" : "score-fill warm";
          fill.style.width = Math.round(item.finalScore * 100) + "%";
          track.appendChild(fill);

          row.appendChild(head);
          row.appendChild(track);
          breakdownEl.appendChild(row);
        }
      }

      if (Array.isArray(prediction.contextNotes) && prediction.contextNotes.length > 0) {
        ctxNotesEl.textContent = "Context used: " + prediction.contextNotes.join(" • ");
      }
    } else {
      predBox.hidden = true;
    }

    const labelGrid = el("label-buttons-grid");
    labelGrid.innerHTML = "";
    for (const cat of Classifier.CRY_LABELS) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className =
        prediction && prediction.suggestedLabel === cat.id ? "label-btn suggested" : "label-btn";

      const title = document.createElement("span");
      title.className = "label-btn-title";
      title.textContent =
        prediction && prediction.suggestedLabel === cat.id
          ? "Confirm: " + cat.name
          : cat.name;

      const hint = document.createElement("span");
      hint.className = "label-btn-hint";
      hint.textContent = cat.hint;

      btn.appendChild(title);
      btn.appendChild(hint);
      btn.addEventListener("click", () => handleSaveLabeledSample(cat.id));
      labelGrid.appendChild(btn);
    }
  }

  function renderHistoryFilter() {
    const filterEl = el("history-filter");
    const current = filterEl.value || "all";
    filterEl.innerHTML = "";

    const allOpt = document.createElement("option");
    allOpt.value = "all";
    allOpt.textContent = "All categories";
    filterEl.appendChild(allOpt);

    for (const cat of Classifier.CRY_LABELS) {
      const opt = document.createElement("option");
      opt.value = cat.id;
      opt.textContent = cat.name;
      if (cat.id === current) {
        opt.selected = true;
      }
      filterEl.appendChild(opt);
    }
  }

  function renderHistory() {
    clearHistoryObjectUrls();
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
      empty.textContent = "Add a baby profile first to record cry logs.";
      listEl.appendChild(empty);
      return;
    }

    if (!rows.length) {
      const empty = document.createElement("div");
      empty.className = "card empty-state";
      empty.textContent = "No cry logs recorded yet for this baby.";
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
        sample.source === "upload" ? "Uploaded" : "Live mic",
        sample.durationSeconds.toFixed(1) + "s"
      ];
      if (sample.feedbackOutcome === "confirmed") {
        parts.push("Confirmed suggestion");
      } else if (sample.feedbackOutcome === "corrected" && sample.suggestedLabel) {
        parts.push("Corrected from " + Classifier.getLabelName(sample.suggestedLabel));
      }
      meta.textContent = parts.join(" • ");
      left.appendChild(meta);

      const deleteBtn = document.createElement("button");
      deleteBtn.type = "button";
      deleteBtn.className = "btn btn-danger btn-sm";
      deleteBtn.textContent = "Delete";
      deleteBtn.addEventListener("click", () => handleDeleteSample(sample.id));

      head.appendChild(left);
      head.appendChild(deleteBtn);
      card.appendChild(head);

      const ctxParts = [];
      if (sample.context && sample.context.hoursSinceFeed !== "" && sample.context.hoursSinceFeed != null) {
        ctxParts.push("Feed: " + sample.context.hoursSinceFeed + "h ago");
      }
      if (sample.context && sample.context.hoursSinceSleep !== "" && sample.context.hoursSinceSleep != null) {
        ctxParts.push("Awake: " + sample.context.hoursSinceSleep + "h");
      }
      if (sample.context && sample.context.diaperWet === "yes") {
        ctxParts.push("Diaper wet");
      }
      if (ctxParts.length > 0) {
        const ctxEl = document.createElement("div");
        ctxEl.className = "muted";
        ctxEl.style.marginTop = "5px";
        ctxEl.textContent = ctxParts.join(" • ");
        card.appendChild(ctxEl);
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
        opt.textContent = "Change to: " + cat.name;
        if (cat.id === sample.label) {
          opt.selected = true;
        }
        relabelSelect.appendChild(opt);
      }

      const relabelBtn = document.createElement("button");
      relabelBtn.type = "button";
      relabelBtn.className = "btn btn-secondary btn-sm";
      relabelBtn.textContent = "Update";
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
      empty.textContent = "No baby profiles yet. Tap '+ Add Baby' to create one.";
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
      title.textContent = profile.name + (isActive ? " (Active)" : "");
      info.appendChild(title);

      const meta = document.createElement("div");
      meta.className = "muted";
      const metaParts = [formatRelativeAge(profile.birthDate), entry.sampleCount + " cries logged"];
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
        useBtn.textContent = "Switch";
        useBtn.addEventListener("click", () => handleSwitchProfile(profile.id));
        btnGroup.appendChild(useBtn);
      }

      const editBtn = document.createElement("button");
      editBtn.type = "button";
      editBtn.className = "btn btn-secondary btn-sm";
      editBtn.textContent = "Edit";
      editBtn.addEventListener("click", () => openProfileModal(profile));
      btnGroup.appendChild(editBtn);

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "btn btn-danger btn-sm";
      delBtn.textContent = "Delete";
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

    const confPct = Math.round((state.settings.confidenceThreshold || 0.5) * 100);
    el("setting-confidence").value = String(confPct);
    el("val-confidence").textContent = confPct + "%";

    el("setting-save-audio").checked = Boolean(state.settings.saveAudioBlobs);
    el("setting-light-theme").checked = state.settings.theme === "light";
  }

  function renderAll() {
    renderProfileSelect();
    renderAnalyzeVisibility();
    renderReadinessCard();
    renderAnalysisResult();
    renderHistoryFilter();
    renderHistory();
    renderProfiles();
    renderSettings();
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

  async function processAudioBlob(blob, source) {
    const active = getActiveProfile();
    if (!active) {
      openProfileModal(null);
      return;
    }

    el("record-state-text").textContent = "Analyzing audio locally…";
    try {
      const analysis = await AudioEngine.analyzeAudioBlob(blob, state.settings.crySensitivity);
      const context = collectContextInputs();
      const verified = state.samples.filter((s) => s.verified && s.label);
      const prediction = Classifier.predictCry(
        analysis.features,
        verified,
        state.model,
        context,
        {
          minSamplesPerLabel: state.settings.minSamplesPerLabel,
          confidenceThreshold: state.settings.confidenceThreshold
        }
      );

      state.pendingAudioBlob = blob;
      state.pendingAudioSource = source;
      state.pendingAnalysis = analysis;
      state.pendingPrediction = prediction;

      setPreviewAudio(blob);
      renderAnalysisResult();
      el("record-state-text").textContent = "Analysis complete — confirm or label below";
      el("analysis-result-card").scrollIntoView({ behavior: "smooth", block: "start" });
    } catch (err) {
      el("record-state-text").textContent = "Ready to listen";
      showBanner(
        "Could not decode this audio clip (" +
          (err && err.message ? err.message : "unsupported format") +
          "). Try WAV, MP3, M4A, or live recording.",
        "danger"
      );
    }
  }

  async function handleStartRecording() {
    clearBanner();
    if (!getActiveProfile()) {
      openProfileModal(null);
      return;
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      showBanner(
        "Microphone access requires HTTPS (like GitHub Pages) or localhost. You can also upload an audio file.",
        "danger"
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      state.mediaStream = stream;
      state.audioChunks = [];

      const mimeType = getSupportedRecorderMimeType();
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);

      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          state.audioChunks.push(event.data);
        }
      };

      recorder.onstop = async () => {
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
          el("record-state-text").textContent = "No audio captured";
          return;
        }
        await processAudioBlob(recordedBlob, "mic");
      };

      state.mediaRecorder = recorder;
      state.recordStartMs = Date.now();
      recorder.start();
      startVisualizer(stream);

      el("record-btn").hidden = true;
      el("stop-record-btn").hidden = false;
      const stateText = el("record-state-text");
      stateText.innerHTML = "";
      const dot = document.createElement("span");
      dot.className = "record-dot";
      stateText.appendChild(dot);
      stateText.appendChild(document.createTextNode("Recording baby cry…"));

      state.recordTimerId = setInterval(() => {
        const elapsed = (Date.now() - state.recordStartMs) / 1000;
        el("record-timer").textContent = formatTimer(elapsed);
        if (elapsed >= 25 && state.mediaRecorder && state.mediaRecorder.state === "recording") {
          state.mediaRecorder.stop();
        }
      }, 250);
    } catch (err) {
      stopVisualizer();
      stopMediaStream();
      showBanner(
        "Microphone permission was denied or unavailable (" +
          (err && err.message ? err.message : "check browser permissions") +
          ").",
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
    await processAudioBlob(file, "upload");
  }

  async function handleSaveLabeledSample(selectedLabel) {
    const active = getActiveProfile();
    if (!active || !state.pendingAnalysis) {
      return;
    }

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
        confidence: prediction ? prediction.confidence : null,
        feedbackOutcome,
        cryScore: state.pendingAnalysis.cryScore,
        durationSeconds: state.pendingAnalysis.durationSeconds,
        voicedSeconds: state.pendingAnalysis.voicedSeconds,
        features: state.pendingAnalysis.features,
        context: collectContextInputs(),
        notes: el("ctx-notes").value,
        audioBlob: state.settings.saveAudioBlobs ? state.pendingAudioBlob : null,
        audioMimeType:
          state.settings.saveAudioBlobs && state.pendingAudioBlob
            ? state.pendingAudioBlob.type
            : null
      });

      state.pendingAnalysis = null;
      state.pendingPrediction = null;
      state.pendingAudioBlob = null;
      clearPreviewAudio();
      el("ctx-notes").value = "";
      el("record-state-text").textContent = "Saved locally — ready for next cry";
      el("record-timer").textContent = "00:00";

      await refreshProfileData();
      renderAll();
      showToast("Learned as " + Classifier.getLabelName(selectedLabel) + " for " + active.name);
    } catch (err) {
      showBanner("Failed to save cry sample: " + (err.message || "unknown error"), "danger");
    }
  }

  async function handleDeleteSample(sampleId) {
    if (!window.confirm("Delete this cry entry and retrain the active baby's model?")) {
      return;
    }
    await DB.deleteSample(sampleId);
    await refreshProfileData();
    renderAll();
    showToast("Sample deleted and model updated");
  }

  async function handleRelabelSample(sampleId, newLabel) {
    await DB.updateSampleLabel(sampleId, newLabel);
    await refreshProfileData();
    renderAll();
    showToast("Updated label to " + Classifier.getLabelName(newLabel));
  }

  function openProfileModal(profile) {
    el("profile-modal-title").textContent = profile ? "Edit Baby Profile" : "Add Baby Profile";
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
      showToast("Saved profile: " + saved.name);
    } catch (err) {
      showBanner(err.message || "Could not save baby profile.", "danger");
    }
  }

  async function handleSwitchProfile(profileId) {
    if (!profileId || profileId === state.settings.activeProfileId) {
      return;
    }
    state.pendingAnalysis = null;
    state.pendingPrediction = null;
    state.pendingAudioBlob = null;
    clearPreviewAudio();

    await DB.saveSetting("activeProfileId", profileId);
    state.settings.activeProfileId = profileId;
    await refreshProfileData();
    renderAll();
    const active = getActiveProfile();
    if (active) {
      showToast("Switched to " + active.name);
    }
  }

  async function handleDeleteProfile(profile) {
    const confirmed = window.confirm(
      "Delete profile '" +
        profile.name +
        "' and all learned cry samples for this baby? This cannot be undone."
    );
    if (!confirmed) {
      return;
    }
    await DB.deleteProfile(profile.id);
    await reloadAllState();
    showToast("Deleted profile: " + profile.name);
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
      showToast("JSON backup exported (raw audio excluded)");
    } catch (err) {
      showBanner("Export failed: " + (err.message || "unknown error"), "danger");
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
        throw new Error("Invalid backup format.");
      }
      state.pendingImportPayload = parsed;
      el("import-summary-text").textContent =
        "Backup contains " +
        parsed.data.profiles.length +
        " baby profile(s) and " +
        parsed.data.samples.length +
        " cry sample(s). Choose whether to merge or replace current device data.";
      el("import-modal").classList.remove("hidden");
    } catch (err) {
      showBanner("Could not read backup file: " + (err.message || "invalid JSON"), "danger");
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
        "Imported " + stats.profileCount + " profile(s) and " + stats.sampleCount + " sample(s)"
      );
    } catch (err) {
      showBanner("Import failed: " + (err.message || "unknown error"), "danger");
    }
  }

  async function handleWipeAll() {
    const first = window.confirm(
      "Permanently delete ALL baby profiles, cry logs, learned models, and settings from this device?"
    );
    if (!first) {
      return;
    }
    const phrase = window.prompt("Type DELETE to confirm wiping all CryPattern data:");
    if (phrase !== "DELETE") {
      showToast("Wipe cancelled");
      return;
    }
    await DB.wipeAllData();
    state.pendingAnalysis = null;
    state.pendingPrediction = null;
    state.pendingAudioBlob = null;
    clearPreviewAudio();
    await reloadAllState();
    showToast("All local CryPattern data wiped");
  }

  function wireEvents() {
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
    el("audio-file-input").addEventListener("change", handleFileUpload);
    el("history-filter").addEventListener("change", renderHistory);

    el("setting-sensitivity").addEventListener("input", async (e) => {
      const pct = Number(e.target.value);
      el("val-sensitivity").textContent = pct + "%";
      state.settings.crySensitivity = pct / 100;
      try {
        await DB.saveSetting("crySensitivity", state.settings.crySensitivity);
      } catch (err) {
        showToast("Could not save sensitivity setting");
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
      state.settings.confidenceThreshold = pct / 100;
      await DB.saveSetting("confidenceThreshold", state.settings.confidenceThreshold);
    });

    el("setting-save-audio").addEventListener("change", async (e) => {
      state.settings.saveAudioBlobs = Boolean(e.target.checked);
      await DB.saveSetting("saveAudioBlobs", state.settings.saveAudioBlobs);
      showToast(state.settings.saveAudioBlobs ? "Raw audio saving ON" : "Raw audio saving OFF");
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
    updateConnectionStatus();
    clearIdleCanvas();
    wireEvents();
    registerServiceWorker();
    try {
      await DB.openDatabase();
      await reloadAllState();
    } catch (err) {
      showBanner(
        "Could not open local browser storage (IndexedDB). Please disable strict private browsing or update your browser.",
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
