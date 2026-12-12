"use client";

import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { FactoryFusion, useFilmFrame } from "./factory-fusion";
import { CellLoadStudy } from "./cell-load-study";
import { FactoryReplayContext, PartReadout } from "./factory-replay";
import styles from "./exhibit.module.css";

type Chapter = readonly [start: number, label: string];
type Film = {
  id: string;
  title: string;
  renderer: string;
  src: string;
  poster: string;
  captions: string;
  record: string;
  detail?: string;
  heading?: string;
  chapters?: readonly Chapter[];
  evidence?: readonly [href: string, label: string];
};

function replay(version: string, title: string): Film {
  return {
    id: `replay-${version}`, title, renderer: "NVIDIA Isaac Sim",
    src: `/media/sage-simulation-replay-${version}.mp4`,
    poster: `/media/sage-simulation-replay-poster-${version}.jpg`,
    captions: `/media/sage-simulation-replay-captions-${version}.vtt`,
    record: `/media/sage-isaac-capture-manifest-${version}.json`,
  };
}

function distributed(version: string, detail: string): Film {
  return {
    id: `distributed-${version}`,
    title: `Distributed learning ${version}`,
    heading: "Fleet learning studies",
    detail,
    renderer: version === "v3" ? "NVIDIA Isaac Sim" : "WebGL teaching render",
    src: `/media/sage-distributed-learning-${version}.mp4`,
    poster: `/media/sage-distributed-learning-poster-${version}.jpg`,
    captions: `/media/sage-distributed-learning-captions-${version}.vtt`,
    record: `/media/sage-distributed-learning-manifest-${version}.json`,
  };
}

const showcase: Film = {
  ...replay("v5", "CNC and robot teaching replay"),
  chapters: [[0, "CNC circle"], [20, "CNC rectangle"], [40, "CNC slot"], [60, "Robot circle"], [80, "Robot rectangle"], [100, "Robot slot"]],
  evidence: ["#adaptation", "Follow the sensor signal"],
};
const warehouseOverview: Film = {
  id: "warehouse-overview", title: "Proposed learning factory", renderer: "Proposed factory · RTX",
  heading: "Six cells, one line",
  src: "/media/sage-warehouse-fleet-v1.mp4",
  poster: "/media/sage-warehouse-fleet-poster-v1.jpg",
  captions: "/media/sage-warehouse-fleet-captions-v1.vtt",
  record: "/media/sage-warehouse-fleet-manifest-v1.json",
  chapters: [[0, "Warehouse"], [3.8, "Machining"], [7.9, "Tool change"], [13.4, "Conveyor handoff"], [18.3, "Arm cutaway"], [23, "Edge-to-fusion"]],
  evidence: ["#factory", "Trace the sensor path"],
};
const warehouseOriginal: Film = {
  id: "warehouse-original", title: "Cell 02 part cycle", renderer: "ABB IRB 7600 · RTX",
  heading: "Follow one part",
  src: "/media/sage-warehouse-part-cycle-v2.mp4",
  poster: "/media/sage-warehouse-part-cycle-poster-v2.jpg",
  captions: "/media/sage-warehouse-part-cycle-captions-v2.vtt",
  record: "/media/sage-warehouse-part-cycle-manifest-v2.json",
  chapters: [[0, "Machining"], [11, "Tool exchange"], [14, "Inspection"], [16, "Pickup"], [19, "Conveyor"]],
  evidence: ["#factory-fusion", "Trace the fleet signals"],
};
const warehouse: Film = {
  ...warehouseOriginal,
  id: "warehouse", title: "Six-cell factory", heading: "Six cells. One line.",
  src: "/media/sage-warehouse-fusion-v3.mp4",
  poster: "/media/sage-warehouse-fusion-poster-v3.jpg",
  captions: "/media/sage-warehouse-fusion-captions-v3.vtt",
  record: "/media/sage-warehouse-fusion-manifest-v3.json",
  evidence: ["#cell-load-study", "Follow a cut into the arm"],
};
const arm: Film = {
  id: "arm", title: "Fixed-pose topology search", renderer: "RTX capture",
  heading: "Structure follows load",
  src: "/media/sage-whole-arm-gpu-replay-v1.mp4",
  poster: "/media/sage-whole-arm-gpu-poster-v1.jpg",
  captions: "/media/sage-whole-arm-gpu-descriptions-v1.vtt",
  record: "/media/sage-whole-arm-gpu-capture-v1.json",
  chapters: [[0, "Whole arm"], [6, "Shoulder"], [10, "Elbow"], [14, "Wrist"], [18, "Final mesh"]],
  evidence: ["/research/#arm-joint-search", "Inspect joint designs"],
};
const sequence = [[showcase, "Cutting"], [warehouse, "Factory"], [arm, "Arm design"]] as const;
const distributedFilms = [
  distributed("v1", "40 cells · WebGL"),
  distributed("v2", "40 cells · WebGL shop view"),
  distributed("v3", "40 cells · Isaac Sim"),
];
const archive = replay("v4", "CNC + robot replay v4");

