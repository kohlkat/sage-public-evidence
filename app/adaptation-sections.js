import {
  morphologyDocumentDownload,
  morphologyIntake,
} from "../lib/morphology-intake";
import styles from "./adaptation.module.css";
import { LatentField } from "./latent-field";

const learningSteps = [
  {
    number: "01",
    title: "Rebuild the window",
    body:
      "A variational encoder compresses each raw sensor window and learns to reconstruct it. The training signal is that reconstruction plus a simple prior — an ELBO — not a synthetic material or process label.",
  },
  {
    number: "02",
    title: "Predict what was hidden",
    body:
      "Masked prediction covers part of the same window and asks the latent code to recover it. The model has to understand the stream, not memorize a target someone wrote down.",
  },
  {
    number: "03",
    title: "Score density and novelty",
    body:
      "An energy head tracks how typical a window is. Online clusters keep moving centroids. Distance to the nearest centroid is cluster novelty. Low density and high novelty are review signals, not machine commands.",
  },
  {
    number: "04",
    title: "Predict the next step",
    body:
      "A small world model predicts the next latent state from the current one, and only along a real time order. Separate simulation machines are not treated as one timeline.",
  },
];

const films = [
  {
    src: "/media/sage-distributed-learning-v3.mp4",
    poster: "/media/sage-distributed-learning-poster-v3.jpg",
    captions: "/media/sage-distributed-learning-captions-v3.vtt",
    label: "Distributed v3",
    detail: "Latest reviewed multi-worker teaching grid.",
  },
  {
    src: "/media/sage-distributed-learning-v2.mp4",
    poster: "/media/sage-distributed-learning-poster-v2.jpg",
    captions: "/media/sage-distributed-learning-captions-v2.vtt",
    label: "Distributed v2",
    detail: "Earlier reviewed distributed capture.",
  },
  {
    src: "/media/sage-distributed-learning-v1.mp4",
    poster: "/media/sage-distributed-learning-poster-v1.jpg",
    captions: "/media/sage-distributed-learning-captions-v1.vtt",
    label: "Distributed v1",
    detail: "First reviewed distributed capture.",
  },
];

export function UnsupervisedAdaptation() {
  return (
    <section className={styles.band} id="adaptation" aria-labelledby="adaptation-heading">
      <div className={styles.inner}>
        <div className={styles.heading}>
          <div>
            <div className="section-kicker section-kicker-light">Unsupervised adaptation</div>
            <h2 id="adaptation-heading">Learn the stream before anyone labels it.</h2>
          </div>
          <p>
            The intended core of SAGE is continuous adaptation on raw sensor
            windows and simulation. Latent codes, density, and clustering are
            how unfamiliar cutting conditions become visible. Today those
            signals inform review. They do not actuate a machine.
          </p>
        </div>
        <div className={styles.stage}>
          <LatentField />
          <ol className={styles.steps}>
            {learningSteps.map((step) => (
              <li key={step.number}>
                <span>{step.number}</span>
                <div>
                  <h3>{step.title}</h3>
                  <p>{step.body}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
        <p className={styles.note}>
          Residual corrections can eventually weigh density score and cluster
          novelty instead of relying only on a fixed threshold. That is a
          learning path inside simulation and human review. It is not a
          replacement for an e-stop, and physical authority stays closed while
          the density is still unproven on hardware.
        </p>
        <div className={styles.filmHead}>
          <h3>Reviewed simulation footage</h3>
          <p>
            The hero plays the current 120-second CNC and robot teaching
            replay. These three distributed-learning captures stay in the
            public record beside it. All of them are SIMULATED and
            non-actuating. An earlier showcase remains at{" "}
            <a href="/media/sage-simulation-replay-v4.mp4">
              sage-simulation-replay-v4.mp4
            </a>
            .
          </p>
        </div>
        <div className={styles.films}>
          {films.map((film) => (
            <figure key={film.src}>
              <video
                controls
                loop
                muted
                playsInline
                poster={film.poster}
                preload="metadata"
                aria-label={`${film.label}, SIMULATED`}
              >
                <source src={film.src} type="video/mp4" />
                <track
                  kind="captions"
                  src={film.captions}
                  srcLang="en"
                  label="English"
                />
              </video>
              <figcaption>
                <strong>{film.label}</strong>
                <span>{film.detail}</span>
              </figcaption>
            </figure>
          ))}
        </div>
      </div>
    </section>
  );
}

export function MorphologyEvolution({ compact = false }) {
  const runs = morphologyIntake.published_runs;

  return (
    <section className={styles.morph} id="morphology" aria-labelledby="morphology-heading">
      <div className={styles.morphInner}>
        <div className={styles.heading}>
          <div>
            <div className="section-kicker">Morphological evolution</div>
            <h2 id="morphology-heading">Let the tool and the layout change shape.</h2>
          </div>
          <p>
            Embodiment search treats flute geometry and internal layout as
            variables, the way a robotic arm can change stance. Omniverse and
            Isaac Sim are the intended place to review those overlays. Nothing
            here is a physical tool, a customer part, or permission to cut.
          </p>
        </div>
        <div className={styles.morphGrid}>
          <figure className={styles.flute}>
            <svg viewBox="0 0 220 220" role="img" aria-label="Schematic end mill with a helical flute. Public search-space illustration, not a proprietary tool model.">
              <circle cx="110" cy="110" r="78" />
              <circle cx="110" cy="110" r="34" />
              <path d="M110 32c28 24 28 52 0 78s-28 54 0 78" />
              <path d="M110 32c-28 24-28 52 0 78s28 54 0 78" />
              <path d="M48 70c36 8 52 28 62 40" />
              <path d="M172 150c-36-8-52-28-62-40" />
            </svg>
            <figcaption>SIMULATED search space · not a measured cutter</figcaption>
          </figure>
          <ul className={styles.params}>
            {morphologyIntake.parameters.map((parameter) => (
              <li key={parameter.id}>
                <span>{parameter.label}</span>
                <strong>
                  {parameter.low}–{parameter.high}
                  <small>{parameter.unit}</small>
                </strong>
              </li>
            ))}
          </ul>
        </div>
        <div className={styles.intake}>
          <div>
            <span>Higher-fidelity flute runs</span>
            <h3>
              {runs.length === 0
                ? "No reviewed morphology run is published yet."
                : `${runs.length} reviewed SIMULATED run${runs.length === 1 ? "" : "s"}.`}
            </h3>
            <p>{morphologyIntake.summary}</p>
            {!compact && (
              <p>
                A private operator environment can hold a Vast.ai key. This
                site never sees that key. When a run is reviewed, add a new
                media file and a row in the intake record. Do not overwrite
                the captures already on this page.
              </p>
            )}
          </div>
          <div className={styles.intakeLinks}>
            <a href={morphologyDocumentDownload} download>
              Download the intake contract
            </a>
            <a href="/simulation/#morphology">Open it beside the simulation evidence</a>
            {runs.map((run) => (
              <a key={run.media} href={run.media}>
                {run.title || run.media}
              </a>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
