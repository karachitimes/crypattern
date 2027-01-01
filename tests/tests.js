(async function () {
  "use strict";

  const DB = window.CryPatternDB;
  const Audio = window.CryPatternAudio;
  const Classifier = window.CryPatternClassifier;
  const Face = window.CryPatternFace;
  const I18n = window.CryPatternI18n;
  const RATE = 16000;
  const tests = [];
  const test = (name, run) => tests.push({ name, run });

  function check(condition, detail) {
    if (!condition) {
      throw new Error(detail);
    }
  }

  function tone(hz, options) {
    const { rate = RATE, seconds = 1.5, harmonics = 4 } = options || {};
    return Float32Array.from({ length: Math.round(rate * seconds) }, (_, i) => {
      let value = 0;
      for (let h = 1; h <= harmonics && h * hz < rate / 2; h += 1) {
        value += Math.sin((2 * Math.PI * hz * h * i) / rate) / h;
      }
      return value * 0.25;
    });
  }

  function vector(size, base, seed) {
    return Array.from({ length: size }, (_, i) => base + Math.sin(i * 7 + seed) * 0.05);
  }

  function cry(id, label, base, extra) {
    return Object.assign({ id, label, verified: true, features: vector(35, base, id.length + base) }, extra);
  }

  function backup(profiles, samples, settings) {
    return { app: "CryPattern", data: { profiles, samples, models: [], settings: settings || [] } };
  }

  // Sound
  for (const hz of [250, 330, 450, 600, 900, 1200, 1700]) {
    test("pitch of a " + hz + " Hz cry-like tone is within 3%", () => {
      const got = Audio.analyzePcmSignal(tone(hz), RATE, 0.5).diagnostics.f0MedianHz;
      check(Math.abs(got - hz) / hz < 0.03, "got " + got);
    });
  }

  for (const rate of [44100, 48000]) {
    test("resampling from " + rate + " Hz keeps 1 kHz and removes 11 kHz", () => {
      const level = (x) => Math.sqrt(x.slice(2000, -2000).reduce((s, v) => s + v * v, 0) / (x.length - 4000));
      const keep = level(Audio.resampleMono(tone(1000, { rate, harmonics: 1 }), rate, RATE));
      const fold = level(Audio.resampleMono(tone(11000, { rate, harmonics: 1 }), rate, RATE));
      const expected = 0.25 / Math.SQRT2;
      check(Math.abs(keep - expected) < 0.005, "1 kHz level " + keep);
      check(fold < expected / 100, "11 kHz leaked at " + fold);
    });
  }

  test("a silent clip has no usable features", () => {
    const result = Audio.analyzePcmSignal(new Float32Array(RATE * 2), RATE, 0.5);
    check(!result.isCryLikely && result.features.every((v) => v === 0), "silence was measured as sound");
  });

  // Is it a cry?
  test("the cry limit follows real recordings: 10% by default, stricter or looser by setting", () => {
    const limit = window.CryPatternDetector.getThreshold;
    check(Math.abs(limit(0.5) - 0.1) < 1e-9, "default " + limit(0.5));
    check(limit(0.05) > 0.4 && limit(0.95) < 0.03, limit(0.05) + " " + limit(0.95));
  });

  test("a quiet cry gets a second, louder look, and a clear one does not", () => {
    const { findCry } = window.CryPatternDetector;
    const seen = [];
    const loudOnly = (wave) => {
      const peak = wave.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
      seen.push(peak);
      return peak > 0.5 ? 0.6 : 0.02;
    };
    const quiet = tone(450).map((v) => v * 0.01);
    check(findCry(loudOnly, quiet, 0.5).isCry && seen.length === 2, "quiet cry missed " + seen);
    seen.length = 0;
    check(findCry(loudOnly, tone(450).map((v) => v * 2), 0.5).isCry && seen.length === 1, "looked twice " + seen);
    check(!findCry(() => 0.02, quiet, 0.5).isCry, "noise accepted");
  });

  // Reason
  const config = { minSamplesPerLabel: 3, minProbability: 0.75 };
  const separated = [0, 1, 2].flatMap((i) => [cry("h" + i, "hungry", 1 + i / 50), cry("s" + i, "sleepy", 2 + i / 50)]);
  const hungrySigns = Object.assign({ clues: ["hands_mouth"] }, config);
  const overdue = { hoursSinceFeed: "3", diaperWet: "dry", burpedAfterFeed: "yes" };
  const share = (result, label) => result.ranked.find((r) => r.label === label).probability;

  test("every reason gets a percentage from the first cry, and they add up to 100%", () => {
    const result = Classifier.predictCry(vector(35, 1, 3), [], {}, config);
    const total = result.ranked.reduce((sum, r) => sum + r.probability, 0);
    check(result.ranked.length === 6 && Math.abs(total - 1) < 1e-9, JSON.stringify(result));
    check(result.status === "low_confidence" && result.suggestedLabel === null, "claimed to know with no facts");
  });

  test("three saved cries, an overdue feed and hands at the mouth pass 75% for hungry", () => {
    const saved = [0, 1, 2].map((i) => cry("h" + i, "hungry", 1 + i / 50, { context: { hoursSinceFeed: "3" }, clues: [] }));
    const result = Classifier.predictCry(vector(35, 1, 3), saved, overdue, hungrySigns);
    check(result.suggestedLabel === "hungry" && result.probability >= 0.75, JSON.stringify(result));
  });

  test("the chosen limit decides when a suggestion is made", () => {
    const ask = (minProbability) =>
      Classifier.predictCry(vector(35, 1, 3), [], overdue, Object.assign({}, hungrySigns, { minProbability }));
    const { probability } = ask(0.5);
    check(ask(probability - 0.01).status === "suggested" && ask(probability + 0.01).status === "low_confidence", String(probability));
  });

  test("proven sound moves the percentage, unproven sound does not", () => {
    const proven = Classifier.predictCry(vector(35, 1.01, 3), separated, {}, config);
    check(share(proven, "hungry") > share(proven, "sleepy") * 2, JSON.stringify(proven));
    const mixed = [1, 2, 3].flatMap((base) => [cry("h" + base, "hungry", base), cry("s" + base, "sleepy", base)]);
    const unproven = Classifier.predictCry(vector(35, 1.01, 3), mixed, {}, config);
    check(Math.abs(share(unproven, "hungry") - share(unproven, "sleepy")) < 1e-9, JSON.stringify(unproven));
  });

  test("a cry halfway between two reasons gets no push from sound", () => {
    const result = Classifier.predictCry(vector(35, 1.52, 3), separated, {}, config);
    check(Math.abs(share(result, "hungry") - share(result, "sleepy")) < 1e-9, JSON.stringify(result));
  });

  test("this baby's own record outweighs the general rule", () => {
    // This baby puts its hands to its mouth when tired, not when hungry.
    const record = Array.from({ length: 24 }, (_, i) =>
      cry("r" + i, i % 2 ? "sleepy" : "hungry", 1, { clues: i % 2 ? ["hands_mouth"] : [], context: {} })
    );
    const result = Classifier.predictCry(vector(35, 1, 3), record, {}, hungrySigns);
    check(share(result, "sleepy") > share(result, "hungry"), JSON.stringify(result));
  });

  test("popular sound tips do not change the percentages", () => {
    const ask = (clues) => share(Classifier.predictCry(vector(35, 1, 3), [], {}, Object.assign({}, config, { clues })), "hungry");
    check(ask(["neh"]) === ask([]), "a tip counted as proof");
  });

  test("self-check is perfect for well separated cries", () => {
    const { selfCheck } = Classifier.buildProfileModel("b", separated, 3, null);
    check(selfCheck.right === 6 && selfCheck.total === 6 && selfCheck.guess === 3 && selfCheck.proven, JSON.stringify(selfCheck));
  });

  test("self-check does not beat guessing when labels are unrelated to sound", () => {
    // Every sound occurs once under each label, so sound carries no information.
    const mixed = [1, 2, 3].flatMap((base) => [cry("h" + base, "hungry", base), cry("s" + base, "sleepy", base)]);
    const { selfCheck } = Classifier.buildProfileModel("b", mixed, 3, null);
    check(selfCheck.right <= selfCheck.guess && !selfCheck.proven, JSON.stringify(selfCheck));
  });

  // Face
  const face = (mouthOpen, eyeOpen, browDown) => ({ mouthOpen, mouthWidth: 0.55, eyeOpen, browDown });
  const film = (seconds, at) =>
    Array.from({ length: Math.round(seconds / 0.08) }, (_, i) => ({ t: i * 0.08, m: at(i * 0.08) }));
  const sound = (seconds, isLoud) => ({
    stepSeconds: 0.05,
    values: Array.from({ length: seconds * 20 }, (_, i) => (isLoud(i / 20) ? 0.3 : 0.002))
  });

  test("quiet lip movements before crying are counted", () => {
    const frames = film(8, (t) => (t < 4 ? face(t % 1 > 0.3 && t % 1 < 0.7 ? 0.16 : 0.03, 0.5, 0) : face(0.22, 0.1, 0.5)));
    const result = Face.summarize(frames, sound(8, (t) => t > 4.2));
    check(result.lipMovesBeforeCry === 4, "counted " + result.lipMovesBeforeCry);
    check(result.observations.some((o) => o.id === "strong_distress"), "distress face missed");
  });

  test("a pause for breath in hard crying is not called sleepy, yawning or hungry", () => {
    const frames = film(8, (t) => face(t > 3 && t < 5.5 ? 0.4 : t % 1 < 0.5 ? 0.22 : 0.05, 0.07, 0.5));
    const ids = Face.summarize(frames, sound(8, (t) => t < 3 || t > 5.5)).observations.map((o) => o.id);
    check(ids.join() === "strong_distress", "said " + ids.join());
  });

  test("eyes closed in a quiet clip is reported as possible drowsiness", () => {
    const ids = Face.summarize(film(4, () => face(0.03, 0.05, 0)), sound(4, () => false)).observations.map((o) => o.id);
    check(ids.join() === "eyes_closing", "said " + ids.join());
  });

  test("a hidden face gives no reading", () => {
    check(!Face.summarize(film(5, () => null), sound(5, () => true)).ok, "claimed to read a missing face");
  });

  // What calmed the baby
  const Soothe = window.CryPatternSoothe;
  const calmed = (day, helped, tried) => ({
    createdAt: "2026-01-" + String(day).padStart(2, "0"),
    soothe: { helped, tried: tried || [], speed: null }
  });

  test("calming counts use the last 10 cries and include failed tries", () => {
    const records = Array.from({ length: 12 }, (_, i) =>
      i < 2 ? calmed(i + 1, "burp") : i < 8 ? calmed(i + 1, "hold", ["feed"]) : calmed(i + 1, "feed")
    );
    const { total, steps } = Soothe.summarize(records.concat({ createdAt: "2026-02-01", soothe: null }));
    const of = (id) => steps.find((s) => s.step.id === id);
    check(total === 10 && of("hold").worked === 6 && of("burp").tried === 0, JSON.stringify(steps));
    check(of("feed").worked === 4 && of("feed").tried === 10, JSON.stringify(steps));
  });

  test("care times and past success decide what to try first", () => {
    const first = (records, context) => Soothe.orderSteps(records, context)[0].step.id;
    const held = [1, 2, 3].map((day) => calmed(day, "hold"));
    check(first([], {}) === "feed", "default order");
    check(first(held, { hoursSinceFeed: "" }) === "hold", "past success ignored");
    check(first(held, { hoursSinceFeed: "3" }) === "feed", "overdue feed ignored");
    check(first(held, { diaperWet: "yes" }) === "diaper", "wet diaper ignored");
    check(first([], { hoursSinceFeed: "0.5", burpedAfterFeed: "no" }) === "burp", "missing burp ignored");
  });

  // Clues, rhythm and age
  const Clues = window.CryPatternClues;
  const Rhythm = window.CryPatternRhythm;

  test("body signs change the first step, unproven sounds do not", () => {
    const first = (clues) => Soothe.orderSteps([], { hoursSinceFeed: "2" }, clues)[0].step.id;
    check(first(["turns_away"]) === "quiet" && first(["yawns"]) === "sleep", first(["turns_away"]) + first(["yawns"]));
    check(first(["hands_mouth"]) === "feed", first(["hands_mouth"]));
    check(first(["owh", "heh", "eh"]) === first([]), "a sound tip changed the suggestion");
  });

  test("the first step to try follows the suggested reason", () => {
    check(Soothe.orderSteps([], {}, [], "sleepy")[0].step.id === "sleep", "advice ignored the suggestion");
  });

  test("the luck check matches a known Fisher example", () => {
    // Lady tasting tea: 4 of 4 right by luck is 1 in 70, 3 or more is 17 in 70.
    check(Math.abs(Clues.chanceOfLuck(4, 4, 0, 4) - 1 / 70) < 1e-9, String(Clues.chanceOfLuck(4, 4, 0, 4)));
    check(Math.abs(Clues.chanceOfLuck(3, 4, 1, 4) - 17 / 70) < 1e-9, String(Clues.chanceOfLuck(3, 4, 1, 4)));
  });

  test("a tip holds only with enough proof from this baby", () => {
    const cries = (n, clues, helped) => Array.from({ length: n }, () => ({ clues, soothe: { helped, tried: [] } }));
    const verdict = (samples) => Clues.testClues(samples).find((r) => r.clue.id === "neh").holds;
    check(!verdict(cries(3, ["neh"], "feed")), "three hits accepted");
    check(!verdict(cries(10, ["neh"], "feed").concat(cries(10, [], "feed"))), "baby who always wants milk accepted");
    check(verdict(cries(8, ["neh"], "feed").concat(cries(8, [], "hold"))), "clear pattern missed");
    check(Clues.testClues([{ clues: null, soothe: { helped: "feed", tried: [] } }]).length === 0, "old record counted");
  });

  test("cry rhythm is measured and compared with the baby's own cries", () => {
    const seconds = 12;
    const envelope = { stepSeconds: 0.05, values: Array.from({ length: seconds * 20 }, (_, i) => (i % 40 < 30 ? 0.2 : 0.001)) };
    const picture = { seconds, columns: 120, pitch: Array.from({ length: 120 }, (_, i) => 400 + i * 2) };
    const got = Rhythm.measure(picture, envelope);
    check(Math.abs(got.crySeconds - 1.5) < 0.06 && Math.abs(got.pauseSeconds - 0.5) < 0.06, JSON.stringify(got));
    check(got.perMinute === 30 && got.trend === "rising", JSON.stringify(got));
    const past = (n, crySeconds) => Array.from({ length: n }, () => ({ pattern: { crySeconds } }));
    check(Rhythm.compareWithUsual(got, past(5, 0.9)) === "longer", "longer cry missed");
    check(Rhythm.compareWithUsual(got, past(4, 0.9)) === null, "compared with too few cries");
  });

  test("age facts follow the birth date", () => {
    const now = new Date("2026-06-01T12:00:00").getTime();
    check(Clues.getAgeFacts("2026-05-20", now).length === 3, "newborn");
    check(/half an hour/.test(Clues.getAgeFacts("2025-12-01", now)[0]), "six months");
    check(!Clues.getAgeFacts("", now).length && !Clues.getAgeFacts("2026-07-01", now).length, "unknown or future date");
  });

  // Replay
  test("replay finds the pause, the louder return and the hidden face", () => {
    const Replay = window.CryPatternReplay;
    const level = (t) => (t < 3 ? 0.1 : t < 5 ? 0.002 : 0.3);
    const envelope = { stepSeconds: 0.05, values: Array.from({ length: 160 }, (_, i) => level(i / 20)) };
    const picture = {
      seconds: 8,
      stepSeconds: 0.05,
      pitch: envelope.values.map((v, i) => (v < 0.05 ? 0 : i < 60 ? 450 : 700))
    };
    const frames = film(8, (t) => (t > 5 ? null : face(t < 3 ? 0.4 : 0.03, 0.1, 0)));
    const got = Replay.findMoments(picture, envelope, frames);
    check(got.map((m) => m.loud).join() === "true,false,true", JSON.stringify(got));
    check(got[0].pitchHz === 450 && got[0].mouth === "wide" && got[1].mouth === "closed", JSON.stringify(got));
    check(got[2].change === "louder" && got[2].pitchHz === 700 && got[2].faceHidden, JSON.stringify(got));
    check(Math.abs(got[1].start - 3) < 0.3 && Math.abs(got[1].end - 5) < 0.3, JSON.stringify(got[1]));
  });

  test("the drawn pitch line follows the sound", () => {
    const picture = Audio.computeSoundPicture(tone(600));
    const good = picture.pitch.filter((hz) => Math.abs(hz - 600) < 20).length;
    check(good > picture.columns * 0.9, good + " of " + picture.columns);
    check(Audio.computeSoundPicture(new Float32Array(RATE)) === null, "drew silence");
  });

  // Backup
  const profile = { id: "baby1", name: "Test", createdAt: "2026-01-01T00:00:00.000Z" };
  const sample = (extra) =>
    Object.assign({ id: "cry1", profileId: "baby1", label: "hungry", features: [1, 2], durationSeconds: 3 }, extra);

  async function seed() {
    await DB.wipeAllData();
    await DB.saveProfile(profile);
    await DB.saveSample(sample({ audioBlob: new Blob(["sound"]), audioMimeType: "audio/webm", featureVersion: 2 }));
  }

  for (const mode of ["merge", "replace"]) {
    test(mode + " import keeps the recording of a cry already on this device", async () => {
      await seed();
      await DB.importBackup(JSON.parse(JSON.stringify(await DB.exportBackup())), mode);
      const [saved] = await DB.listSamplesByProfile("baby1");
      check(saved.audioBlob instanceof Blob && (await saved.audioBlob.text()) === "sound", "recording lost");
      check(saved.featureVersion === 2, "feature version lost");
    });
  }

  test("merging an old backup does not undo a later correction", async () => {
    await seed();
    const old = JSON.parse(JSON.stringify(await DB.exportBackup()));
    await new Promise((resolve) => setTimeout(resolve, 5));
    await DB.updateSampleLabel("cry1", "gas");
    await DB.importBackup(old, "merge");
    check((await DB.listSamplesByProfile("baby1"))[0].label === "gas", "correction was undone");
  });

  test("what calmed the baby survives a backup, and nonsense in it is dropped", async () => {
    await DB.wipeAllData();
    await DB.saveSample(sample({ soothe: { helped: "hold", tried: ["feed"], speed: "fast" } }));
    const file = JSON.parse(JSON.stringify(await DB.exportBackup()));
    file.data.samples.push(sample({ id: "c2", soothe: { helped: "magic", tried: "feed" } }));
    await DB.importBackup(file, "replace");
    const saved = Object.fromEntries((await DB.listSamplesByProfile("baby1")).map((s) => [s.id, s.soothe]));
    check(JSON.stringify(saved.cry1) === '{"helped":"hold","tried":["feed"],"speed":"fast"}', JSON.stringify(saved));
    check(saved.c2 === null, JSON.stringify(saved));
  });

  test("damaged backup entries are skipped or repaired", async () => {
    await DB.wipeAllData();
    const stats = await DB.importBackup(
      backup(
        [profile, { id: 5, name: "bad" }, null],
        [sample({ durationSeconds: "3", face: { features: "x" }, context: null }), sample({ id: "c2", features: ["x"] }), null],
        [{ key: "crySensitivity", value: "high" }]
      ),
      "replace"
    );
    const [saved] = await DB.listSamplesByProfile("baby1");
    check(stats.profileCount === 1 && stats.sampleCount === 1 && stats.skippedCount === 2, JSON.stringify(stats));
    check(saved.durationSeconds === 0 && saved.face === null && saved.featureVersion === 1, JSON.stringify(saved));
    check((await DB.getSettings()).crySensitivity === 0.5, "bad setting accepted");
  });

  // Language
  test("every reason text has a Roman Urdu version", () => {
    I18n.setLanguage("ur");
    const { evidence } = Classifier.predictCry(vector(35, 1, 3), separated, overdue, hungrySigns);
    const same = evidence.concat(Classifier.predictCry(vector(35, 1, 3), [], {}, config).evidence).filter((s) => / the | your /.test(s));
    I18n.setLanguage("en");
    check(evidence.length >= 4 && !same.length, JSON.stringify(evidence));
  });

  test("Roman Urdu text is used and values are filled in", () => {
    I18n.setLanguage("ur");
    const text = I18n.t("{n} days old", { n: 5 });
    I18n.setLanguage("en");
    check(text === "5 din" && I18n.t("{n} days old", { n: 5 }) === "5 days old", text);
  });

  let failed = 0;
  for (const { name, run } of tests) {
    const item = document.createElement("li");
    try {
      await run();
      item.textContent = "PASS  " + name;
    } catch (err) {
      failed += 1;
      item.textContent = "FAIL  " + name + ": " + err.message;
      item.style.color = "#b00020";
    }
    document.getElementById("results").appendChild(item);
  }
  (await DB.openDatabase()).close();
  indexedDB.deleteDatabase(DB.DB_NAME);
  document.getElementById("summary").textContent =
    tests.length - failed + " of " + tests.length + " tests passed";
})();
