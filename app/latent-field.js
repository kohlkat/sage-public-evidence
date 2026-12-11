import styles from "./adaptation.module.css";

const clusters = [
  [
    [18, 28],
    [24, 36],
    [16, 42],
    [28, 24],
  ],
  [
    [58, 22],
    [66, 30],
    [54, 34],
    [70, 18],
  ],
  [
    [46, 62],
    [54, 70],
    [40, 74],
    [60, 78],
  ],
];

export function LatentField() {
  return (
    <figure className={styles.latent}>
      <svg viewBox="0 0 100 100" role="img" aria-label="Schematic latent space with three forming clusters. Not a measured embedding.">
        <rect width="100" height="100" />
        {clusters.map((group, groupIndex) =>
          group.map(([x, y], pointIndex) => (
            <circle
              key={`${groupIndex}-${pointIndex}`}
              cx={x}
              cy={y}
              r={pointIndex === 0 ? 2.4 : 1.5}
              style={{ animationDelay: `${(groupIndex * 4 + pointIndex) * 0.18}s` }}
            />
          )),
        )}
      </svg>
      <figcaption>
        <strong>Latent density · schematic</strong>
        <span>Familiar windows pull together. Novel windows sit farther out. Not a published embedding.</span>
      </figcaption>
    </figure>
  );
}
