"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { candidateAt, candidates, candidateSeconds, drawLatentField, drawMorphology } from "./adaptation-drawing";
import styles from "./exhibit.module.css";

function useCanvas(ref, draw, clock, playing) {
  useEffect(() => {
    const canvas = ref.current;
    const context = canvas.getContext("2d");
    if (!context) return;

    let width = 0;
    let height = 0;
    let frame = 0;
    let last = 0;

    function paint() {
      if (width && height) draw(context, width, height, clock());
    }

    function tick(now) {
      if (now - last >= 30) {
        last = now;
        paint();
      }
      frame = requestAnimationFrame(tick);
    }

    const resize = new ResizeObserver(([entry]) => {
      ({ width, height } = entry.contentRect);
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      paint();
    });
    resize.observe(canvas);

    const visibility = new IntersectionObserver(([entry]) => {
      cancelAnimationFrame(frame);
      if (!entry.isIntersecting) return;
      paint();
      if (playing) frame = requestAnimationFrame(tick);
    });
    visibility.observe(canvas);

    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      visibility.disconnect();
    };
  }, [ref, draw, clock, playing]);
}

export function AdaptationStage() {
  const latentRef = useRef(null);
  const morphRef = useRef(null);
  const sectionRef = useRef(null);
  const elapsed = useRef(1.4);
  const started = useRef(null);
  const morphOffset = useRef(0);
  const [allowed, setAllowed] = useState(false);
  const [visible, setVisible] = useState(false);
  const [seconds, setSeconds] = useState(elapsed.current);
  const latentClock = useCallback(() => {
    const delta = started.current === null ? 0 : (performance.now() - started.current) / 1000;
    return elapsed.current + delta;
  }, []);
  const morphClock = useCallback(() => latentClock() + morphOffset.current, [latentClock]);
  const playing = allowed && visible;
  const model = candidateAt(seconds);
  useCanvas(latentRef, drawLatentField, latentClock, playing);
  useCanvas(morphRef, drawMorphology, morphClock, playing);

  useEffect(() => {
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const setPreference = () => setAllowed(!motion.matches);
    setPreference();
    motion.addEventListener("change", setPreference);
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting));
    observer.observe(sectionRef.current);

    return () => {
      motion.removeEventListener("change", setPreference);
      observer.disconnect();
    };
  }, []);

  useEffect(() => {
    if (!playing) return;
    started.current = performance.now();
    const timer = window.setInterval(() => setSeconds(morphClock()), 100);
    return () => {
      elapsed.current = latentClock();
      started.current = null;
      window.clearInterval(timer);
    };
  }, [latentClock, morphClock, playing]);

  function select(index) {
    const position = index * candidateSeconds + 1.4;
    morphOffset.current = position - latentClock();
    setSeconds(position);
    const canvas = morphRef.current;
    const context = canvas.getContext("2d");
    const rect = canvas.getBoundingClientRect();
    if (context && rect.width) drawMorphology(context, rect.width, rect.height, position);
  }

  return (
    <section className={styles.adaptation} id="adaptation" aria-labelledby="adaptation-heading" ref={sectionRef}>
      <div className={styles.sectionHeading}>
        <div>
          <p className={styles.kicker}>SIMULATED · SCHEMATIC</p>
          <h2 id="adaptation-heading">Unsupervised adaptation</h2>
        </div>
        <button className={styles.motionButton} type="button" onClick={() => setAllowed(!allowed)}>
          {allowed ? "Pause motion" : "Play motion"}
        </button>
      </div>

      <div className={styles.scenes}>
        <figure className={styles.scene}>
          <header>
            <h3>Latent density</h3>
          </header>
          <canvas ref={latentRef} className={styles.plot} role="img" aria-label="Schematic latent field. Points arrive and gather into three drifting clusters, with isolated points at the edges." />
          <div className={styles.legend}>
            <span><i className={styles.densityKey} />Density contours</span>
            <span><i className={styles.noveltyKey} />Novelty distance</span>
          </div>
          <figcaption>Synthetic windows gather into clusters. Distance to the nearest cluster marks novelty.</figcaption>
        </figure>

        <figure className={styles.scene} id="morphology">
          <header>
            <h3>Morphology search</h3>
            <span>Candidate {model.index + 1} / {candidates.length}</span>
          </header>
          <canvas ref={morphRef} className={styles.cutter} role="img" aria-label="Illustrative rotating cutter, with changing flutes, helix and rake. Below it, two motors move apart and together and the bearing spring symbol changes." />
          <div className={styles.candidateControls} role="group" aria-label="Geometry candidates">
            {candidates.map((entry, index) => (
              <button type="button" key={entry.flutes} aria-current={index === model.index ? "true" : undefined} aria-label={`View candidate ${index + 1}: ${entry.flutes} flutes`} onClick={() => select(index)}>
                {index + 1}
              </button>
            ))}
            <span>{model.flutes} flutes</span>
            <span>{Math.round(model.helix)}° helix</span>
            <span>{Math.round(model.rake)}° rake</span>
          </div>
          <figcaption>Illustrative candidates vary cutter geometry, motor spacing, and bearing stiffness.</figcaption>
        </figure>
      </div>
    </section>
  );
}
