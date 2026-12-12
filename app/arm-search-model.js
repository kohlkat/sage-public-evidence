import study from "../public/data/sage-public-arm-geometry-study-v1.json";

export const armStudy = study;
export const armCandidates = study.candidates;
export const bestArmIndex = study.best_index;

export function interpolateArm(from, to, progress) {
  const geometry = Object.fromEntries(Object.entries(to.geometry).map(([part, dimensions]) => [
    part,
    Object.fromEntries(Object.entries(dimensions).map(([key, target]) => {
      const start = from.geometry[part][key];
      const value = key === "bulkheads"
        ? (progress < 0.5 ? start : target)
        : start + (target - start) * progress;
      return [key, value];
    })),
  ]));
  return { geometry };
}
