"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject, type MouseEvent } from "react";
import { FactoryFusion, useFilmFrame } from "./factory-fusion";
import { FactorySignalField } from "./factory-signal-field";
import { PairedFactoryTrial } from "./paired-factory-trial";
import { CellLoadStudy } from "./cell-load-study";
import { FactoryReplayContext, PartReadout } from "./factory-replay";
import latenterra from "../public/data/sage-public-latenterra-warehouse-cutting-v1.json";
import styles from "./exhibit.module.css";

const LiveFactory = dynamic(() => import("./live-factory").then(module => module.LiveFactory), {
  loading: () => <p className={styles.liveLoading} role="status">Opening live factory…</p>,
});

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

function distributed(version: string, title: string, detail: string): Film {
  return {
    id: `distributed-${version}`,
    title,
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
};
const warehouseOverview: Film = {
  id: "warehouse-overview", title: "Proposed learning factory", renderer: "Proposed factory · RTX",
  heading: "Six cells, one line",
  src: "/media/sage-warehouse-fleet-v1.mp4",
  poster: "/media/sage-warehouse-fleet-poster-v1.jpg",
  captions: "/media/sage-warehouse-fleet-captions-v1.vtt",
  record: "/media/sage-warehouse-fleet-manifest-v1.json",
  chapters: [[0, "Warehouse"], [3.8, "Machining"], [7.9, "Tool change"], [13.4, "Conveyor handoff"], [18.3, "Arm cutaway"], [23, "Edge-to-fusion"]],
};
const warehouseOriginal: Film = {
  id: "warehouse-original", title: "Cell 02 part cycle", renderer: "ABB IRB 7600 · RTX",
  heading: "Follow one part",
  src: "/media/sage-warehouse-part-cycle-v2.mp4",
  poster: "/media/sage-warehouse-part-cycle-poster-v2.jpg",
  captions: "/media/sage-warehouse-part-cycle-captions-v2.vtt",
  record: "/media/sage-warehouse-part-cycle-manifest-v2.json",
  chapters: [[0, "Machining"], [11, "Tool exchange"], [14, "Inspection"], [16, "Pickup"], [19, "Conveyor"]],
};
const warehouse: Film = {
  ...warehouseOriginal,
  id: "warehouse", title: "Six-cell factory", heading: "Six cells. One line.",
  src: "/media/sage-warehouse-fusion-v3.mp4",
  poster: "/media/sage-warehouse-fusion-poster-v3.jpg",
  captions: "/media/sage-warehouse-fusion-captions-v3.vtt",
  record: "/media/sage-warehouse-fusion-manifest-v3.json",
};
const latenterraChapters: readonly Chapter[] = [
  [0, "Approach cell A"], [25 / 18, "Cut cell A"], [50 / 18, "Inspect"],
  [75 / 18, "Retract and tool change"], [100 / 18, "Transfer to cell B"],
  [125 / 18, "Cut cell B"], [150 / 18, "Inspect and place"],
];
const latenterraTelemetry: Film = {
  id: "latenterra-telemetry", title: "Latenterra full telemetry composite", renderer: "NVIDIA Isaac Sim 6.3.0",
  heading: "Latenterra warehouse telemetry",
  detail: "1440p · 175 steps · SIMULATED",
  src: "/media/sage-latenterra-warehouse-full-telemetry-uhd-v1.mp4",
  poster: "/media/sage-latenterra-warehouse-preview-uhd-v1.png",
  captions: "/media/sage-latenterra-warehouse-full-telemetry-captions-v1.vtt",
  record: "/media/sage-latenterra-warehouse-full-telemetry-manifest-v1.json",
  chapters: latenterraChapters,
};
const latenterraOverview: Film = {
  id: "latenterra-overview", title: "Latenterra 4K warehouse overview", renderer: "NVIDIA Isaac Sim 6.3.0",
  heading: "Six-cell warehouse bay",
  detail: "4K UHD · ABB IRB 7600 · SIMULATED",
  src: "/media/sage-latenterra-warehouse-overview-uhd-v1.mp4",
  poster: "/media/sage-latenterra-warehouse-overview-poster-v1.jpg",
  captions: "/media/sage-latenterra-warehouse-overview-captions-v1.vtt",
  record: "/media/sage-latenterra-warehouse-overview-manifest-v1.json",
  chapters: latenterraChapters,
};
const latenterraWrist: Film = {
  id: "latenterra-wrist", title: "Latenterra 4K offset wrist camera", renderer: "NVIDIA Isaac Sim 6.3.0",
  heading: "Offset wrist RGB camera",
  detail: "4K UHD · Cell 02 · SIMULATED",
  src: "/media/sage-latenterra-warehouse-wrist-cam-uhd-v1.mp4",
  poster: "/media/sage-latenterra-warehouse-wrist-poster-v1.jpg",
  captions: "/media/sage-latenterra-warehouse-wrist-captions-v1.vtt",
  record: "/media/sage-latenterra-warehouse-wrist-manifest-v1.json",
  chapters: latenterraChapters,
};
const arm: Film = {
  id: "arm", title: "Fixed-pose topology search", renderer: "RTX capture",
  heading: "Structure follows load",
  src: "/media/sage-whole-arm-gpu-replay-v1.mp4",
  poster: "/media/sage-whole-arm-gpu-poster-v1.jpg",
  captions: "/media/sage-whole-arm-gpu-descriptions-v1.vtt",
  record: "/media/sage-whole-arm-gpu-capture-v1.json",
  chapters: [[0, "Whole arm"], [6, "Shoulder"], [10, "Elbow"], [14, "Wrist"], [18, "Final mesh"]],
};
const distributedFilms = [
  distributed("v1", "Distributed v1 · Packet flow", "40 cells · WebGL"),
  distributed("v2", "Distributed v2 · Shop floor", "40 cells · WebGL shop view"),
  distributed("v3", "Distributed v3 · Isaac Sim factory", "40 cells · Isaac Sim"),
];
const archive = replay("v4", "CNC + robot replay v4");

const films = [showcase, warehouse, arm, ...distributedFilms, archive, warehouseOriginal, warehouseOverview, latenterraTelemetry, latenterraOverview, latenterraWrist];
const latenterraFilmIds = new Set([latenterraTelemetry.id, latenterraOverview.id, latenterraWrist.id]);
const latenterraRecord = "/data/sage-public-latenterra-warehouse-cutting-v1.json";
const studyViews = [
  ["live", "Live line", "live-factory"],
  ["live", "Live arm", "live-arm"],
  ["trial", "RTX trial", "paired-factory-trial"],
  ["signals", "Cut signals", "cell-signal-field"],
  ["arm", "Recorded arm", "cell-load-study"],
] as const;
const liveHref = "/?film=factory#live-factory";
const trialHref = "/?film=factory#paired-factory-trial";
const trialRecord = "/records/sage-paired-factory-v1.json";

function subscribeToMotion(update: () => void) {
  const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
  preference.addEventListener("change", update);
  return () => preference.removeEventListener("change", update);
}

function clock(seconds: number) {
  const elapsed = Number.isFinite(seconds) ? Math.floor(seconds) : 0;
  return String(Math.floor(elapsed / 60)).padStart(2, "0") + ":" + String(elapsed % 60).padStart(2, "0");
}

const scenes: Record<string, string> = {
  "live-factory": "live", "live-arm": "live", "paired-factory-trial": "trial",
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
  if (studyViews.some(([id]) => id === scene) || (scene === "fusion" && film !== warehouseOriginal)) film = warehouse;
  const requested = url.searchParams.get("frame") ?? "";
  const recordedClock = scene !== "live" && scene !== "trial" && film === warehouse;
  const frame = recordedClock && /^\d{1,3}$/.test(requested) && Number(requested) < 576 ? Number(requested) : null;
  const key = url.searchParams.get("packet") ?? "";
  const packet = frame !== null && /^[1-6]:\d{1,3}$/.test(key) ? key : null;
  const grid: 12 | 16 = recordedClock && url.searchParams.get("grid") === "16" ? 16 : 12;
  return { anchor, scene, film, frame, packet, grid };
}

function FactoryStudy({ video, fallback, scene, packet, grid, onGridChange, onSeek }: {
  video: RefObject<HTMLVideoElement | null>; fallback: number; scene: string; packet: string | null; grid: 12 | 16;
  onGridChange: (grid: 12 | 16) => void; onSeek: (frame: number, packetId?: string) => void;
}) {
  const frame = useFilmFrame(video, fallback, 24, 576);
  return scene === "arm" ? <CellLoadStudy frame={frame} grid={grid} onGridChange={onGridChange} packetId={packet} onSeek={onSeek} /> : <FactorySignalField frame={frame} packetId={packet} onSeek={onSeek} />;
}

type PairedFinding = { seeds: number; shared: string; independent: string; device: string };

export function ReplayStage({ benchmarks, adaptation, paired }: { benchmarks: ReactNode; adaptation: ReactNode; paired: PairedFinding }) {
  const [route, setRoute] = useState({ anchor: "", scene: "films", film: showcase, frame: null as number | null, packet: null as string | null, grid: 12 as 12 | 16 });
  const { film, scene } = route;
  const [chapter, setChapter] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [captions, setCaptions] = useState(false);
  const [failed, setFailed] = useState(false);
  const [factoryFrame, setFactoryFrame] = useState(0);
  const videoRef = useRef<HTMLVideoElement>(null);
  const headingRef = useRef<HTMLDivElement>(null);
  const libraryRef = useRef<HTMLDetailsElement>(null);
  const lastFullFilm = useRef<Film>(showcase);
  const explicitPlayback = useRef<boolean | null>(null);
  const moveFocus = useRef(false);
  const [clockTime, setClockTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const reducedMotion = useSyncExternalStore(subscribeToMotion, () => window.matchMedia("(prefers-reduced-motion: reduce)").matches, () => true);
  const detail = film.chapters?.[chapter]?.[1] ?? film.title;
  const followsFactory = film === warehouse || film === warehouseOriginal;
  const followsLatenterra = latenterraFilmIds.has(film.id);
  const compact = scene === "signals" || scene === "arm" || scene === "fusion" || (scene === "benchmarks" && followsFactory);
  const visibleFilm = scene === "films" || compact;
  const navFilm = followsFactory ? film : warehouse;
  const heldFrame = route.frame ?? (!playing && compact ? factoryFrame : null);
  const held = followsFactory && heldFrame !== null ? `&frame=${heldFrame}` : "";
  const receipt = held && route.packet ? `&packet=${encodeURIComponent(route.packet)}` : "";
  const gridParam = route.grid === 16 ? "&grid=16" : "";
  function factoryHref(anchor: string) {
    if (anchor === "live-factory") return liveHref;
    if (anchor === "live-arm") return "/?film=factory#live-arm";
    if (anchor === "paired-factory-trial") return trialHref;
    // Historical signals and arm loads share a recording. The live line and
    // RTX trial have separate clocks, so enter the recording at its own cut.
    const context = scene === "live" || scene === "trial" ? "&frame=223" : held + receipt + gridParam;
    return `/?film=factory${context}#${anchor}`;
  }
  const fullFilmHref = film === warehouse ? factoryHref("simulation") : filmUrl(film);

  useEffect(() => {
    const sync = () => {
      if (location.hash === "#downloads") {
        location.replace("/evidence/#downloads");
        return;
      }
      setRoute(readLocation(new URL(location.href)));
    };
    function followShortcut(event: globalThis.MouseEvent) {
      if (event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[data-home-study]") : null;
      if (!link) return;
      event.preventDefault();
      open(link.href);
      headingRef.current?.focus({ preventScroll: true });
    }
    sync();
    document.addEventListener("click", followShortcut);
    window.addEventListener("popstate", sync);
    window.addEventListener("hashchange", sync);
    return () => {
      document.removeEventListener("click", followShortcut);
      window.removeEventListener("popstate", sync);
      window.removeEventListener("hashchange", sync);
    };
  }, []);

  useEffect(() => {
    if (scene === "films") lastFullFilm.current = film;
  }, [film, scene]);

  useEffect(() => {
    setChapter(0);
    setClockTime(0);
    setDuration(videoRef.current?.duration || 0);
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
    if (explicitPlayback.current ?? !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      video.play().catch(() => setPlaying(false));
    } else {
      video.pause();
    }
  }, [film, visibleFilm, route.frame, reducedMotion]);

  useEffect(() => {
    const id = route.anchor;
    if (moveFocus.current || Object.hasOwn(scenes, id)) {
      headingRef.current?.focus({ preventScroll: true });
      moveFocus.current = false;
    }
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
    moveFocus.current = focus;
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
      explicitPlayback.current = false;
      if (compact && film === warehouse) inspect(Math.min(575, Math.floor(video.currentTime * 24)));
      else video.pause();
      return;
    }
    explicitPlayback.current = true;
    releaseHold();
    video.play().catch(() => setPlaying(false));
  }
  function toggleCaptions() {
    const track = videoRef.current?.textTracks[0];
    if (track) { track.mode = captions ? "disabled" : "showing"; setCaptions(!captions); }
  }
  function seek(time: number) {
    const player = videoRef.current;
    if (player) {
      releaseHold();
      player.currentTime = time;
      if (playing) player.play().catch(() => setPlaying(false));
    }
  }
  const studyPath = studyViews.some(([id]) => id === scene);
  return <div ref={headingRef} tabIndex={-1} className={styles.workspace}>
    {scene !== "films" && <div className={styles.studyBar}>
      <a className={styles.returnLink} href={filmUrl(lastFullFilm.current)} onClick={visit}><span aria-hidden="true">←</span> Back to films</a>
      {studyPath && <nav className={styles.studyNav} aria-label="Factory study views">
        {studyViews.map(([id, label, anchor]) => <a key={anchor} href={factoryHref(anchor)} onClick={visit}
          aria-current={scene === id && (id !== "live" || anchor === route.anchor) ? "page" : undefined}>{label}</a>)}
      </nav>}
    </div>}
    <div className={styles.frameLayout} data-scene={scene}>
    <section className={compact ? styles.reference : styles.stage} hidden={!visibleFilm}
      id="simulation" data-wide={film !== showcase || undefined} aria-label="Simulation replay">
      {followsLatenterra && scene === "films" && <span className={styles.simBadge}>SIMULATED</span>}
      <video key={film.id} className={styles.video} data-film={film.id} ref={videoRef}
        autoPlay={visibleFilm && route.frame === null && (explicitPlayback.current ?? !reducedMotion)} muted loop playsInline disablePictureInPicture disableRemotePlayback
        preload="metadata" poster={film.poster} aria-label={`SIMULATED ${film.title}`}
        onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onError={() => setFailed(true)}
        onLoadedMetadata={event => setDuration(event.currentTarget.duration)}
        onTimeUpdate={event => {
          const time = event.currentTarget.currentTime;
          setClockTime(Math.floor(time));
          if (film.chapters) setChapter(Math.max(0, film.chapters.findLastIndex(([start]) => time >= start)));
          if (followsFactory) setFactoryFrame(Math.min(575, Math.floor(time * 24)));
        }}>
        <source src={film.src} type="video/mp4" onError={() => setFailed(true)} />
        <track kind="captions" src={film.captions} srcLang="en" label="English" />
      </video>
      {compact ? <><div className={styles.referenceInfo}>
        <div><a href={fullFilmHref} onClick={visit}>Open factory film</a><h1>{detail}</h1></div>
        <span>Frame <b>{String(factoryFrame).padStart(3, "0")}</b> / 575</span>
        <button type="button" onClick={togglePlayback} disabled={failed}>{playing ? "Pause" : "Play"}</button>
      </div>
      {scene === "signals" && <div className={styles.referencePart}><PartReadout frame={factoryFrame} showArrivals={false} /></div>}
      </> : null}
    </section>
    {scene === "films" && <>
      <div className={styles.filmDeck}>
      <div className={styles.transport}>
        <div className={styles.nowPlaying}>
          <p className={styles.provenance}>{followsLatenterra ? <b className={styles.simBadgeInline}>SIMULATED</b> : "SIMULATED"} <span aria-hidden="true">/</span> {film.renderer}{followsLatenterra ? " · Vast.ai RTX PRO 6000 Blackwell WS · 175 steps · 7 phases · seed 0" : ""}</p>
          <p className={styles.filmTitle}>{film.heading ?? film.title}</p>
          <span className={styles.timecode}>{clock(clockTime)} <span>/</span> {duration ? clock(duration) : "–:––"}</span>
        </div>
        <div className={styles.playerTools} role="group" aria-label="Film controls">
          <button type="button" onClick={togglePlayback} disabled={failed} aria-label={playing ? "Pause replay" : "Play replay"}>
            <span aria-hidden="true" className={playing ? styles.pauseIcon : styles.playIcon} />{playing ? "Pause" : "Play"}
          </button>
          {film.chapters && <label className={styles.chapterSelect}>
            <span>Chapter</span>
            <select aria-label="Replay chapter" value={chapter} onChange={event => seek(film.chapters![Number(event.target.value)][0])}>
              {film.chapters.map(([time, label], index) => <option key={time} value={index}>{label}</option>)}
            </select>
          </label>}
          <button type="button" onClick={toggleCaptions} aria-pressed={captions}>Captions</button>
        </div>
      </div>
      <details id="films" ref={libraryRef} className={styles.library} aria-label="Simulation records">
        <summary aria-label={`Browse all ${films.length} films`}>{films.length} films <span aria-hidden="true">+</span></summary>
        <div className={styles.catalog}>
          {films.map(record => <a key={record.id} data-record={record.id} href={filmUrl(record)} onClick={event => {
            if (!event.button && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey && record !== film) {
              explicitPlayback.current = true;
            }
            visit(event);
            if (event.defaultPrevented && libraryRef.current) libraryRef.current.open = false;
          }} aria-current={film === record ? "true" : undefined}>
            <img src={record.poster} alt="" width="100" height="56" loading="lazy" />
            <span>{record.title}</span><small>{record.detail ?? record.renderer}</small>
            <span className={styles.filmAction}>{film === record ? "Selected" : "Play"}</span>
          </a>)}
        </div>
        <div className={styles.filmFiles}><a href={film.src} download>Current film ↓</a><a href={film.record} download>Capture record ↓</a><a href={film.captions} download>English captions ↓</a>{followsLatenterra && <a href={latenterraRecord} download>Latenterra telemetry JSON ↓</a>}</div>
      </details>
      </div>
      {failed && <p className={styles.mediaError} role="status">This replay could not play. <a href={film.src} download>Download the film</a>.</p>}
      {followsFactory && <div className={styles.partBar}><PartReadout frame={factoryFrame} /></div>}
      {followsLatenterra && <section className={styles.telemetryCallouts} aria-labelledby="latenterra-telemetry-heading">
        <div className={styles.telemetryHead}>
          <p className={styles.provenance}><b className={styles.simBadgeInline}>SIMULATED</b> · Latenterra · ABB IRB 7600 · NVIDIA Isaac Sim {latenterra.isaac_sim_tag}</p>
          <h2 id="latenterra-telemetry-heading">Warehouse cell-to-cell cutting telemetry</h2>
          <p>175-step, seven-phase run on Vast.ai RTX PRO 6000 Blackwell WS, seed {latenterra.seed}. These figures are simulated. They are not physical hardware execution.</p>
        </div>
        <dl>
          <div><dt>Cutting force</dt><dd>mean {latenterra.display.mean_force_N}</dd><small>peak {latenterra.display.peak_force_N}</small></div>
          <div><dt>Chatter velocity RMS</dt><dd>mean {latenterra.display.mean_chatter_vel_rms}</dd><small>peak {latenterra.display.peak_chatter_vel_rms}</small></div>
          <div><dt>Vision/LiDAR track error</dt><dd>mean {latenterra.display.mean_tracking_error_mm}</dd><small>mean standoff {latenterra.display.mean_standoff_mm} · mount clearance ok (min {latenterra.display.min_clearance_mm})</small></div>
          <div><dt>PhysicsConsistencyGate</dt><dd>{latenterra.display.gate_trips}</dd><small>fail-closed</small></div>
        </dl>
        <p className={styles.edgeCompare}>Advisory edge comparison: <span>fp32_host ({latenterra.display.fp32_host})</span> vs <span>edge_npu_int8 ({latenterra.display.edge_npu_int8})</span> vs <span>memristor_crossbar ({latenterra.display.memristor_crossbar})</span></p>
        <p className={styles.telemetryLinks}><a href={latenterraRecord} download>Telemetry JSON ↓</a><a href="/media/sage-latenterra-warehouse-preview-uhd-v1.png">Poster frame · step 146 cut_cell_b</a><a href="/?film=factory-original#simulation">Original cell 02 part cycle</a></p>
      </section>}
      <section className={styles.finding} aria-labelledby="factory-question">
        <div className={styles.question}>
          <h1 id="factory-question">What can one machining cell learn from another?</h1>
          <p>Six simulated cells share sensor readings and update their forecasts.</p>
          <a className={styles.entry} href={liveHref} onClick={visit}>Enter live factory <span aria-hidden="true">→</span></a>
          <a className={styles.armEntry} href="/?film=factory#live-arm" onClick={visit}>See the arm evolve under load <span aria-hidden="true">→</span></a>
        </div>
        <div className={styles.result}>
          <h2>Simulated vibration forecast error</h2>
          <p>Adaptive peer model compared with each cell’s local-only forecast.</p>
          <dl>
            <div><dt>Shared drift</dt><dd>{paired.shared}</dd></div>
            <div><dt>Independent drift</dt><dd>{paired.independent}</dd></div>
          </dl>
          <div className={styles.sourceLine}><a href={trialHref} onClick={visit}>Recorded RTX trial →</a><span>{paired.seeds} paired synthetic seeds · {paired.device}</span><a href={trialRecord} download>Trial JSON ↓</a></div>
        </div>
      </section>
    </>}
    {scene !== "films" && !compact && <h1 className={styles.srOnly}>{scene === "live" ? "Live simulated factory" : scene === "trial" ? "Recorded RTX factory trial" : scene === "adaptation" ? "Cutter and feed study" : "Factory benchmarks"}</h1>}
    {(scene === "signals" || scene === "arm") && <div className={styles.studyPane}>
      <FactoryStudy video={videoRef} fallback={factoryFrame} scene={scene} packet={route.packet} grid={route.grid} onGridChange={changeGrid} onSeek={inspect} />
      <nav className={styles.continueStudy} aria-label="Related factory studies">
        {scene === "signals" ? <a href={factoryHref("cell-load-study")} onClick={visit}>Inspect arm at this frame ↗</a> : <a href={factoryHref("cell-signal-field")} onClick={visit}>See signals at this frame ↗</a>}
        <a href={filmUrl(navFilm, "factory-fusion")} onClick={visit}>Edge-to-fleet benchmark ↗</a>
        <a href={filmUrl(navFilm, "cut-cycle")} onClick={visit}>Machining cycle ↗</a>
      </nav>
    </div>}
    {scene === "live" && <LiveFactory armFirst={route.anchor === "live-arm"} />}
    {scene === "trial" && <PairedFactoryTrial />}
    {scene === "fusion" && <div className={styles.studyPane}><FactoryFusion video={videoRef} frame={factoryFrame} /></div>}
    <div hidden={scene !== "benchmarks"}>
      <FactoryReplayContext.Provider value={{ frame: followsFactory ? factoryFrame : null, open: () => open(filmUrl(warehouse)) }}>
        {benchmarks}
      </FactoryReplayContext.Provider>
    </div>
    <div hidden={scene !== "adaptation"}>{adaptation}</div>
    <noscript><p className={styles.mediaError}><a href={showcase.src}>Watch the machining replay (MP4)</a> · <a href={latenterraTelemetry.src}>Watch the SIMULATED Latenterra warehouse telemetry film (MP4)</a> · <a href={latenterraRecord}>Latenterra telemetry JSON</a> · <a id="downloads" href="/evidence/#downloads">Browse reviewed downloads</a></p></noscript>
    </div>
  </div>;
}