function PlayIcon() {
  return <svg aria-hidden="true" viewBox="0 0 20 20" fill="currentColor"><path d="m6 3 11 7-11 7z" /></svg>;
}

function FactoryLoadStudy({ video, fallback }: { video: RefObject<HTMLVideoElement | null>; fallback: number }) {
  const frame = useFilmFrame(video, fallback, 24, 576);
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (location.hash !== "#cell-load-study" || !host.current) return;
    const observer = new MutationObserver(scrollToStudy);
    function scrollToStudy() {
      const section = host.current?.querySelector("#cell-load-study");
      if (section && location.hash === "#cell-load-study") {
        section.scrollIntoView({ block: "start" });
        observer.disconnect();
      }
    }
    observer.observe(host.current, { childList: true, subtree: true });
    scrollToStudy();
    return () => observer.disconnect();
  }, []);
  function inspect(target: number) {
    const player = video.current;
    if (!player) return;
    player.pause();
    player.currentTime = (target + 0.25) / 24;
  }
  return <div ref={host}><CellLoadStudy frame={frame} onSeek={inspect} /></div>;
}

export function ReplayStage({ children }: { children?: ReactNode }) {
  const [film, setFilm] = useState(showcase);
  const [chapter, setChapter] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [captions, setCaptions] = useState(false);
  const [failed, setFailed] = useState(false);
  const [factoryFrame, setFactoryFrame] = useState(0);
  const stageRef = useRef<HTMLElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const detail = film.chapters?.[chapter]?.[1] ?? film.title;
  const evidence = film.evidence ?? ["/distributed/", "Open the evidence"];
  const followsFactory = film === warehouse || film === warehouseOriginal;

  useEffect(() => {
    const selected = new URLSearchParams(window.location.search).get("film");
    if (selected === "factory") setFilm(warehouse);
    if (selected === "factory-original") setFilm(warehouseOriginal);
  }, []);

  function togglePlayback() {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) video.play().catch(() => {});
    else video.pause();
  }

  function toggleCaptions() {
    const track = videoRef.current?.textTracks[0];
    if (!track) return;
    track.mode = captions ? "disabled" : "showing";
    setCaptions(!captions);
  }

  function seek(time: number) {
    const player = videoRef.current;
    if (!player) return;
    player.currentTime = time;
    if (followsFactory) setFactoryFrame(Math.floor(time * 24));
    player.play().catch(() => {});
  }

  function selectFilm(selection: Film) {
    setChapter(0);
    setFactoryFrame(0);
    if (film === selection) {
      seek(0);
    } else {
      setPlaying(false);
      setCaptions(false);
      setFailed(false);
      setFilm(selection);
    }
    stageRef.current?.focus({ preventScroll: true });
    stageRef.current?.scrollIntoView({ block: "start", behavior: "instant" });
  }

  return (
    <>
      <section className={styles.stage} ref={stageRef} id="simulation" data-wide={film.id !== showcase.id || undefined} tabIndex={-1} aria-label="Simulation replay">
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
          onTimeUpdate={(event) => {
            const time = event.currentTarget.currentTime;
            if (film.chapters) setChapter(Math.max(0, film.chapters.findLastIndex(([start]) => time >= start)));
            if (followsFactory) setFactoryFrame(Math.min(575, Math.floor(time * 24)));
          }}
        >
          <source src={film.src} type="video/mp4" onError={() => setFailed(true)} />
          <track kind="captions" src={film.captions} srcLang="en" label="English" />
        </video>
        <div className={styles.shade} aria-hidden="true" />
        <div className={styles.stageContent}>
          <div className={styles.stageLabel}><span>SIMULATED</span> {film.renderer}</div>
          <div className={`${styles.stageBottom} ${captions ? styles.withCaptions : ""}`}>
            <div className={styles.stageTitle}>
              <h1>{film.heading ?? "Compare before cutting"}</h1>
            </div>
            <div className={styles.filmInfo}>
              <p>{detail}</p>
              <a href={evidence[0]}>{evidence[1]} <span aria-hidden="true">↗</span></a>
            </div>
          </div>
        </div>
      </section>
      <div className={styles.replayDock}>
        <div className={styles.replaySequence} role="group" aria-label="Simulation records">
          {sequence.map(([record, label]) => (
            <button key={record.id} data-record={record.id} type="button" aria-pressed={film === record} onClick={() => selectFilm(record)}>{label}</button>
          ))}
        </div>
        <div className={styles.replayTimeline}>
          <div className={styles.factoryChapters} role="group" aria-label="Replay chapters">
            {film.chapters?.map(([time, label], index) => (
              <button key={time} type="button" aria-current={index === chapter ? "true" : undefined} onClick={() => seek(time)}>{label}</button>
            ))}
          </div>
          <div className={styles.filmTools} role="group" aria-label="Replay options">
            <button type="button" onClick={togglePlayback} disabled={failed}>{playing ? "Pause replay" : "Play replay"}</button>
            <button type="button" onClick={toggleCaptions} aria-pressed={captions}>Captions</button>
          </div>
        </div>
        {film === warehouse && <>
          <FactoryLoadStudy video={videoRef} fallback={factoryFrame} />
          <details className={styles.fleetDetails}>
            <summary>Film signal routes and forecast benchmark</summary>
            <FactoryFusion video={videoRef} frame={factoryFrame} />
          </details>
        </>}
        {film === warehouseOriginal && <FactoryFusion video={videoRef} frame={factoryFrame} />}
        {followsFactory && <PartReadout frame={factoryFrame} />}
      </div>
      <section className={styles.filmstrip} id="films" aria-labelledby="films-heading">
        <div className={styles.sectionHeading}>
          <h2 id="films-heading">Distributed learning films</h2>
          <a className={styles.textLink} href={film.src} download>Download current replay <span aria-hidden="true">↓</span></a>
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
            <button type="button" onClick={() => selectFilm(warehouseOriginal)}>Original ABB replay <span aria-hidden="true">↗</span></button>
            <button type="button" onClick={() => selectFilm(warehouseOverview)}>Warehouse overview <span aria-hidden="true">↗</span></button>
            <a href={film.record} download>Capture record <span aria-hidden="true">↓</span></a>
            <a href="/distributed/">Distributed studies <span aria-hidden="true">↗</span></a>
          </div>
          <p>Separate simulated records. Shop backdrop <a href="https://commons.wikimedia.org/wiki/File:360-degree_Panorama_of_Machine_Shop_at_NOIRLab_(360Pano_Machine_room_2-CC).jpg">NOIRLab/NSF/AURA/T. Slovinský</a> · <a href="https://creativecommons.org/licenses/by/4.0/" rel="license">CC BY 4.0</a></p>
        </div>
      </section>
      <FactoryReplayContext.Provider value={{ frame: followsFactory ? factoryFrame : null, open: () => selectFilm(warehouse) }}>
        {children}
      </FactoryReplayContext.Provider>
    </>
  );
}
