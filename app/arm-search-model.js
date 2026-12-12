const length = 0.48;
const width = 0.116;
const density = 2700;
const load = 800;
const bulkheadThickness = 0.005;
const bulkheadLip = 0.010;

export const armSearch = { length, width, load, massCap: 2.58, bulkheadThickness, bulkheadLip };

// Nominal root bending uses the intact box section. The transverse bulkheads
// add mass but do not add to its continuous longitudinal section modulus.
function evaluate(depth, wall, bulkheads) {
  const innerWidth = width - 2 * wall;
  const innerDepth = depth - 2 * wall;
  const area = width * depth - innerWidth * innerDepth;
  const ribArea = innerWidth * innerDepth - (innerWidth - 2 * bulkheadLip) * (innerDepth - 2 * bulkheadLip);
  const inertia = (width * depth ** 3 - innerWidth * innerDepth ** 3) / 12;
  const stress = load * length * (depth / 2) / inertia / 1e6;
  const mass = density * (area * length + bulkheads * bulkheadThickness * ribArea);
  return { depth, wall, bulkheads, mass, stress, fits: mass <= armSearch.massCap };
}

export const armCandidates = [0.098, 0.116, 0.134].flatMap((depth, i) =>
  [0.0036, 0.005].map((wall) => evaluate(depth, wall, i + 2)),
);

export const bestArmIndex = armCandidates.reduce((best, candidate, index) =>
  candidate.fits && candidate.stress < armCandidates[best].stress ? index : best,
0);
