"use client";

import { useEffect, useRef, useState, type ReactNode, type RefObject, type MouseEvent } from "react";
import { FactoryFusion, useFilmFrame } from "./factory-fusion";
import { FactorySignalField } from "./factory-signal-field";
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
  heading: "CNC and robot machining",
  evidence: ["/?film=factory&frame=223#cell-signal-field", "Trace Cell 04’s cut"],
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
  evidence: ["#cell-signal-field", "Follow the cutting signals"],
};
const arm: Film = {
  id: "arm", title: "Fixed-pose topology search", renderer: "RTX capture",
  heading: "Structure follows load",
  src: "/media/sage-whole-arm-gpu-replay-v1.mp4",
  poster: "/media/sage-whole-arm-gpu-poster-v1.jpg",
  captions: "/media/sage-whole-arm-gpu-descriptions-v1.vtt",
  record: "/media/sage-whole-arm-gpu-capture-v1.json",
  chapters: [[0, "Whole arm"], [6, "Shoulder"], [10, "Elbow"], [14, "Wrist"], [18, "Final mesh"]],
  evidence: ["/?film=factory#cell-load-study", "Inspect the fixed-pose search"],
};
const distributedFilms = [
  distributed("v1", "40 cells · WebGL"),
  distributed("v2", "40 cells · WebGL shop view"),
  distributed("v3", "40 cells · Isaac Sim"),
];
const archive = replay("v4", "CNC + robot replay v4");

const featured = [
  [showcase, "Machining replay"], [warehouse, "Six-cell factory"], [arm, "Arm design"],
  ...distributedFilms.map((film, index) => [film, `Distributed v${index + 1}`] as const),
] as const;
const films = [showcase, warehouse, arm, ...distributedFilms, archive, warehouseOriginal, warehouseOverview];
const studio = [
  ["films", "Films", "#simulation"],
  ["signals", "Fleet signals", "#cell-signal-field"],
  ["arm", "Arm search", "#cell-load-study"],
  ["adaptation", "Cutter & feed", "#adaptation"],
] as const;
const scenes: Record<string, string> = {
  "cell-signal-field": "signals", "cell-load-study": "arm", "factory-fusion": "fusion",
  "factory": "benchmarks", "cut-cycle": "benchmarks", "fleet-transfer": "benchmarks",
  "adaptation": "adaptation", "morphology": "adaptation", "plan-comparison": "adaptation",
  "downloads": "downloads",
};

function filmUrl(film: Film, anchor = "simulation") {
  const slug = film === warehouse ? "factory" : film === warehouseOriginal ? "factory-original" : film.id;
  return film === showcase ? `/#${anchor}` : `/?film=${slug}#${anchor}`;
}

function readLocation(url: URL) {
  const anchor = url.hash.slice(1);
  const scene = Object.hasOwn(scenes, anchor) ? scenes[anchor] : "films";
  const slug = url.searchParams.get("film");
  let film = slug === "factory" ? warehouse : slug === "factory-original" ? warehouseOriginal : films.find(item => item.id === slug) ?? showcase;
  if (scene === "arm" || scene === "signals" || (scene === "fusion" && film !== warehouseOriginal)) film = warehouse;
  const requested = url.searchParams.get("frame") ?? "";
  const frame = film === warehouse && /^\d{1,3}$/.test(requested) && Number(requested) < 576 ? Number(requested) : null;
  const key = url.searchParams.get("packet") ?? "";
  const packet = frame !== null && /^[1-6]:\d{1,3}$/.test(key) ? key : null;
  const grid: 12 | 16 = url.searchParams.get("grid") === "16" ? 16 : 12;
  return { anchor, scene, film, frame, packet, grid };
}

function FactoryStudy({ video, fallback, scene, packet, grid, onGridChange, onSeek }: {
  video: RefObject<HTMLVideoElement | null>; fallback: number; scene: string; packet: string | null; grid: 12 | 16;
  onGridChange: (grid: 12 | 16) => void; onSeek: (frame: number, packetId?: string) => void;
}) {
  const frame = useFilmFrame(video, fallback, 24, 576);
  return scene === "arm" ? <CellLoadStudy frame={frame} grid={grid} onGridChange={onGridChange} packetId={packet} onSeek={onSeek} /> : <FactorySignalField frame={frame} packetId={packet} onSeek={onSeek} />;
}

