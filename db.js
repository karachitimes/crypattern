(function (globalScope) {
  "use strict";

  // The test page sets its own name so tests never touch a real baby's data.
  const DB_NAME = globalScope.CRYPATTERN_DB_NAME || "crypattern_db";
  const DB_VERSION = 1;

  const STORES = {
    PROFILES: "profiles",
    SAMPLES: "samples",
    MODELS: "models",
    SETTINGS: "settings"
  };

  const DEFAULT_SETTINGS = {
    activeProfileId: null,
    crySensitivity: 0.5,
    minSamplesPerLabel: 3,
    minProbability: 0.75,
    language: "en",
    saveAudioBlobs: false,
    theme: "dark"
  };

  let dbInstancePromise = null;

  function createId(prefix) {
    if (globalScope.crypto && typeof globalScope.crypto.randomUUID === "function") {
      return prefix + "_" + globalScope.crypto.randomUUID();
    }
    const randomPart = Math.random().toString(36).slice(2, 10);
    return prefix + "_" + Date.now().toString(36) + "_" + randomPart;
  }

  function requestToPromise(request) {
    return new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error("IndexedDB request failed"));
    });
  }

  function transactionToPromise(tx) {
    return new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error("IndexedDB transaction failed"));
      tx.onabort = () => reject(tx.error || new Error("IndexedDB transaction aborted"));
    });
  }

  function openDatabase() {
    if (dbInstancePromise) {
      return dbInstancePromise;
    }

    if (!globalScope.indexedDB) {
      return Promise.reject(new Error("IndexedDB is not supported in this browser."));
    }

    dbInstancePromise = new Promise((resolve, reject) => {
      const openRequest = globalScope.indexedDB.open(DB_NAME, DB_VERSION);

      openRequest.onupgradeneeded = (event) => {
        const db = event.target.result;

        if (!db.objectStoreNames.contains(STORES.PROFILES)) {
          db.createObjectStore(STORES.PROFILES, { keyPath: "id" });
        }

        if (!db.objectStoreNames.contains(STORES.SAMPLES)) {
          const sampleStore = db.createObjectStore(STORES.SAMPLES, { keyPath: "id" });
          sampleStore.createIndex("profileId", "profileId", { unique: false });
          sampleStore.createIndex("createdAt", "createdAt", { unique: false });
          sampleStore.createIndex("label", "label", { unique: false });
        }

        if (!db.objectStoreNames.contains(STORES.MODELS)) {
          db.createObjectStore(STORES.MODELS, { keyPath: "profileId" });
        }

        if (!db.objectStoreNames.contains(STORES.SETTINGS)) {
          db.createObjectStore(STORES.SETTINGS, { keyPath: "key" });
        }
      };

      openRequest.onsuccess = () => {
        const db = openRequest.result;
        db.onversionchange = () => {
          db.close();
          dbInstancePromise = null;
        };
        resolve(db);
      };

      openRequest.onerror = () => {
        dbInstancePromise = null;
        reject(openRequest.error || new Error("Could not open CryPattern local database."));
      };
    });

    return dbInstancePromise;
  }

  async function getSettings() {
    const db = await openDatabase();
    const tx = db.transaction(STORES.SETTINGS, "readonly");
    const records = await requestToPromise(tx.objectStore(STORES.SETTINGS).getAll());
    const merged = Object.assign({}, DEFAULT_SETTINGS);
    for (const record of records) {
      if (record && Object.prototype.hasOwnProperty.call(DEFAULT_SETTINGS, record.key)) {
        merged[record.key] = record.value;
      }
    }
    return merged;
  }

  async function saveSetting(key, value) {
    if (!Object.prototype.hasOwnProperty.call(DEFAULT_SETTINGS, key)) {
      throw new Error("Unknown setting key: " + key);
    }
    const db = await openDatabase();
    const tx = db.transaction(STORES.SETTINGS, "readwrite");
    tx.objectStore(STORES.SETTINGS).put({ key, value });
    await transactionToPromise(tx);
  }

  async function listProfiles() {
    const db = await openDatabase();
    const tx = db.transaction(STORES.PROFILES, "readonly");
    const profiles = await requestToPromise(tx.objectStore(STORES.PROFILES).getAll());
    return profiles.sort((a, b) => (a.createdAt || "").localeCompare(b.createdAt || ""));
  }

  async function saveProfile(profileInput) {
    const trimmedName = typeof profileInput.name === "string" ? profileInput.name.trim() : "";
    if (!trimmedName) {
      throw new Error("Baby name is required.");
    }

    const db = await openDatabase();
    const nowIso = new Date().toISOString();
    const profile = {
      id: profileInput.id || createId("baby"),
      name: trimmedName.slice(0, 60),
      birthDate: profileInput.birthDate || "",
      note: typeof profileInput.note === "string" ? profileInput.note.trim().slice(0, 120) : "",
      createdAt: profileInput.createdAt || nowIso,
      updatedAt: nowIso
    };

    const tx = db.transaction(STORES.PROFILES, "readwrite");
    tx.objectStore(STORES.PROFILES).put(profile);
    await transactionToPromise(tx);
    return profile;
  }

  async function deleteProfile(profileId) {
    if (!profileId) {
      throw new Error("Missing profile ID.");
    }

    const db = await openDatabase();
    const tx = db.transaction([STORES.PROFILES, STORES.SAMPLES, STORES.MODELS], "readwrite");
    tx.objectStore(STORES.PROFILES).delete(profileId);
    tx.objectStore(STORES.MODELS).delete(profileId);

    const sampleStore = tx.objectStore(STORES.SAMPLES);
    const index = sampleStore.index("profileId");
    const sampleKeys = await requestToPromise(index.getAllKeys(profileId));
    for (const sampleKey of sampleKeys) {
      sampleStore.delete(sampleKey);
    }

    await transactionToPromise(tx);
  }

  async function listSamplesByProfile(profileId) {
    if (!profileId) {
      return [];
    }
    const db = await openDatabase();
    const tx = db.transaction(STORES.SAMPLES, "readonly");
    const index = tx.objectStore(STORES.SAMPLES).index("profileId");
    const samples = await requestToPromise(index.getAll(profileId));
    return samples.sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
  }

  async function saveSample(sampleInput) {
    if (!sampleInput || !sampleInput.profileId) {
      throw new Error("Cannot save sample without an active baby profile.");
    }
    if (!Array.isArray(sampleInput.features) || sampleInput.features.length === 0) {
      throw new Error("Acoustic feature vector is missing.");
    }

    const db = await openDatabase();
    const nowIso = new Date().toISOString();
    const sample = {
      id: sampleInput.id || createId("cry"),
      profileId: sampleInput.profileId,
      createdAt: sampleInput.createdAt || nowIso,
      updatedAt: nowIso,
      source: sampleInput.source || "mic",
      label: sampleInput.label || null,
      verified: Boolean(sampleInput.label),
      suggestedLabel: sampleInput.suggestedLabel || null,
      probability: typeof sampleInput.probability === "number" ? sampleInput.probability : null,
      feedbackOutcome: sampleInput.feedbackOutcome || "labeled_direct",
      cryScore: typeof sampleInput.cryScore === "number" ? sampleInput.cryScore : 0,
      durationSeconds: typeof sampleInput.durationSeconds === "number" ? sampleInput.durationSeconds : 0,
      voicedSeconds: typeof sampleInput.voicedSeconds === "number" ? sampleInput.voicedSeconds : 0,
      features: sampleInput.features.map((val) => (Number.isFinite(val) ? val : 0)),
      featureVersion: sampleInput.featureVersion || 1,
      face: sampleInput.face || null,
      context: sampleInput.context || {},
      soothe: globalScope.CryPatternSoothe.cleanRecord(sampleInput.soothe),
      clues: globalScope.CryPatternClues.cleanClues(sampleInput.clues),
      pattern: globalScope.CryPatternRhythm.clean(sampleInput.pattern),
      notes: typeof sampleInput.notes === "string" ? sampleInput.notes.trim().slice(0, 240) : "",
      audioBlob: sampleInput.audioBlob instanceof Blob ? sampleInput.audioBlob : null,
      audioMimeType: sampleInput.audioMimeType || null
    };

    const tx = db.transaction(STORES.SAMPLES, "readwrite");
    tx.objectStore(STORES.SAMPLES).put(sample);
    await transactionToPromise(tx);
    return sample;
  }

  async function updateSampleLabel(sampleId, newLabel) {
    const db = await openDatabase();
    const tx = db.transaction(STORES.SAMPLES, "readwrite");
    const store = tx.objectStore(STORES.SAMPLES);
    const existing = await requestToPromise(store.get(sampleId));
    if (!existing) {
      throw new Error("Sample not found.");
    }

    existing.label = newLabel;
    existing.verified = Boolean(newLabel);
    existing.updatedAt = new Date().toISOString();
    if (existing.suggestedLabel) {
      existing.feedbackOutcome =
        existing.suggestedLabel === newLabel ? "confirmed" : "corrected";
    } else {
      existing.feedbackOutcome = "labeled_direct";
    }

    store.put(existing);
    await transactionToPromise(tx);
    return existing;
  }

  async function updateSampleFeatures(sampleId, features, featureVersion) {
    const db = await openDatabase();
    const tx = db.transaction(STORES.SAMPLES, "readwrite");
    const store = tx.objectStore(STORES.SAMPLES);
    const existing = await requestToPromise(store.get(sampleId));
    if (existing) {
      store.put(Object.assign(existing, { features, featureVersion }));
    }
    await transactionToPromise(tx);
  }

  async function deleteSample(sampleId) {
    const db = await openDatabase();
    const tx = db.transaction(STORES.SAMPLES, "readwrite");
    tx.objectStore(STORES.SAMPLES).delete(sampleId);
    await transactionToPromise(tx);
  }

  async function getModel(profileId) {
    if (!profileId) {
      return null;
    }
    const db = await openDatabase();
    const tx = db.transaction(STORES.MODELS, "readonly");
    const record = await requestToPromise(tx.objectStore(STORES.MODELS).get(profileId));
    return record || null;
  }

  async function saveModel(modelRecord) {
    if (!modelRecord || !modelRecord.profileId) {
      throw new Error("Model record must include profileId.");
    }
    const db = await openDatabase();
    const tx = db.transaction(STORES.MODELS, "readwrite");
    tx.objectStore(STORES.MODELS).put(modelRecord);
    await transactionToPromise(tx);
    return modelRecord;
  }

  // Raw audio blobs are intentionally excluded from JSON exports so backups stay small and portable.
  async function exportBackup() {
    const db = await openDatabase();
    const tx = db.transaction(
      [STORES.PROFILES, STORES.SAMPLES, STORES.MODELS, STORES.SETTINGS],
      "readonly"
    );

    const [profiles, samples, models, settings] = await Promise.all([
      requestToPromise(tx.objectStore(STORES.PROFILES).getAll()),
      requestToPromise(tx.objectStore(STORES.SAMPLES).getAll()),
      requestToPromise(tx.objectStore(STORES.MODELS).getAll()),
      requestToPromise(tx.objectStore(STORES.SETTINGS).getAll())
    ]);

    const portableSamples = samples.map((sample) => {
      const copy = Object.assign({}, sample);
      delete copy.audioBlob;
      copy.audioMimeType = null;
      return copy;
    });

    return {
      app: "CryPattern",
      schemaVersion: DB_VERSION,
      exportedAt: new Date().toISOString(),
      audioBlobsIncluded: false,
      data: {
        profiles,
        samples: portableSamples,
        models,
        settings
      }
    };
  }

  function isValidBackupPayload(payload) {
    if (!payload || typeof payload !== "object") {
      return false;
    }
    if (payload.app !== "CryPattern" || !payload.data || typeof payload.data !== "object") {
      return false;
    }
    const { profiles, samples, models, settings } = payload.data;
    return (
      Array.isArray(profiles) &&
      Array.isArray(samples) &&
      Array.isArray(models) &&
      Array.isArray(settings)
    );
  }

  function textOr(value, fallback) {
    return typeof value === "string" ? value : fallback;
  }

  function numberOr(value, fallback) {
    return typeof value === "number" && Number.isFinite(value) ? value : fallback;
  }

  // Backup files can be damaged or hand-edited; the pages assume these types, so enforce them here.
  function cleanImportedProfile(raw) {
    if (!raw || typeof raw.id !== "string" || typeof raw.name !== "string" || !raw.name.trim()) {
      return null;
    }
    const nowIso = new Date().toISOString();
    return {
      id: raw.id,
      name: raw.name.trim().slice(0, 60),
      birthDate: textOr(raw.birthDate, ""),
      note: textOr(raw.note, "").slice(0, 120),
      createdAt: textOr(raw.createdAt, nowIso),
      updatedAt: textOr(raw.updatedAt, nowIso)
    };
  }

  function cleanImportedFace(raw) {
    const usable =
      raw &&
      typeof raw === "object" &&
      Array.isArray(raw.features) &&
      raw.features.every(Number.isFinite) &&
      Array.isArray(raw.observations);
    return usable
      ? Object.assign({}, raw, {
          observations: raw.observations.filter((o) => o && typeof o.id === "string")
        })
      : null;
  }

  function cleanImportedSample(raw) {
    if (
      !raw ||
      typeof raw.id !== "string" ||
      typeof raw.profileId !== "string" ||
      !Array.isArray(raw.features) ||
      !raw.features.length ||
      !raw.features.every(Number.isFinite)
    ) {
      return null;
    }
    const nowIso = new Date().toISOString();
    const label = textOr(raw.label, null);
    return {
      id: raw.id,
      profileId: raw.profileId,
      createdAt: textOr(raw.createdAt, nowIso),
      updatedAt: textOr(raw.updatedAt, nowIso),
      source: textOr(raw.source, "mic"),
      label,
      verified: Boolean(label),
      suggestedLabel: textOr(raw.suggestedLabel, null),
      clarity: numberOr(raw.clarity, null),
      probability: numberOr(raw.probability, null),
      feedbackOutcome: textOr(raw.feedbackOutcome, "labeled_direct"),
      cryScore: numberOr(raw.cryScore, 0),
      durationSeconds: numberOr(raw.durationSeconds, 0),
      voicedSeconds: numberOr(raw.voicedSeconds, 0),
      features: raw.features,
      featureVersion: numberOr(raw.featureVersion, 1),
      face: cleanImportedFace(raw.face),
      context: raw.context && typeof raw.context === "object" ? raw.context : {},
      soothe: globalScope.CryPatternSoothe.cleanRecord(raw.soothe),
      clues: globalScope.CryPatternClues.cleanClues(raw.clues),
      pattern: globalScope.CryPatternRhythm.clean(raw.pattern),
      notes: textOr(raw.notes, "").slice(0, 240),
      audioBlob: null,
      audioMimeType: null
    };
  }

  async function importBackup(payload, mode) {
    if (!isValidBackupPayload(payload)) {
      throw new Error("This file is not a valid CryPattern JSON backup.");
    }

    const db = await openDatabase();
    const tx = db.transaction(
      [STORES.PROFILES, STORES.SAMPLES, STORES.MODELS, STORES.SETTINGS],
      "readwrite"
    );

    const profileStore = tx.objectStore(STORES.PROFILES);
    const sampleStore = tx.objectStore(STORES.SAMPLES);
    const modelStore = tx.objectStore(STORES.MODELS);
    const settingStore = tx.objectStore(STORES.SETTINGS);

    // Backups never contain recordings, so keep the ones already on this device for the same cries.
    const onDevice = new Map(
      (await requestToPromise(sampleStore.getAll())).map((sample) => [sample.id, sample])
    );

    if (mode === "replace") {
      profileStore.clear();
      sampleStore.clear();
      modelStore.clear();
      settingStore.clear();
    }

    let profileCount = 0;
    for (const raw of payload.data.profiles) {
      const profile = cleanImportedProfile(raw);
      if (profile) {
        profileStore.put(profile);
        profileCount += 1;
      }
    }

    let sampleCount = 0;
    let skippedCount = 0;
    for (const raw of payload.data.samples) {
      const sample = cleanImportedSample(raw);
      if (!sample) {
        skippedCount += 1;
        continue;
      }
      const existing = onDevice.get(sample.id);
      if (mode !== "replace" && existing && (existing.updatedAt || "") > sample.updatedAt) {
        // This device holds a later correction of the same cry.
        sampleCount += 1;
        continue;
      }
      if (existing && existing.audioBlob) {
        sample.audioBlob = existing.audioBlob;
        sample.audioMimeType = existing.audioMimeType;
      }
      sampleStore.put(sample);
      sampleCount += 1;
    }

    for (const model of payload.data.models) {
      if (model && typeof model.profileId === "string") {
        modelStore.put(model);
      }
    }

    for (const setting of payload.data.settings) {
      if (
        setting &&
        Object.prototype.hasOwnProperty.call(DEFAULT_SETTINGS, setting.key) &&
        (setting.key === "activeProfileId" || typeof setting.value === typeof DEFAULT_SETTINGS[setting.key])
      ) {
        settingStore.put({ key: setting.key, value: setting.value });
      }
    }

    await transactionToPromise(tx);
    return { profileCount, sampleCount, skippedCount };
  }

  async function wipeAllData() {
    const db = await openDatabase();
    const tx = db.transaction(
      [STORES.PROFILES, STORES.SAMPLES, STORES.MODELS, STORES.SETTINGS],
      "readwrite"
    );
    tx.objectStore(STORES.PROFILES).clear();
    tx.objectStore(STORES.SAMPLES).clear();
    tx.objectStore(STORES.MODELS).clear();
    tx.objectStore(STORES.SETTINGS).clear();
    await transactionToPromise(tx);
  }

  globalScope.CryPatternDB = {
    DB_NAME,
    DB_VERSION,
    STORES,
    DEFAULT_SETTINGS,
    openDatabase,
    getSettings,
    saveSetting,
    listProfiles,
    saveProfile,
    deleteProfile,
    listSamplesByProfile,
    saveSample,
    updateSampleLabel,
    updateSampleFeatures,
    deleteSample,
    getModel,
    saveModel,
    exportBackup,
    importBackup,
    wipeAllData
  };
})(typeof window !== "undefined" ? window : globalThis);
