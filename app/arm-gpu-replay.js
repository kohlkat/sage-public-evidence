"use client";

import { useEffect, useRef, useState } from "react";
import styles from "./arm-search-study.module.css";

const media = "/media/sage-whole-arm-gpu";
const chapters = [
  [0, "Whole arm"],
  [6, "Shoulder"],
  [10, "Elbow"],
  [14, "Wrist"],
  [18, "Result"],
];

export function ArmGpuReplay() {
  const ref = useRef(null);
  const pending = useRef(null);
  const [loaded, setLoaded] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [chapter, setChapter] = useState(0);

  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        setLoaded(true);
        observer.disconnect();
      }
    }, { rootMargin: "120px 0px" });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);

  function seek(time) {
    const video = ref.current;
    if (video.readyState < 1) {
      pending.current = time;
      setLoaded(true);
      return;
    }
    video.currentTime = time;
    video.play().catch(() => {});
  }

  function togglePlayback() {
    const video = ref.current;
    if (!loaded) setLoaded(true);
    else if (video.paused) video.play().catch(() => {});
    else video.pause();
  }

  return (
    <figure className={styles.gpuReplay} aria-label="Cutting-load topology replay">
      <div className={styles.gpuPicture}>
        <video
          ref={ref}
          muted
          autoPlay
          loop
          playsInline
          disablePictureInPicture
          disableRemotePlayback
          preload="metadata"
          src={loaded ? media + "-replay-v1.mp4" : undefined}
          poster={media + "-poster-v1.jpg"}
          width="1280"
          height="720"
          aria-label="GPU replay of mesh changes from a fixed-pose cutting-load topology search"
          onLoadedMetadata={() => {
            if (pending.current === null) return;
            const time = pending.current;
            pending.current = null;
            seek(time);
          }}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onTimeUpdate={(event) => setChapter(chapters.findLastIndex(([start]) => event.currentTarget.currentTime >= start))}
        >
          <track kind="descriptions" src={media + "-descriptions-v1.vtt"} srcLang="en" label="English descriptions" />
        </video>
        <span className={styles.gpuBadge}>SIMULATED · RTX CAPTURE</span>
      </div>
      <div className={styles.gpuFooter}>
        <div className={styles.gpuChapters} role="group" aria-label="Replay sections">
          {chapters.map(([time, label], i) => (
            <button type="button" key={label} aria-current={i === chapter ? "true" : undefined} onClick={() => seek(time)}>{label}</button>
          ))}
        </div>
        <button type="button" onClick={togglePlayback}>{playing ? "Pause replay" : "Play replay"}</button>
      </div>
      <figcaption className={styles.gpuCaption}>
        <span>The mesh changes as the CUDA solver redistributes material under simulated milling loads.</span>
        <div className={styles.gpuData}>
          <a href="/data/sage-public-arm-cutting-loads-v1.json" download>Cutting loads</a>
          <a href="/data/sage-public-whole-arm-topology-v1.json" download>Solver mesh</a>
          <a href={media + "-capture-v1.json"} download>Capture record</a>
        </div>
      </figcaption>
    </figure>
  );
}
