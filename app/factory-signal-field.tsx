"use client";

import { useEffect, useMemo, useState, type MouseEvent } from "react";
import styles from "./factory-signal-field.module.css";

const recordUrl = "/data/sage-public-cell-cut-sensors-v1.json";
const currentRange = [0.75, 4.5];
const vibrationMax = 0.225;
const ampStep = 0.25;
const vibrationStep = 0.0125;
const xTicks = [1, 2, 3, 4];
const yTicks = [0, .05, .10, .15, .20];

type Receipt = { cell: number; sourceFrame: number; edgeFrame: number; fusionFrame: number; spindleA: number; vibrationG: number };
type RecordData = { schema: string; evidenceClass: string; fps: number; frameCount: number; receipts: Receipt[] };

const xRatio = (amps: number) => (amps - currentRange[0]) / (currentRange[1] - currentRange[0]);
const yRatio = (vibration: number) => 1 - vibration / vibrationMax;
const pct = (n: number) => n * 100 + "%";

export function indexSignalRecord(data: RecordData) {
  if (data.schema !== "sage-public-cell-cut-sensors/v1" || data.evidenceClass !== "SIMULATED" ||
      !Number.isInteger(data.frameCount) || data.frameCount <= 0 || !(data.fps > 0)) throw Error("Invalid sensor record");
  // Preserve published order for simultaneous admissions.
  const rows = data.receipts.map((r, order) => ({ ...r, order })).sort((a,b) => a.fusionFrame-b.fusionFrame || a.order-b.order);
  for (const r of rows) {
    if (![r.spindleA,r.vibrationG].every(Number.isFinite) || ![r.sourceFrame,r.edgeFrame,r.fusionFrame].every(Number.isInteger)
      || r.sourceFrame > r.edgeFrame || r.edgeFrame > r.fusionFrame || xRatio(r.spindleA)<0 || xRatio(r.spindleA)>=1 ||
      r.vibrationG<0 || r.vibrationG>=vibrationMax) throw Error("Invalid receipt or chart bounds");
  }
  return { rows: rows.filter(r => r.fusionFrame < data.frameCount), fps:data.fps, frameCount:data.frameCount };
}

type Index = ReturnType<typeof indexSignalRecord>;
export function signalAt(index: Index, frame: number) {
  const reached = index.rows.filter(r => r.fusionFrame <= frame);
  const bins = new Map<string, {column:number; row:number; count:number; firstFrame:number}>();
  for (const r of reached) {
    const column = Math.floor((r.spindleA-currentRange[0])/ampStep);
    const row = Math.floor(r.vibrationG/vibrationStep);
    const key = column + "/" + row;
    const bin = bins.get(key);
    if (bin) bin.count++;
    else bins.set(key,{column,row,count:1,firstFrame:r.fusionFrame});
  }
  return {reached,bins};
}

const receiptId = (row: Receipt) => `${row.cell}:${row.sourceFrame}`;

