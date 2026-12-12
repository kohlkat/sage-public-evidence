"use client";

import { createContext, useEffect, useState } from "react";
import styles from "./exhibit.module.css";

export const factoryRunUrl = "/data/sage-public-factory-part-cycle-v2.json";
export const FactoryReplayContext = createContext<{ frame: number | null; open: () => void } | null>(null);

type Frame = {
  custody: "fixture" | "gripper" | "conveyor";
  inspection: "pending" | "review-tagged" | "no-trigger" | "insufficient-evidence";
  tool: "spindle" | "gripper" | null;
  arrivalCount: number;
};
type Run = { partId: string; frames: Frame[]; inspection: { admitted: number; exceedances: number } };

const custody = { fixture: "Fixture", gripper: "Gripper", conveyor: "Conveyor" };
const inspection = { pending: "Pending", "review-tagged": "Review tagged", "no-trigger": "Below review guide", "insufficient-evidence": "Incomplete evidence" };

export function PartReadout({ frame, showArrivals = true }: { frame: number; showArrivals?: boolean }) {
  const [run, setRun] = useState<Run | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    fetch(factoryRunUrl, { signal: controller.signal }).then((response) => {
      if (!response.ok) throw new Error("Record unavailable");
      return response.json();
    }).then(setRun).catch(() => {});
    return () => controller.abort();
  }, []);
  const row = run?.frames[Math.min(frame, run.frames.length - 1)];
  if (!run || !row) return null;
  const arrivals = run.frames.slice(0, frame + 1).reduce((count, item) => count + item.arrivalCount, 0);

  return (
    <div className={styles.partReadout} data-factory-frame={frame} data-custody={row.custody} data-inspection={row.inspection} data-arrivals={arrivals}>
      <dl>
        <div><dt>Cell 02 billet</dt><dd>{run.partId.replace(/^part-/, "Part ")}</dd></div>
        <div><dt>Held by</dt><dd>{custody[row.custody]}</dd></div>
        <div><dt>Tool</dt><dd>{row.tool === "spindle" ? "Spindle" : row.tool === "gripper" ? "Gripper" : "Empty coupler"}</dd></div>
        <div><dt>Inspection</dt><dd>{inspection[row.inspection]}</dd>
          {row.inspection === "review-tagged" && <small>{run.inspection.exceedances}/{run.inspection.admitted} reached guide</small>}
        </div>
      </dl>
      <div className={styles.partEvidence}>
        {showArrivals && <span>{arrivals} packet arrivals</span>}
        <a href={factoryRunUrl} download>Frame record ↓</a>
      </div>
    </div>
  );
}
