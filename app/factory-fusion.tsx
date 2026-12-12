"use client";

import { useEffect, useState, type RefObject } from "react";
import styles from "./factory-fusion.module.css";

export const fusionTraceUrl = "/data/sage-public-factory-fusion-v1.json";

type Outcome = {
  issued: number;
  matched: number;
  dropped: number;
  invalid: number;
  rmse: { frozen: number; local: number; fixedPeer: number; adaptive: number };
};
type Cell = { id: number; kind: "CNC" | "Robot"; bank: 1 | -1; source: "part-cycle" | "synthetic-proxy" };
type Sample = { cell: number; frame: number; local: number; adaptive: number; peerWeight: number; donorCount: number };
type Packet = { cell: number; sourceFrame: number; edgeFrame: number; fusionFrame: number | null; forwarded: boolean; status: string };
type Uplink = Packet & { fusionFrame: number };
type Trace = {
  frameCount: number;
  fps: number;
  cells: Cell[];
  samples: Sample[];
  packets: Packet[];
  score: Outcome;
  byCell: Record<number, Outcome>;
  independentDisturbance: Outcome;
};

function indexTrace(trace: Trace) {
  return {
    trace,
    cells: trace.cells.map((cell) => ({
      ...cell,
      samples: new Map(trace.samples.filter((sample) => sample.cell === cell.id).map((sample) => [sample.frame, sample])),
      edges: trace.packets.filter((packet) => packet.cell === cell.id && packet.status === "matched"),
      uplinks: trace.packets.filter((packet): packet is Uplink => packet.cell === cell.id && packet.fusionFrame !== null),
    })),
  };
}

export function useFilmFrame(video: RefObject<HTMLVideoElement | null>, fallback: number, fps: number, frameCount: number) {
  const [painted, setPainted] = useState<number | null>(null);
  useEffect(() => {
    const player = video.current;
    if (!player?.requestVideoFrameCallback) return;
    const request = player.requestVideoFrameCallback.bind(player);
    let job = 0;
    function afterFrame(_now: number, entry: VideoFrameCallbackMetadata) {
      setPainted(Math.min(frameCount - 1, Math.round(entry.mediaTime * fps)));
      job = request(afterFrame);
    }
    job = request(afterFrame);
    return () => player.cancelVideoFrameCallback(job);
  }, [video, fps, frameCount]);
  return painted === null || Math.abs(painted - fallback) > Math.ceil(fps / 3) ? fallback : painted;
}

function ErrorRow({ label, values }: { label: string; values: Outcome }) {
  return (
    <tr>
      <th scope="row">{label}</th>
      <td>{values.rmse.frozen.toFixed(4)}</td><td>{values.rmse.local.toFixed(4)}</td>
      <td>{values.rmse.fixedPeer.toFixed(4)}</td><td>{values.rmse.adaptive.toFixed(4)}</td>
      <td>{values.matched}/{values.issued}</td>
    </tr>
  );
}