export function FactorySignalField({frame,packetId,onSeek}:{frame:number;packetId?:string|null;onSeek:(frame:number, packetId?:string)=>void}) {
  const [index,setIndex] = useState<Index|null>(null);
  const [failed,setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    fetch(recordUrl,{signal:controller.signal}).then(response => {
      if (!response.ok) throw Error("Unavailable");
      return response.json();
    }).then(data => {
      if (!controller.signal.aborted) setIndex(indexSignalRecord(data));
    }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  },[]);
  const tick = Math.max(0, Math.min((index?.frameCount ?? 576)-1, Math.floor(frame)));
  const field = useMemo(() => index && signalAt(index,tick),[index,tick]);
  const focusIndex = index?.rows.findIndex(r => r.cell===4 && r.sourceFrame===216 && r.fusionFrame===223) ?? -1;
  const decision = index && focusIndex >= 0 ? index.rows[focusIndex] : null;
  const stops = decision ? [
    {label:"Cell 04 source", tick:decision.sourceFrame},
    {label:"Proposed edge NPU", tick:decision.edgeFrame},
    {label:"Fleet model", tick:decision.fusionFrame}
  ] : [];
  const reached = field?.reached ?? [];
  const pinned = packetId ? reached.findIndex(row => receiptId(row)===packetId) : -1;
  const inspected = pinned>=0 ? pinned : reached.length-1;
  const packet = reached[inspected];
  const focus = focusIndex >= 0 && focusIndex < reached.length ? reached[focusIndex] : null;
  function seekRow(row:number) {
    if (!index || row<0 || row>=index.rows.length) return;
    const target = index.rows[row].fusionFrame;
    onSeek(target,receiptId(index.rows[row]));
  }
  function pickPoint(event:MouseEvent<SVGSVGElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    const x = event.clientX-rect.left, y = event.clientY-rect.top;
    let nearest = -1, distance = 18;
    reached.forEach((r,i) => {
      const d = Math.hypot(xRatio(r.spindleA)*rect.width-x,yRatio(r.vibrationG)*rect.height-y);
      if (d <= distance) { nearest = i; distance = d; }
    });
    if (nearest >= 0) {
      onSeek(tick,receiptId(reached[nearest]));
    }
  }

  return <figure id="cell-signal-field" className={styles.instrument} aria-labelledby="cell-signal-title">
    <header className={styles.header}>
      <div><p className={styles.kicker}>SIMULATED · SCHEMATIC</p><h2 id="cell-signal-title">Factory signal field</h2></div>
      <div className={styles.counter}><b>{index ? reached.length : "—"}</b> receipts <span>·</span> frame {tick}</div>
    </header>
    {decision && <div className={styles.transport} role="group" aria-label="Cell 04 shape-decision packet transport">
      <div className={styles.transportHeading}><span><i aria-hidden="true"/>Shape-decision packet</span>
        <small>{tick<decision.sourceFrame ? "Awaiting source" : tick===decision.sourceFrame ? "Acquired at source" :
          tick<decision.edgeFrame ? "In flight to edge" : tick===decision.edgeFrame ? "Edge receipt" :
          tick<decision.fusionFrame ? "In flight to fleet" : tick===decision.fusionFrame ? "Fusion receipt" : "Admitted to field"}</small></div>
      <div className={styles.stops}>{stops.map((stop,i) => <button type="button" key={stop.label}
        data-reached={tick>=stop.tick} data-transit={i<2 && tick>stop.tick && tick<stops[i+1].tick}
        aria-label={`Seek to ${stop.label}, frame ${stop.tick}`}
        onClick={() => {
          onSeek(stop.tick,i===2 ? receiptId(decision) : undefined);
        }}><span>{stop.label}</span><b>{stop.tick}</b></button>)}</div>
    </div>}
    <div className={styles.axisTitle}>Vibration <b>g RMS</b></div>
    <div className={styles.graph}>
      <div className={styles.yTicks} aria-hidden="true">{yTicks.map(n => <span key={n} style={{top:pct(yRatio(n))}}>{n.toFixed(2)}</span>)}</div>
      <div className={styles.plot}>
        <svg width="100%" height="100%" onClick={pickPoint} role="img" aria-label={`Spindle current versus vibration through film frame ${tick}. ${reached.length} admitted simulated receipts. Use the packet controls below to inspect values.`}>
          {xTicks.map(n => <line key={n} x1={pct(xRatio(n))} x2={pct(xRatio(n))} y1="0" y2="100%" className={styles.grid}/>)}
          {yTicks.map(n => <line key={n} x1="0" x2="100%" y1={pct(yRatio(n))} y2={pct(yRatio(n))} className={styles.grid}/>)}
          {field && [...field.bins.values()].map(b => <rect key={b.column+"/"+b.row}
            x={pct(xRatio(currentRange[0]+b.column*ampStep))} y={pct(yRatio((b.row+1)*vibrationStep))}
            width={pct(ampStep/(currentRange[1]-currentRange[0]))} height={pct(vibrationStep/vibrationMax)}
            fill="#67dbc6" fillOpacity={Math.min(.65,.07*Math.sqrt(b.count))}
            stroke={b.firstFrame===tick ? "#f3bd79" : "none"} strokeWidth="1.3"/>)}
          {reached.map(r => <circle key={r.order} cx={pct(xRatio(r.spindleA))} cy={pct(yRatio(r.vibrationG))}
            r={r.fusionFrame===tick ? 3.2 : 1.7} fill={r.fusionFrame===tick ? "#fff6dc" : "#a1e5d9"} opacity={r.fusionFrame===tick ? 1 : .66}/>)}
          {focus && <svg x={pct(xRatio(focus.spindleA))} y={pct(yRatio(focus.vibrationG))} overflow="visible" width="1" height="1"><path d="M0 -7 L7 0 L0 7 L-7 0 Z" fill="none" stroke="#ffc17c" strokeWidth="1.8"/></svg>}
          {packet && <circle cx={pct(xRatio(packet.spindleA))} cy={pct(yRatio(packet.vibrationG))} r="7.5" fill="none" stroke="#f1faf7" strokeWidth="1.1" strokeDasharray="2 3"/>}
        </svg>
        {!reached.length && <span className={styles.empty}>{failed ? "Sensor record unavailable" : index ? "Waiting for first receipt" : "Loading sensor record…"}</span>}
        <div className={styles.xTicks} aria-hidden="true">{xTicks.map(n => <span key={n} style={{left:pct(xRatio(n))}}>{n.toFixed(1)}</span>)}</div>
      </div>
    </div>
    <div className={styles.xTitle}>Spindle current <b>A</b></div>
    <div className={styles.inspector}>
      <div><strong>{packet ? `Cell ${String(packet.cell).padStart(2,"0")}` : "No receipt"}</strong>
        {packet && <><span>{packet.spindleA.toFixed(3)} A · {packet.vibrationG.toFixed(4)} g RMS</span>
          <small>Source {packet.sourceFrame} / edge {packet.edgeFrame} / fusion {packet.fusionFrame}</small></>}</div>
      <div className={styles.controls} role="group" aria-label="Inspect receipts in fusion order">
        <button type="button" disabled={inspected<=0} onClick={() => seekRow(inspected-1)} aria-label="Previous receipt">←</button>
        <button type="button" disabled={!index || inspected>=index.rows.length-1} onClick={() => seekRow(inspected+1)} aria-label="Next receipt">→</button>
      </div>
    </div>
    <figcaption>Six simulated cells share the film clock. Each dot pairs mean current and RMS vibration at fusion receipt. Brighter bins hold more dots. An amber outline marks a bin’s first arrival.</figcaption>
  </figure>;
}
