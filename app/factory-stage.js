"use client";

import { useEffect, useRef, useState } from "react";
import styles from "./exhibit.module.css";

const mediaRoot = "/media/sage-warehouse-fleet";
const chapters = [
  ["Warehouse", 0],
  ["Machining", 3.8],
  ["Tool change", 7.9],
  ["Conveyor handoff", 13.4],
  ["Arm cutaway", 18.3],
  ["Sensor fusion", 23],
];

export function FactoryStage({ children }) {
  const stage = useRef(null);
  const video = useRef(null);
  const requestedTime = useRef(null);
  const [load, setLoad] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [captions, setCaptions] = useState(false);
  const [chapter, setChapter] = useState(0);

  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting || entry.intersectionRatio < 0.1) return;
      setLoad(true);
      observer.disconnect();
    }, { threshold: 0.1 });
    observer.observe(stage.current);
    return () => observer.disconnect();
  }, []);

  function showChapter(index) {
    setChapter(index);
    requestedTime.current = chapters[index][1];
    if (video.current.readyState >= 1) {
      seekRequested();
    } else {
      setLoad(true);
    }
  }

  function seekRequested() {
    if (requestedTime.current === null) return;
    const player = video.current;
    player.currentTime = requestedTime.current;
    requestedTime.current = null;
    player.play().catch(() => {});
  }

  function togglePlayback() {
    const player = video.current;
    if (player.paused) {
      if (load) player.play().catch(() => {});
      else setLoad(true);
    } else {
      player.pause();
    }
  }

  function toggleCaptions() {
    const track = video.current.textTracks[0];
    if (!track) return;
    track.mode = captions ? "disabled" : "showing";
    setCaptions(!captions);
  }

  return (
    <section className={styles.factory} id="factory" aria-labelledby="factory-heading" ref={stage}>
      <div className={styles.sectionHeading}>
        <div>
          <p className={styles.kicker}>PROPOSED · SIMULATED</p>
          <h2 id="factory-heading">The learning factory</h2>
        </div>
        <a className={styles.textLink} href={`${mediaRoot}-manifest-v1.json`} download>Capture record <span aria-hidden="true">↓</span></a>
      </div>
      <video
        className={styles.factoryVideo}
        ref={video}
        src={load ? `${mediaRoot}-v1.mp4` : undefined}
        poster={`${mediaRoot}-poster-v1.jpg`}
        width="1280"
        height="720"
        autoPlay
        muted
        loop
        playsInline
        disablePictureInPicture
        disableRemotePlayback
        preload="none"
        aria-label="SIMULATED warehouse with six robot and CNC workcells"
        onLoadedMetadata={seekRequested}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onTimeUpdate={(event) => {
          const time = event.currentTarget.currentTime;
          setChapter(chapters.findLastIndex(([, start]) => time >= start));
        }}
      >
        <track kind="captions" src={`${mediaRoot}-captions-v1.vtt`} srcLang="en" label="English" />
      </video>
      <div className={styles.factoryControls}>
        <div className={styles.factoryChapters} role="group" aria-label="Factory replay chapters">
          {chapters.map(([label], index) => (
            <button
              type="button"
              key={label}
              aria-current={index === chapter ? "true" : undefined}
              onClick={() => showChapter(index)}
            >{label}</button>
          ))}
        </div>
        <div className={styles.filmTools} role="group" aria-label="Factory replay options">
          <button className={styles.factoryPause} type="button" onClick={togglePlayback}>
            {playing ? "Pause factory replay" : "Play factory replay"}
          </button>
          <button type="button" onClick={toggleCaptions} aria-pressed={captions}>Captions</button>
        </div>
      </div>
      <div className={styles.factoryFlow} aria-label="Proposed data path">
        <div><strong>Robot and CNC cells</strong><span>Load, vibration and joint state</span></div>
        <span aria-hidden="true">→</span>
        <div><strong>Cell edge NPUs</strong><span>Local feature windows</span></div>
        <span aria-hidden="true">→</span>
        <div><strong>SAGE sensor fusion</strong><span>Cross-cell comparison</span></div>
      </div>
      <p className={styles.factoryNote}>
        Illustrative machining and sensor flow, rendered on Vast RTX.{" "}
        <a className={styles.textLink} href="/research/#arm-morphology">Inspect the arm geometry search <span aria-hidden="true">↗</span></a>
      </p>
      {children}
    </section>
  );
}
