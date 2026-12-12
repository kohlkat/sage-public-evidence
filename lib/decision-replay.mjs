const vibrationPerFeed = 0.00015;
const loadPerFeed = 42 * 0.55 / 650;
const windowLength = 12;
const feedScales = [1, 0.8, 0.65];
const round = (value, digits) => Number(value.toFixed(digits));

export function replayDecision(study, index) {
  const { samples, threshold, traceHash } = study;
  if (!Number.isInteger(index) || index < 0 || index >= samples.length || !Number.isFinite(threshold)) {
    throw new Error("Expected an in-range teaching sample and a finite threshold");
  }
  const window = samples.slice(index, index + windowLength);
  const candidates = feedScales.map((feedScale) => {
    const rows = window.map(({ time, feed, vibration, load }) => {
      // Counterfactual deltas use the reviewed teaching generator's linear feed terms.
      // The authored disturbance, spindle setting and residual terms are held fixed.
      const delta = feed * (feedScale - 1);
      return {
        time,
        vibration: round(Math.max(0, vibration + delta * vibrationPerFeed), 3),
        load: round(Math.min(100, Math.max(0, load + delta * loadPerFeed)), 2),
      };
    });
    const exceedances = rows.filter(({ vibration }) => vibration > threshold).length;
    return {
      feedScale,
      peakVibration: Math.max(...rows.map(({ vibration }) => vibration)),
      peakLoad: Math.max(...rows.map(({ load }) => load)),
      exceedances,
      demoScreen: exceedances ? "WITHHELD" : "NO DEMO EXCEEDANCE",
      rows,
    };
  });
  return {
    schema: "sage-public-decision-replay/v1",
    evidenceClass: "SIMULATED",
    observedSampleCount: 0,
    physicalAuthority: "non-actuating",
    source: { path: "/data/sage-public-simulation-v1.json", observationSha256: traceHash },
    basis: "Retrospective feed-only sensitivity. Each alternative reuses the authored disturbance and spindle trajectory.",
    threshold,
    coefficients: { vibrationPerFeed, loadPerFeed },
    start: window[0].time,
    end: window.at(-1).time,
    length: window.length,
    candidates,
  };
}
