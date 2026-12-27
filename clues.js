(function (globalScope) {
  "use strict";

  // Things a parent can notice before trying anything.
  // "sign": body cues taught by health services. They change which step is suggested first.
  // "tip": popular sound claims without independent proof. They never change a suggestion; the app only
  // counts whether they came true for this baby.
  const CLUES = [
    { id: "hands_mouth", kind: "sign", step: "feed", name: "Hands at the mouth, sucking or searching" },
    { id: "turns_away", kind: "sign", step: "quiet", name: "Turns away, arches, or holds stiff hands away from the face" },
    { id: "yawns", kind: "sign", step: "sleep", name: "Yawning or rubbing eyes" },
    { id: "neh", kind: "tip", step: "feed", name: "\"Neh\" (said to mean hungry)" },
    { id: "owh", kind: "tip", step: "sleep", name: "\"Owh\" (said to mean sleepy)" },
    { id: "heh", kind: "tip", step: "diaper", name: "\"Heh\" (said to mean discomfort)" },
    { id: "eairh", kind: "tip", step: "burp", name: "\"Eairh\" (said to mean lower gas)" },
    { id: "eh", kind: "tip", step: "burp", name: "\"Eh\" (said to mean needs a burp)" }
  ];
  // Eight clues are checked at once, so ask for stronger proof than the usual 1 in 20.
  const MAX_CHANCE = 0.01;

  // null means the parent was never asked (older records), which differs from "noticed nothing".
  function cleanClues(raw) {
    return Array.isArray(raw)
      ? raw.filter((id, i, all) => CLUES.some((clue) => clue.id === id) && all.indexOf(id) === i)
      : null;
  }

  function chooseCount(n, k) {
    let result = 1;
    for (let i = 1; i <= k; i += 1) {
      result = (result * (n - k + i)) / i;
    }
    return result;
  }

  // Fisher's exact test, one-sided: how often luck alone would give at least `hits` matches with the clue.
  function chanceOfLuck(hits, noted, otherHits, others) {
    const totalHits = hits + otherHits;
    const all = chooseCount(noted + others, totalHits);
    let sum = 0;
    for (let k = hits; k <= Math.min(noted, totalHits); k += 1) {
      if (totalHits - k <= others) {
        sum += chooseCount(noted, k) * chooseCount(others, totalHits - k);
      }
    }
    return sum / all;
  }

  // For each clue this parent noted: did the step it points to really settle the baby more often than without it?
  function testClues(samples) {
    const usable = samples.filter((s) => Array.isArray(s.clues) && s.soothe && s.soothe.helped);
    return CLUES.map((clue) => {
      const withClue = usable.filter((s) => s.clues.includes(clue.id));
      const without = usable.filter((s) => !s.clues.includes(clue.id));
      const countHits = (list) => list.filter((s) => s.soothe.helped === clue.step).length;
      const hits = countHits(withClue);
      const otherHits = countHits(without);
      return {
        clue,
        noted: withClue.length,
        hits,
        others: without.length,
        otherHits,
        holds: withClue.length > 0 && chanceOfLuck(hits, withClue.length, otherHits, without.length) < MAX_CHANCE
      };
    }).filter((result) => result.noted > 0);
  }

  // Averages come mostly from Western studies (Wolke 2017, Vermillet 2022), so the wording stays loose.
  function getAgeFacts(birthDate, now) {
    const born = birthDate ? new Date(birthDate + "T00:00:00") : null;
    const weeks = born ? (now - born) / (7 * 24 * 3600 * 1000) : NaN;
    if (!(weeks >= 0) || weeks > 52) {
      return [];
    }
    const facts = [];
    if (weeks < 9) {
      facts.push("Crying is usually at its highest in the first 6 to 8 weeks: about 2 hours a day on average, much less or more for some babies.");
    } else if (weeks < 13) {
      facts.push("Crying usually eases by about 3 months.");
    } else {
      facts.push("By this age crying averages about half an hour to an hour a day.");
    }
    if (weeks < 13) {
      facts.push("Crying more in the afternoon and evening is common.");
    }
    if (weeks < 5) {
      facts.push("Newborns usually feed 8 to 12 times or more in 24 hours. Follow the hunger signs, not only the clock.");
    }
    return facts;
  }

  // Uploaded clips carry the upload time, not the crying time, so only live recordings count.
  function countEvening(samples) {
    const live = samples.filter((s) => s.source !== "upload");
    return { total: live.length, evening: live.filter((s) => new Date(s.createdAt).getHours() >= 16).length };
  }

  globalScope.CryPatternClues = {
    CLUES,
    cleanClues,
    chanceOfLuck,
    testClues,
    getAgeFacts,
    countEvening,
    getClue: (id) => CLUES.find((clue) => clue.id === id)
  };
})(typeof window !== "undefined" ? window : globalThis);