export function FactoryFusion({ video, frame: fallback }: { video: RefObject<HTMLVideoElement | null>; frame: number }) {
  const [study, setStudy] = useState<ReturnType<typeof indexTrace> | null>(null);
  const [selected, setSelected] = useState(2);
  const [unavailable, setUnavailable] = useState(false);
  const frame = useFilmFrame(video, fallback, study?.trace.fps ?? 24, study?.trace.frameCount ?? 576);
  useEffect(() => {
    const controller = new AbortController();
    fetch(fusionTraceUrl, { signal: controller.signal }).then((reply) => {
      if (!reply.ok) throw new Error("Trace unavailable");
      return reply.json() as Promise<Trace>;
    }).then((trace) => setStudy(indexTrace(trace))).catch(() => {
      if (!controller.signal.aborted) setUnavailable(true);
    });
    return () => controller.abort();
  }, []);

  if (!study) return unavailable ? <p className={styles.unavailable}>Fleet trace unavailable. <a href={fusionTraceUrl}>Open trace</a></p> : null;

  const current = study.cells.find((cell) => cell.id === selected) ?? study.cells[1];
  const sample = current.samples.get(frame);
  const received = current.edges.filter((packet) => packet.edgeFrame <= frame).length;
  const centerCount = study.cells.reduce((sum, cell) => sum + cell.uplinks.filter((packet) => packet.forwarded && packet.fusionFrame <= frame).length, 0);
  const cells = (bank: 1 | -1) => study.cells.filter((cell) => cell.bank === bank).map((cell) => {
    const cutting = cell.samples.has(frame);
    const packet = cell.uplinks.findLast((event) => event.edgeFrame <= frame && event.fusionFrame > frame);
    const progress = packet ? (frame - packet.edgeFrame) / (packet.fusionFrame - packet.edgeFrame) : null;
    return (
      <div className={styles.route} data-bank={bank} key={cell.id}>
        <button type="button" aria-pressed={selected === cell.id} onClick={() => setSelected(cell.id)} data-cutting={cutting}>
          <span>0{cell.id} <span className={styles.kind}>{cell.kind}</span></span>
          <span className={styles.activity}>{cutting ? "Cutting" : "Off cut"}</span>
        </button>
        <div className={styles.rail} aria-hidden="true">
          {progress !== null && <i style={{ insetBlockStart: `${100 * (bank === 1 ? progress : 1 - progress)}%` }} />}
        </div>
      </div>
    );
  });

  return (
    <section className={styles.fusion} id="factory-fusion" aria-labelledby="factory-fusion-title" data-fusion-frame={frame}>
      <div className={styles.heading}>
        <h2 id="factory-fusion-title">Edge to fleet</h2>
        <span>SIMULATED · proposed NPU network</span>
      </div>
      <div className={styles.body}>
        <div className={styles.topology} role="group" aria-label="Six simulated cell nodes, arranged on either side of the shared conveyor">
          <div className={styles.bank}>{cells(1)}</div>
          <div className={styles.bus}><span>Fleet fusion</span><span data-fusion-receipts={centerCount}>{centerCount} admitted</span></div>
          <div className={styles.bank}>{cells(-1)}</div>
        </div>
        <dl className={styles.readout}>
          <div><dt>Cell 0{selected}</dt><dd>{current.source === "part-cycle" ? "Part-cycle trace" : "Synthetic proxy"}</dd></div>
          <div><dt>Edge readings</dt><dd>{received}</dd></div>
          <div><dt>Local → adapted forecast</dt><dd>{sample ? `${sample.local.toFixed(3)} → ${sample.adaptive.toFixed(3)} g RMS` : "Awaiting cut"}</dd></div>
          <div><dt>Peer weight</dt><dd>{sample ? `${Math.round(sample.peerWeight * 100)}% · ${sample.donorCount} ${sample.donorCount === 1 ? "donor" : "donors"}` : "—"}</dd></div>
        </dl>
      </div>
      <div className={styles.footer}>
        <details>
          <summary>Compare forecast errors</summary>
          <p>RMSE in g RMS on identical matched readings. In the film run, {study.trace.score.dropped} readings never arrived and {study.trace.score.invalid} were invalid. The two simulated scenarios favor different models.</p>
          <div className={styles.table} tabIndex={0} role="region" aria-label="Forecast error by simulated cell">
            <table>
              <thead><tr><th scope="col">Run</th><th scope="col">Frozen</th><th scope="col">Local only</th><th scope="col">Fixed peer</th><th scope="col">Adaptive peer</th><th scope="col">Matched</th></tr></thead>
              <tbody>
                <ErrorRow label="Film run" values={study.trace.score} />
                <ErrorRow label="Independent disturbance" values={study.trace.independentDisturbance} />
                {study.cells.map(({ id, source }) => <ErrorRow key={id} label={`Cell 0${id} · ${source === "part-cycle" ? "linked cycle" : "proxy"}`} values={study.trace.byCell[id]} />)}
              </tbody>
            </table>
          </div>
        </details>
        <a href={fusionTraceUrl} download>Fleet trace ↓</a>
      </div>
    </section>
  );
}
