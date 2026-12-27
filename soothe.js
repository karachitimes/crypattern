(function (globalScope) {
  "use strict";

  // Walks a parent through things to try and counts what really settled this baby.
  // The counts are the parent's own records; nothing here is predicted from sound.

  const RECENT_CRIES = 10;

  const STEPS = [
    { id: "feed", label: "hungry", name: "Feeding", action: "Offer a feed" },
    { id: "burp", label: "gas", name: "Burping", action: "Hold upright and burp the baby" },
    { id: "diaper", label: "discomfort", name: "Diaper or clothes", action: "Check the diaper, heat or cold, and tight clothes" },
    { id: "hold", label: "soothing", name: "Holding", action: "Hold the baby close and talk softly" },
    { id: "sleep", label: "sleepy", name: "Rocking to sleep", action: "Dim the light and rock gently. Then lay the baby on their back in their own cot" }
  ];

  const SPEEDS = [
    { id: "fast", name: "Under 2 minutes" },
    { id: "medium", name: "2 to 10 minutes" },
    { id: "slow", name: "Over 10 minutes" }
  ];

  const isStep = (id) => STEPS.some((step) => step.id === id);

  // Returns a trustworthy record, or null when there is nothing worth keeping.
  function cleanRecord(raw) {
    if (!raw || typeof raw !== "object") {
      return null;
    }
    const helped = isStep(raw.helped) ? raw.helped : null;
    const tried = Array.isArray(raw.tried)
      ? raw.tried.filter((id, i, all) => isStep(id) && id !== helped && all.indexOf(id) === i)
      : [];
    const speed = helped && SPEEDS.some((s) => s.id === raw.speed) ? raw.speed : null;
    return helped || tried.length ? { helped, tried, speed } : null;
  }

  // For the latest cries recorded this way: how often each thing was tried and how often it worked.
  function summarize(samples) {
    const recent = samples
      .filter((s) => s.soothe)
      .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
      .slice(0, RECENT_CRIES);
    const steps = STEPS.map((step) => {
      const worked = recent.filter((s) => s.soothe.helped === step.id).length;
      const failed = recent.filter((s) => s.soothe.tried.includes(step.id)).length;
      return { step, worked, tried: worked + failed };
    });
    return { total: recent.length, steps };
  }

  // Most useful first: what the care times point to, then what worked before for this baby.
  function orderSteps(samples, context) {
    const hours = (value) => (value === "" || value == null ? NaN : Number(value));
    const sinceFeed = hours(context.hoursSinceFeed);
    const awake = hours(context.hoursSinceSleep);
    const careBoost = {
      feed: sinceFeed >= 2.5 ? 4 : sinceFeed < 1 ? -4 : 0,
      burp: context.burpedAfterFeed === "no" ? 3 : context.burpedAfterFeed === "yes" ? -4 : 0,
      diaper: context.diaperWet === "yes" ? 5 : context.diaperWet === "dry" ? -2 : 0,
      hold: 0,
      sleep: awake >= 1.5 ? 2 : 0
    };
    return summarize(samples)
      .steps.map((item, i) => Object.assign(item, { rank: careBoost[item.step.id] + item.worked / 2 - i / 100 }))
      .sort((a, b) => b.rank - a.rank);
  }

  globalScope.CryPatternSoothe = {
    STEPS,
    SPEEDS,
    RECENT_CRIES,
    cleanRecord,
    summarize,
    orderSteps,
    getStep: (id) => STEPS.find((step) => step.id === id)
  };
})(typeof window !== "undefined" ? window : globalThis);
