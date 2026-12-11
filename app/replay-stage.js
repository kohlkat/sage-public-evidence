"use client";

import { useEffect, useRef, useState } from "react";
import styles from "./exhibit.module.css";

function replay(version, title) {
  return {
    id: `replay-${version}`, title, renderer: "NVIDIA Isaac Sim",
    src: `/media/sage-simulation-replay-${version}.mp4`,
    poster: `/media/sage-simulation-replay-poster-${version}.jpg`,
    captions: `/media/sage-simulation-replay-captions-${version}.vtt`,
    record: `/media/sage-isaac-capture-manifest-${version}.json`,
  };
}

function distributed(version, detail) {
  return {
    id: `distributed-${version}`,
    title: `Distributed learning ${version}`,
    detail,
    renderer: version === "v3" ? "NVIDIA Isaac Sim" : "WebGL teaching render",
    src: `/media/sage-distributed-learning-${version}.mp4`,
    poster: `/media/sage-distributed-learning-poster-${version}.jpg`,
    captions: `/media/sage-distributed-learning-captions-${version}.vtt`,
    record: `/media/sage-distributed-learning-manifest-${version}.json`,
  };
}

const showcase = replay("v5", "CNC + robot teaching replay");
const distributedFilms = [
  distributed("v1", "40 cells · WebGL"),
  distributed("v2", "40 cells · WebGL shop view"),
  distributed("v3", "40 cells · Isaac Sim"),
];
const archive = replay("v4", "CNC + robot replay v4");

function PlayIcon() {
  return <svg aria-hidden="true" viewBox="0 0 20 20" fill="currentColor"><path d="m6 3 11 7-11 7z" /></svg>;
}

export function ReplayStage({ children }) {
  const [film, setFilm] = useState(showcase);
  const [playing, setPlaying] = useState(false);
  const [captions, setCaptions] = useState(false);
  const [failed, setFailed] = useState(false);
  const stageRef = useRef(null);
  const videoRef = useRef(null);

  useEffect(() => {
    const video = videoRef.current;
    setPlaying(!video.paused);
    setFailed(Boolean(video.error));
  }, [film]);

  function togglePlayback() {
    const video = videoRef.current;
    if (video.paused) video.play().catch(() => {});
    else video.pause();
  }

  function toggleCaptions() {
    const track = videoRef.current.textTracks[0];
    if (!track) return;
    track.mode = captions ? "disabled" : "showing";
    setCaptions(!captions);
  }

  function selectFilm(selection) {
    if (film === selection) {
      videoRef.current.currentTime = 0;
      videoRef.current.play().catch(() => {});
    } else {
      setPlaying(false);
      setCaptions(false);
      setFailed(false);
      setFilm(selection);
    }
    stageRef.current.focus({ preventScroll: true });
    stageRef.current.scrollIntoView();
  }

  return (
    <>
      <section className={styles.stage} ref={stageRef} id="simulation" tabIndex={-1} aria-label="Simulation replay">
        <video
          key={film.id}
          className={styles.video}
          data-film={film.id}
          ref={videoRef}
          autoPlay
          muted
          loop
          playsInline
          disablePictureInPicture
          disableRemotePlayback
          preload="metadata"
          poster={film.poster}
          aria-label={`SIMULATED ${film.title}`}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onError={() => setFailed(true)}
        >
          <source src={film.src} type="video/mp4" onError={() => setFailed(true)} />
          <track kind="captions" src={film.captions} srcLang="en" label="English" />
        </video>
        <div className={styles.shade} aria-hidden="true" />
        <div className={styles.stageContent}>
          <div className={styles.stageLabel}><span>SIMULATED</span> {film.renderer}</div>
          <div className={`${styles.stageBottom} ${captions ? styles.withCaptions : ""}`}>
            <div className={styles.stageTitle}>
              <h1>Compare before cutting</h1>
              <p>Simulation-backed machining decisions</p>
            </div>
            <div className={styles.filmInfo}>
              <p>{film.title}</p>
              <a href="#factory">Factory workflow <span aria-hidden="true">↓</span></a>
            </div>
          </div>
        </div>
      </section>
      {children}
      <section className={styles.filmstrip} id="films" aria-labelledby="films-heading">
        <div className={styles.sectionHeading}>
          <div>
            <p className={styles.kicker}>Reviewed captures · SIMULATED</p>
            <h2 id="films-heading">Simulation films</h2>
          </div>
          <div className={styles.filmTools} role="group" aria-label="Replay options">
            <button type="button" onClick={togglePlayback} disabled={failed}>{playing ? "Pause replay" : "Play replay"}</button>
            <button type="button" onClick={toggleCaptions} aria-pressed={captions}>Captions</button>
            <a href={film.src} download>Download MP4 <span aria-hidden="true">↓</span></a>
          </div>
        </div>
        <div className={styles.filmGrid}>
          {distributedFilms.map((clip) => (
            <button className={styles.tile} key={clip.id} type="button" onClick={() => selectFilm(clip)} aria-pressed={film === clip}>
              <span className={styles.tileImage}>
                <img src={clip.poster} alt="" width="1280" height="720" loading="lazy" />
                <span className={styles.tilePlay}><PlayIcon /></span>
              </span>
              <span className={styles.tileTitle}>{clip.title}</span>
              <span className={styles.tileDetail}>{clip.detail}</span>
            </button>
          ))}
        </div>
        <div className={styles.filmNotes}>
          <div className={styles.filmArchive}>
            <button type="button" onClick={() => selectFilm(showcase)}>Teaching replay v5 <span aria-hidden="true">↗</span></button>
            <button type="button" onClick={() => selectFilm(archive)}>Replay v4 <span aria-hidden="true">↗</span></button>
            <a href={film.record} download>Capture record <span aria-hidden="true">↓</span></a>
            <a href="/distributed/">Distributed studies <span aria-hidden="true">↗</span></a>
          </div>
          <p>Backdrop <a href="https://commons.wikimedia.org/wiki/File:360-degree_Panorama_of_Machine_Shop_at_NOIRLab_(360Pano_Machine_room_2-CC).jpg">NOIRLab/NSF/AURA/T. Slovinský</a> · <a href="https://creativecommons.org/licenses/by/4.0/" rel="license">CC BY 4.0</a></p>
        </div>
      </section>
    </>
  );
}
