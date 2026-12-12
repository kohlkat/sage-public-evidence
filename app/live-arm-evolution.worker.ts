/// <reference lib="webworker" />

import { createLiveArmSolver } from "../lib/live-arm-solver.mjs";

const scope = self as unknown as DedicatedWorkerGlobalScope;
let solver: ReturnType<typeof createLiveArmSolver> | null = null;
let epoch = 0;
scope.onmessage = (event: MessageEvent) => {
  const message = event.data;
  try {
    if (message.type === "reset") {
      epoch = message.epoch;
      solver = createLiveArmSolver({ step_mm: 70 });
      scope.postMessage({ type: "ready", epoch, snapshot: solver.snapshot() });
    } else if (message.type === "solve" && message.epoch === epoch && solver) {
      const started = performance.now();
      const snapshot = solver.step(message.packet.forceN, { iterations: 1 });
      scope.postMessage({ type: "result", epoch, requestId: message.requestId,
        packet: message.packet, snapshot, solveMs: performance.now() - started });
    }
  } catch (error) {
    scope.postMessage({ type: "error", epoch, requestId: message.requestId,
      message: error instanceof Error ? error.message : "Structural solve failed" });
  }
};
