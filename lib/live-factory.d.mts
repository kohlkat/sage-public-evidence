import type { morphologySnapshot } from './live-morphology.mjs';

export interface LiveFactoryOptions {
  seed?: number;
  mode?: 'peer' | 'local';
  disturbance?: 'shared' | 'independent';
  morphology?: boolean;
}

export interface LiveDonor {
  id: number;
  weight: number;
  sourceFrame: number;
  arrivalFrame: number;
}

export interface LiveCell {
  id: number;
  kind: 'CNC' | 'Robot';
  phase: 'entry' | 'engaged' | 'finish' | 'return';
  feed: number;
  plan: number;
  forecast: number | null;
  localForecast: number | null;
  issuedNominal: number | null;
  measurement: number | null;
  vibration: number | null;
  forceN: [number, number, number] | null;
  loadN: number | null;
  lastArrival: number | null;
  lastSourceFrame: number | null;
  lastIssuedForecast: number | null;
  lastIssuedLocalForecast: number | null;
  morphology: ReturnType<typeof morphologySnapshot> & { enabled: boolean; appliedGain: number; mentorSamples: number; mentorGain: number; mentorWeight: number };
  peerWeight: number;
  donorIds: number[];
  donors: LiveDonor[];
  sent: number;
  received: number;
  localUpdates: number;
  peerUpdates: number;
  contributionCount: number;
  rmse: number | null;
  localRmse: number | null;
}

export interface LiveFactorySnapshot {
  schema: 'sage-live-factory/v1';
  evidenceClass: 'SIMULATED';
  observedSampleCount: 0;
  physicalAuthority: 'NONE';
  unit: 'g RMS';
  frame: number;
  cycle: number;
  cycleFrame: number;
  framesPerCycle: number;
  fps: number;
  seed: number;
  mode: 'peer' | 'local';
  disturbance: 'shared' | 'independent';
  morphologyEnabled: boolean;
  maxDelayFrames: number;
  fleetMorphology: ReturnType<typeof morphologySnapshot> & {
    enabled: boolean; sourceCounts: number[]; lastSourceCell: number | null;
  };
  cells: LiveCell[];
  edges: { from: number; to: number; weight: number; sourceFrame: number; arrivalFrame: number }[];
  delivered: number;
  dropped: number;
  inFlight: number;
}

export interface LiveFactoryEngine {
  snapshot(): LiveFactorySnapshot;
  step(count?: number): LiveFactorySnapshot;
  serialize(): string;
}

export function createLiveFactory(options?: LiveFactoryOptions): LiveFactoryEngine;
export function restoreLiveFactory(serialized: string | object): LiveFactoryEngine;
