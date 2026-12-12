export const warmup = 20;
const radius = 2.4;
const supportWindow = 10;

const median = (values) => {
  const sorted = values.toSorted((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return (sorted[mid] + sorted[Math.ceil(sorted.length / 2) - 1]) / 2;
};

export function clusterSamples(samples) {
  if (samples.length < warmup || samples.some((sample) => sample.length !== 2 || !sample.every(Number.isFinite))) {
    throw new Error("A complete warm-up of finite load and vibration samples is required");
  }
  const reference = samples.slice(0, warmup);
  const centers = [0, 1].map((axis) => median(reference.map((sample) => sample[axis])));
  const scales = centers.map((center, axis) => Math.max([2, 0.02][axis], 1.4826 * median(reference.map((sample) => Math.abs(sample[axis] - center)))));
  const distance = (point, center) => Math.hypot(...point.map((value, axis) => (value - center[axis]) / scales[axis]));
  const groups = [{ id: 0, center: [...centers], count: 0, confirmed: true, recent: [] }];
  const assignments = [];
  // ponytail: a linear scan fits this 120-sample exhibit. Index centers if a longer stream warrants it.
  const frames = samples.map((point, index) => {
    let group = groups[0];
    if (index >= warmup) {
      let nearest = radius;
      group = null;
      for (const candidate of groups) {
        if (!candidate.confirmed && index - candidate.recent.at(-1) >= supportWindow) continue;
        const delta = distance(point, candidate.center);
        if (delta >= nearest) continue;
        group = candidate;
        nearest = delta;
      }
      if (!group) {
        group = { id: groups.length, center: [...point], count: 0, confirmed: false, recent: [] };
        groups.push(group);
      }
    }
    group.count++;
    // Hold the calibration center until the first post-calibration sample.
    if (index >= warmup) group.center = group.center.map((value, axis) => value + (point[axis] - value) / group.count);
    group.recent = [...group.recent, index].filter((sample) => index - sample < supportWindow);
    if (group.recent.length >= 3) group.confirmed = true;
    assignments.push(group.id);
    return {
      status: index < warmup ? "Reference warm-up" : group.id === 0 ? "Reference pattern" : group.confirmed ? "New pattern" : "Candidate pattern",
      groups: index < warmup - 1 ? [] : groups.filter(({ confirmed }) => confirmed).map(({ id, center, count }) => ({ id, center, count })),
    };
  });
  return { samples, frames, assignments, scales, radius };
}
