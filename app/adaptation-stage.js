"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { candidateAt, candidates, candidateSeconds, drawLatentField, drawMorphology, sensorSampleAt } from "./adaptation-drawing";
import styles from "./exhibit.module.css";
import panel from "./adaptation-stage.module.css";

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

export function AdaptationStage({ sensorModel, onInspect }) {
  const { samples } = sensorModel;
  const latentRef = useRef(null);
  const morphRef = useRef(null);
  const sectionRef = useRef(null);
  const elapsed = useRef(1.4);
  const started = useRef(null);
  const morphOffset = useRef(0);
  const [allowed, setAllowed] = useState(false);
  const [visible, setVisible] = useState(false);
  const [seconds, setSeconds] = useState(elapsed.current);
  const [fieldSeconds, setFieldSeconds] = useState(elapsed.current);
  const drawField = useCallback((ctx, width, height, time) => drawLatentField(ctx, width, height, time, sensorModel), [sensorModel]);
  const latentClock = useCallback(() => {
    const delta = started.current === null ? 0 : (performance.now() - started.current) / 1000;
    return elapsed.current + delta;
  }, []);
  const morphClock = useCallback(() => latentClock() + morphOffset.current, [latentClock]);
  const playing = allowed && visible;
  const model = candidateAt(seconds);
  const sampleIndex = sensorSampleAt(fieldSeconds, samples.length);
  const snapshot = sensorModel.frames[sampleIndex];
  useCanvas(latentRef, drawField, latentClock, playing);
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
    const timer = window.setInterval(() => {
      setSeconds(morphClock());
      setFieldSeconds(latentClock());
    }, 100);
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

  function seek(index) {
    const next = (index + 0.01) / 5;
    morphOffset.current = morphClock() - next;
    elapsed.current = next;
    started.current = playing ? performance.now() : null;
    setFieldSeconds(next);
    const canvas = latentRef.current;
    const rect = canvas.getBoundingClientRect();
    const context = canvas.getContext("2d");
    if (context && rect.width) drawField(context, rect.width, rect.height, next);
  }

  const [load, vibration] = samples[sampleIndex];
  return (
    <section className={styles.adaptation} id="adaptation" aria-labelledby="adaptation-heading" ref={sectionRef}>
      <div className={styles.sectionHeading}>
        <div>
          <p className={styles.kicker}>SIMULATED · SCHEMATIC</p>
          <h2 id="adaptation-heading">Unsupervised adaptation</h2>
        </div>
      </div>
      <div className={panel.instrument}>
        <figure className={panel.field}>
          <header className={panel.head}><h3>Online sensor groups</h3><span>Sample {String(sampleIndex + 1).padStart(3, "0")} / {samples.length}</span></header>
          <div className={panel.readings}><strong>{snapshot.status}</strong><span>{load.toFixed(1)}% load</span><span>{vibration.toFixed(3)} g RMS</span></div>
          <canvas ref={latentRef} className={panel.plot} role="img" aria-label={`Synthetic load and vibration scatter plot, ${snapshot.groups.length} confirmed groups at sample ${sampleIndex + 1}.`} />
          <div className={panel.legend}><span>Reference</span><span>Confirmed group</span><span>Candidate</span></div>
          <div className={panel.transport}>
            <button type="button" onClick={() => setAllowed(!allowed)}>{allowed ? "Pause" : "Play"}</button>
            <button type="button" onClick={() => seek(0)}>Restart</button>
            <div className={panel.track}>
              <div aria-hidden="true">{sensorModel.frames.map(({status}, i) => <i key={i} data-tone={status.split(" ")[0]} />)}</div>
              <input type="range" min="1" max={samples.length} value={sampleIndex + 1} aria-label="Sensor replay sample" aria-valuetext={`Sample ${sampleIndex + 1} of ${samples.length}, ${snapshot.status}`} onChange={e => { setAllowed(false); seek(Number(e.target.value) - 1); }} />
            </div>
          </div>
          <figcaption>Axes show simulated load and vibration. Three nearby arrivals in ten samples confirm a group.</figcaption>
          <button className={panel.inspect} type="button" onClick={() => { setAllowed(false); onInspect(sampleIndex); }}>Compare this sample <span aria-hidden="true">↓</span></button>
        </figure>
        <figure className={panel.morph} id="morphology">
          <header className={panel.head}><h3>Morphology search</h3><span>{model.index + 1} / {candidates.length}</span></header>
          <canvas ref={morphRef} className={panel.cutter} role="img" aria-label="Rotating cutter with illustrative motor spacing and bearing stiffness below." />
          <div className={panel.geometry}><b>{model.flutes}</b> flutes <b>{Math.round(model.helix)}°</b> helix <b>{Math.round(model.rake)}°</b> rake</div>
          <div className={panel.options} role="group" aria-label="Cutter candidates">
            {candidates.map((entry, index) => <button type="button" key={entry.flutes} aria-pressed={index === model.index} aria-label={`View cutter candidate ${index + 1}`} onClick={() => select(index)}>{String(index + 1).padStart(2, "0")}</button>)}
          </div>
          <figcaption>Schematic cutter candidates vary flute geometry, motor spacing and bearing support.</figcaption>
        </figure>
      </div>
    </section>
  );
}
