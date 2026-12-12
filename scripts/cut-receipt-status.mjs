// A rejected observation counts as seen, but leaves the source open for correction.
export function recordCutReceipt(seen, accepted, event, hasForecast) {
  const source = event.sourceTick;
  const valid = event.valid && Number.isFinite(event.value) && event.value >= 0;
  if (accepted.has(source) || (!valid && seen.has(source))) return "duplicate";
  seen.add(source);
  if (!valid) return "invalid";
  accepted.add(source);
  return hasForecast ? "matched" : "noForecast";
}