export function ReplayStage({ benchmarks, adaptation, downloads }: { benchmarks: ReactNode; adaptation: ReactNode; downloads: ReactNode }) {
  const [route, setRoute] = useState({ anchor: "", scene: "films", film: showcase, frame: null as number | null, packet: null as string | null, grid: 12 as 12 | 16 });
  const { film, scene } = route;
  const [chapter, setChapter] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [captions, setCaptions] = useState(false);
  const [failed, setFailed] = useState(false);
  const [factoryFrame, setFactoryFrame] = useState(0);
  const videoRef = useRef<HTMLVideoElement>(null);
  const headingRef = useRef<HTMLElement>(null);
  const detail = film.chapters?.[chapter]?.[1] ?? film.title;
  const evidence = film.evidence ?? ["/distributed/", "Open distributed studies"];
  const followsFactory = film === warehouse || film === warehouseOriginal;
  const compact = scene === "signals" || scene === "arm" || scene === "fusion" || (scene === "benchmarks" && followsFactory);
  const visibleFilm = scene === "films" || compact;
  const navFilm = followsFactory ? film : warehouse;
  const heldFrame = route.frame ?? (!playing && compact ? factoryFrame : null);
  const held = followsFactory && heldFrame !== null ? `&frame=${heldFrame}` : "";
  const receipt = held && route.packet ? `&packet=${encodeURIComponent(route.packet)}` : "";
  const gridParam = route.grid === 16 ? "&grid=16" : "";
  const factoryHref = (anchor: string) => `/?film=factory${held}${receipt}${gridParam}#${anchor}`;
  const fullFilmHref = film === warehouse ? factoryHref("simulation") : filmUrl(film);

  useEffect(() => {
    const sync = () => setRoute(readLocation(new URL(location.href)));
    sync();
    window.addEventListener("popstate", sync);
    window.addEventListener("hashchange", sync);
    return () => {
      window.removeEventListener("popstate", sync);
      window.removeEventListener("hashchange", sync);
    };
  }, []);

  useEffect(() => {
    setChapter(0);
    setFactoryFrame(0);
    setFailed(false);
    setCaptions(false);
    setPlaying(videoRef.current ? !videoRef.current.paused : false);
  }, [film]);

  // The same video element stays visible in the factory instruments. A change
  // of instrument retains an inspected frame and the visitor's playback state.
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (!visibleFilm) { video.pause(); return; }
    if (route.frame !== null) {
      const target = route.frame;
      const hold = () => { video.pause(); setPlaying(false); video.currentTime = (target + 0.25) / 24; setFactoryFrame(target); };
      if (video.readyState >= 1) hold();
      else video.addEventListener("loadedmetadata", hold, { once: true });
      return () => video.removeEventListener("loadedmetadata", hold);
    }
    video.play().catch(() => {});
  }, [film, visibleFilm, route.frame]);

  useEffect(() => {
    const id = route.anchor;
    // The studio stations start below the same navigation. Preserve old
    // deep links to specific controls inside the two historical experiments.
    const subtarget = ["films", "fleet-transfer", "cut-cycle", "plan-comparison", "morphology"].includes(id);
    const node = subtarget ? document.getElementById(id) : null;
    if (node) {
      const details = node.closest("details");
      if (details) details.open = true;
      node.scrollIntoView({ block: "start", behavior: "instant" });
    } else if (id || window.scrollY < 100) {
      window.scrollTo({ top: 0, behavior: "instant" });
    }
  }, [route.anchor, film]);

  function open(href: string, focus = true) {
    const url = new URL(href, location.href);
    if (url.href !== location.href) history.pushState(null, "", url);
    const next = readLocation(url);
    setRoute(next);
    if (focus) headingRef.current?.focus({ preventScroll: true });
  }
  function visit(event: MouseEvent<HTMLAnchorElement>) {
    if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.defaultPrevented) return;
    const url = new URL(event.currentTarget.href);
    if (url.origin !== location.origin || url.pathname !== "/") return;
    event.preventDefault();
    open(url.href);
  }
  function changeGrid(grid: 12 | 16) {
    const url = new URL(location.href);
    if (grid === 16) url.searchParams.set("grid", "16");
    else url.searchParams.delete("grid");
    open(url.href, false);
  }
  function inspect(frame: number, packetId?: string) {
    const video = videoRef.current;
    if (!video) return;
    video.pause();
    video.currentTime = (frame + 0.25) / 24;
    setFactoryFrame(frame);
    const url = new URL(location.href);
    url.searchParams.set("film", "factory");
    url.searchParams.set("frame", String(frame));
    if (packetId) url.searchParams.set("packet", packetId);
    else url.searchParams.delete("packet");
    history.replaceState(null, "", url);
    setRoute(readLocation(url));
  }
  function releaseHold() {
    const url = new URL(location.href);
    if (!url.searchParams.has("frame")) return;
    url.searchParams.delete("frame");
    url.searchParams.delete("packet");
    history.replaceState(null, "", url);
    setRoute(readLocation(url));
  }
  function togglePlayback() {
    const video = videoRef.current;
    if (!video) return;
    if (!video.paused) {
      if (compact && film === warehouse) inspect(Math.min(575, Math.floor(video.currentTime * 24)));
      else video.pause();
      return;
    }
    releaseHold();
    video.play().catch(() => {});
  }
  function toggleCaptions() {
    const track = videoRef.current?.textTracks[0];
    if (track) { track.mode = captions ? "disabled" : "showing"; setCaptions(!captions); }
  }
  function seek(time: number) {
    const player = videoRef.current;
    if (player) { releaseHold(); player.currentTime = time; player.play().catch(() => {}); }
  }
  const activeStation = scene === "fusion" || scene === "benchmarks" ? "signals" : scene;
  const stationHref = (id: string, hash: string) => id === "films" ? fullFilmHref : id === "signals" || id === "arm" ? factoryHref(hash.slice(1)) : "/#adaptation";
  return <>
    <nav ref={headingRef} tabIndex={-1} aria-label="Simulation studies" className={styles.stations}>
      {studio.map(([id, label, hash]) => <a key={id} href={stationHref(id, hash)} onClick={visit} aria-current={activeStation === id ? "page" : undefined}>{label}</a>)}
    </nav>
    <div className={styles.frameLayout} data-scene={scene}>
    <section className={compact ? styles.reference : styles.stage} hidden={!visibleFilm}
      id="simulation" data-wide={film !== showcase || undefined} aria-label="Simulation replay">
      <video key={film.id} className={styles.video} data-film={film.id} ref={videoRef}
        autoPlay={visibleFilm && route.frame === null} muted loop playsInline disablePictureInPicture disableRemotePlayback
        preload="metadata" poster={film.poster} aria-label={`SIMULATED ${film.title}`}
        onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onError={() => setFailed(true)}
        onTimeUpdate={event => {
          const time = event.currentTarget.currentTime;
          if (film.chapters) setChapter(Math.max(0, film.chapters.findLastIndex(([start]) => time >= start)));
          if (followsFactory) setFactoryFrame(Math.min(575, Math.floor(time * 24)));
        }}>
        <source src={film.src} type="video/mp4" onError={() => setFailed(true)} />
        <track kind="captions" src={film.captions} srcLang="en" label="English" />
      </video>
      {compact ? <><div className={styles.referenceInfo}>
        <div><a href={fullFilmHref} onClick={visit}>Factory film ↗</a><h1>{detail}</h1></div>
        <span>Frame <b>{String(factoryFrame).padStart(3, "0")}</b> / 575</span>
        <button type="button" onClick={togglePlayback} disabled={failed}>{playing ? "Pause" : "Play"}</button>
      </div>
      {scene === "signals" && <div className={styles.referencePart}><PartReadout frame={factoryFrame} showArrivals={false} /></div>}
      </> : <>
        <div className={styles.shade} aria-hidden="true" />
        <div className={styles.stageContent}>
          <div className={styles.stageLabel}><span>SIMULATED</span>{film.renderer}</div>
          <div className={`${styles.stageBottom} ${captions ? styles.withCaptions : ""}`}>
            <div className={styles.stageTitle}><p>{detail}</p><h1>{film.heading ?? film.title}</h1></div>
            <a className={styles.stageLink} href={evidence[0]} onClick={visit}>{evidence[1]} <span aria-hidden="true">↗</span></a>
          </div>
        </div>
      </>}
    </section>
    <section hidden={scene !== "films"} id="films" className={styles.filmShelf} aria-label="Simulation records">
      <div className={styles.contactStrip}>
        {featured.map(([record, title]) => <a key={record.id} data-record={record.id} href={filmUrl(record)} onClick={visit}
          aria-current={film === record ? "true" : undefined} className={styles.filmPrint}>
          <img src={record.poster} alt="" width="160" height="90" /><span>{title}</span>
        </a>)}
      </div>
      <div className={styles.replayTimeline}>
        <div className={styles.factoryChapters} role="group" aria-label="Replay chapters">
          {film.chapters?.map(([time, label], index) => <button key={time} type="button" aria-current={index === chapter ? "true" : undefined} onClick={() => seek(time)}>{label}</button>)}
        </div>
        <div className={styles.filmTools} role="group" aria-label="Replay options">
          <button type="button" onClick={togglePlayback} disabled={failed}>{playing ? "Pause replay" : "Play replay"}</button>
          <button type="button" onClick={toggleCaptions} aria-pressed={captions}>Captions</button>
        </div>
      </div>
      {followsFactory && scene === "films" && <PartReadout frame={factoryFrame} />}
      <details className={styles.archive}>
        <summary>Film archive and capture records</summary>
        <div className={styles.filmArchive}>
          {([ [archive, "Replay v4"], [warehouseOriginal, "Original ABB replay"], [warehouseOverview, "Warehouse overview"] ] as const).map(([record, label]) =>
            <a key={record.id} href={filmUrl(record)} onClick={visit}>{label}</a>)}
          <a href={film.src} download>Current film ↓</a><a href={film.record} download>Capture record ↓</a><a href="/distributed/">Distributed studies ↗</a>
        </div>
        <p>Shop panorama by <a href="https://commons.wikimedia.org/wiki/File:360-degree_Panorama_of_Machine_Shop_at_NOIRLab_(360Pano_Machine_room_2-CC).jpg">NOIRLab/NSF/AURA/T. Slovinský</a> · <a href="https://creativecommons.org/licenses/by/4.0/" rel="license">CC BY 4.0</a></p>
      </details>
    </section>
    {(scene === "signals" || scene === "arm") && <div className={styles.studyPane}>
      <FactoryStudy video={videoRef} fallback={factoryFrame} scene={scene} packet={route.packet} grid={route.grid} onGridChange={changeGrid} onSeek={inspect} />
      <nav className={styles.continueStudy} aria-label="Related factory studies">
        {scene === "signals" ? <a href={factoryHref("cell-load-study")} onClick={visit}>Inspect arm at this frame ↗</a> : <a href={factoryHref("cell-signal-field")} onClick={visit}>See signals at this frame ↗</a>}
        <a href={filmUrl(navFilm, "factory-fusion")} onClick={visit}>Edge-to-fleet benchmark ↗</a>
        <a href={filmUrl(navFilm, "cut-cycle")} onClick={visit}>Machining cycle ↗</a>
      </nav>
    </div>}
    {scene === "fusion" && <div className={styles.studyPane}><FactoryFusion video={videoRef} frame={factoryFrame} /></div>}
    <div hidden={scene !== "benchmarks"}>
      <FactoryReplayContext.Provider value={{ frame: followsFactory ? factoryFrame : null, open: () => open(filmUrl(warehouse)) }}>
        {benchmarks}
      </FactoryReplayContext.Provider>
    </div>
    <div hidden={scene !== "adaptation"}>{adaptation}</div>
    <div hidden={scene !== "downloads"}>{downloads}</div>
    </div>
  </>;
}
