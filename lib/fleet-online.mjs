// Each replay starts cold. The two base fits were frozen before this run.
export function replayFleetOnline(rows) {
  const issued = new Map();
  const received = new Set();
  let lastTick = -Infinity;
  let crossProduct = 0;
  let squaredDifference = 0;
  let fleetWeight = 0.5;
  let updates = 0;

  return rows.map(({ tick, vibrationSource, held, local, fleet }) => {
    if (!Number.isSafeInteger(tick) || tick <= lastTick ||
        !Number.isSafeInteger(vibrationSource) || vibrationSource > tick ||
        ![held, local, fleet].every(Number.isFinite)) {
      throw new Error("Expected ordered ticks, delivered source ticks and finite estimates");
    }
    lastTick = tick;
    let status = "repeated";
    if (!received.has(vibrationSource)) {
      received.add(vibrationSource);
      const prior = issued.get(vibrationSource);
      status = "unmatched";
      if (prior) {
        // Minimize squared error against received packets for local + w * (fleet - local).
        const difference = prior.fleet - prior.local;
        crossProduct += difference * (held - prior.local);
        squaredDifference += difference * difference;
        if (squaredDifference > 0) {
          fleetWeight = Math.max(0, Math.min(1, crossProduct / squaredDifference));
        }
        updates++;
        status = "reconciled";
        issued.delete(vibrationSource);
      }
    }
    issued.set(tick, { local, fleet });
    return { tick, online: local + fleetWeight * (fleet - local), fleetWeight, updates, status };
  });
}
