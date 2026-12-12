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
            The opening film shows a 120-second CNC and robot teaching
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
                autoPlay
                disablePictureInPicture
                disableRemotePlayback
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
