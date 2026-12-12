/// <reference lib="webworker" />

import { createLiveArmHousing } from "../lib/live-arm-housing.mjs";

const scope = self as unknown as DedicatedWorkerGlobalScope;
let solver: ReturnType<typeof createLiveArmHousing> | null = null;
let epoch = 0;
scope.onmessage = (event: MessageEvent) => {
  const message = event.data;
  try {
    if (message.type === "reset") {
      epoch = message.epoch;
      solver = createLiveArmHousing();
      scope.postMessage({ type: "ready", epoch, snapshot: solver.snapshot() });
    } else if (message.type === "solve" && message.epoch === epoch && solver) {
      const started = performance.now();
      const snapshot = solver.step(message.packet.forceN, { iterations: 3 });
      scope.postMessage({ type: "result", epoch, requestId: message.requestId,
        packet: message.packet, snapshot, solveMs: performance.now() - started });
    }
  } catch (error) {
    scope.postMessage({ type: "error", epoch, requestId: message.requestId,
      message: error instanceof Error ? error.message : "Structural solve failed" });
  }
};
