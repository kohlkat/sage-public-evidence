import assert from "node:assert/strict";

const magnitude = (values) => Math.hypot(...values);
const identity = (row) => [row.cell, row.sourceFrame, row.edgeFrame, row.fusionFrame].join("/");
const vector = (value) => Array.isArray(value) && value.length === 3 && value.every(Number.isFinite);

function checkMesh(mesh, section) {
  const { vertices_mm: vertices, faces } = mesh;
  assert(vertices.length >= 4 && vertices.every(vector));
  assert(faces.length >= 4 && faces.every((face) =>
    face.length === 3 && new Set(face).size === 3 && face.every((i) => Number.isInteger(i) && i >= 0 && i < vertices.length)));
  if (section) {
    assert(vertices.every((v) => v[2] <= 1e-5));
    assert(faces.some((face) => face.every((i) => Math.abs(vertices[i][2]) < 1e-5)), "Section needs a cut face");
  }
}

function verifyRecording({ read, readBytes, sha256, fusion, fusionSha256 }, file) {
  const study = JSON.parse(read("data/" + file));
  assert.equal(study.schema, "sage-public-cell-load-path/v1");
  assert.equal(study.sensorRecord, "sage-public-cell-cut-sensors-v1.json");
  const raw = read("data/" + study.sensorRecord);
  const sensors = JSON.parse(raw);
  const geometry = read("data/sage-public-arm-geometry-study-v1.json");
  for (const record of [study, sensors]) {
    assert.equal(record.evidenceClass, "SIMULATED");
    assert.equal(record.observedSampleCount, 0);
    assert.equal(record.physicalAuthority, "non-actuating");
    assert.equal(record.fps, fusion.fps);
    assert.equal(record.frameCount, fusion.frameCount);
  }
  assert.equal(study.sensorSha256, sha256(raw));
  assert.equal(study.geometrySha256, sha256(geometry));
  assert.equal(study.fleetSha256, fusionSha256);
  assert.equal(sensors.source.fleetSha256, fusionSha256);
  assert.deepEqual(study.cells, sensors.cells);
  assert.equal(new Set(sensors.cells.map((cell) => cell.trajectory)).size, fusion.cells.length);
  const admitted = new Map(fusion.packets.filter((p) => p.forwarded).map((p) => [identity(p), p]));
  assert.equal(study.receipts.length, admitted.size);
  assert.equal(study.receipts.length, sensors.receipts.length);
  const rows = new Map();
  for (const [i, row] of study.receipts.entries()) {
    const original = sensors.receipts[i];
    const key = identity(row);
    assert(admitted.delete(key), "Receipt must match one distinct center admission");
    assert(i === 0 || study.receipts[i - 1].fusionFrame <= row.fusionFrame);
    for (const [field, value] of Object.entries(row)) assert.deepEqual(value, original[field]);
    const [x, y, z] = original.forceLocalN;
    assert(vector(row.forceN) && row.forceN.every((component, axis) => Math.abs(component - [x,z,-y][axis]) < 1e-5));
    assert(Number.isFinite(row.spindleA) && Number.isFinite(row.vibrationG) && row.vibrationG >= 0);
    rows.set(key, row);
  }
  assert.deepEqual(study.benchmark, sensors.benchmark);
  const { calibrationSeeds, heldOutSeeds, score } = sensors.benchmark;
  assert(heldOutSeeds.length > 1 && heldOutSeeds.every((seed) => !calibrationSeeds.includes(seed)));
  assert.equal(score.matched, study.receipts.length * heldOutSeeds.length);
  for (const channel of Object.values(sensors.channels)) assert.equal(channel.nativeHz, sensors.fps * channel.samplesPerWindow);
  const decision = study.decision;
  const receipt = rows.get(identity(decision));
  assert(receipt && decision.decisionFrame >= receipt.fusionFrame);
  assert.deepEqual(receipt.forceN, decision.forceN);
  const robotIds = new Set(study.cells.filter((c) => c.kind === "Robot").map((c) => c.id));
  const reference = JSON.parse(geometry).hardpoints_mm;
  for (const joint of ["shoulder", "elbow", "wrist", "flange"]) assert.deepEqual(study.hardpoints[joint], reference[joint]);
  assert.equal(study.solver.backend, "PyTorch CUDA");
  assert.equal(study.designs.length, 2);
  assert.notEqual(study.designs[0].densitySha256, study.designs[1].densitySha256);
  const solve = new Map(decision.evaluations.map((row) => [row.designId, row]));
  const captures = new Map(study.plateCapture.files.map((r) => [r.name, r]));
  assert(study.plateView.pxPerMm > 0 && vector(study.plateView.center));
  assert(["Cycles OPTIX", "Cycles CUDA"].includes(study.plateCapture.renderer));
  for (const design of study.designs) {
    const result = solve.get(design.id);
    assert.equal(design.densitySha256, result.frozenDensitySha256);
    assert(result.relativeResidual <= 1.1 * study.parameters.tolerance);
    assert(Math.abs(result.displacementUm - magnitude(result.displacementVectorUm)) < 1e-6);
    assert(Math.abs(design.metrics.volume_fraction - study.parameters.volume_fraction) < 1e-5);
    const material = design.shaftMaterialSearch;
    assert(Math.abs(material.selectedVolumeMm3 - material.nominalVolumeMm3) < 1e-4);
    assert(material.selectedEnergyNmm <= material.nominalEnergyNmm + 1e-8);
    assert.deepEqual(design.joints.map((j) => j.id).sort(), ["elbow", "shoulder", "wrist"]);
    assert.equal(design.nominalJoints.length, design.joints.length);
    let shaftVolume = 0;
    for (const joint of design.joints) {
      const annulus = study.jointInterfaces[joint.id];
      assert.deepEqual(joint.center, reference[joint.id]);
      assert.deepEqual(joint.axis, annulus.axis);
      assert(joint.boreRadiusMm === annulus.boreRadiusMm && joint.minCarrierClearanceMm > 0);
      const [a, b] = joint.bearings;
      assert(b.centerZMm - a.centerZMm === joint.selectedSpanMm && joint.shaft.innerRadiusMm > 0);
      const nominal = design.nominalJoints.find((n) => n.id === joint.id);
      assert(nominal && nominal.shaft.innerRadiusMm === joint.shaft.nominalInnerRadiusMm);
      assert(joint.apertureByStage.every((s) => s.carrierClearanceMm > 0));
      shaftVolume += Math.PI * (joint.shaft.zMaxMm - joint.shaft.zMinMm) *
        (joint.shaft.outerRadiusMm ** 2 - joint.shaft.innerRadiusMm ** 2);
    }
    assert(Math.abs(shaftVolume - material.selectedVolumeMm3) < 1e-4);
    assert(design.trainingPackets.length && design.trainingPackets.every((p) =>
      robotIds.has(p.cell) && p.cell !== decision.cell && p.cutId !== decision.cutId &&
      rows.has(identity(p)) && p.fusionFrame < decision.sourceFrame && rows.get(identity(p)).forceN.every((n, i) => n === p.forceN[i])));
    assert(design.searchStages.length >= 3 && design.searchStages[0].iteration === 0);
    for (const stage of [...design.searchStages, design]) {
      checkMesh(stage.mesh, false);
      checkMesh(stage.sectionMesh, true);
      for (const view of ["solid", "section"]) {
        const url = stage.plates[view];
        assert(/^\/media\/sage-cell-load-[a-z0-9-]+\.webp$/.test(url));
        const name = url.slice("/media/".length);
        const image = captures.get(name);
        assert(image && image.view === view && image.design === design.id &&
          image.packageState === (stage === design ? "selected" : "nominal") &&
          image.iteration === (stage.iteration ?? design.metrics.iteration) && captures.delete(name));
        const bytes = readBytes("media/" + name);
        assert.equal(bytes.toString("ascii", 8, 12), "WEBP");
        assert.equal(sha256(bytes), image.sha256);
      }
    }
    const predicted = design.receptance.matrixUmPerN.map((axis) => axis.reduce((v, c, i) => v + c * decision.forceN[i], 0));
    assert(magnitude(predicted.map((v, i) => v-result.displacementVectorUm[i])) < 0.001 * result.displacementUm);
  }
  assert.equal(captures.size, 0);
  assert(Math.abs(study.designs[0].shaftMaterialSearch.selectedVolumeMm3 -
    study.designs[1].shaftMaterialSearch.selectedVolumeMm3) < 1e-4);
  assert.equal(decision.selectedDesignId, decision.evaluations.reduce((best, row) => row.displacementUm < best.displacementUm ? row : best).designId);
  const later = study.receipts.filter((r) => robotIds.has(r.cell) && r.sourceFrame > decision.decisionFrame);
  const expected = new Map(later.map((r) => [r.cell + ":" + r.sourceFrame, r]));
  let wins = 0;
  let losses = 0;
  const otherId = study.designs.find((d) => d.id !== decision.selectedDesignId).id;
  for (const cut of study.postDecision.cuts) {
    for (const packet of cut.packets) {
      const row = expected.get(packet.packetId);
      assert(row && row.cutId === cut.cutId && row.cell === cut.cell && expected.delete(packet.packetId));
      for (const design of study.designs) {
        const projected = design.receptance.matrixUmPerN.map((axis) => axis.reduce((v, c, i) => v + c * row.forceN[i], 0));
        assert(Math.abs(magnitude(projected) - packet.displacementsUm[design.id]) < 1e-6);
      }
      const delta = packet.displacementsUm[decision.selectedDesignId] - packet.displacementsUm[otherId];
      if (delta < 0) wins++;
      if (delta > 0) losses++;
    }
  }
  assert.equal(expected.size, 0);
  assert.equal(study.postDecision.overall.packetCount, later.length);
  assert.equal(study.postDecision.overall.selectedWins, wins);
  assert.equal(study.postDecision.overall.selectedLosses, losses);
  assert.equal(study.postDecision.overall.ties, later.length - wins - losses);
  assert(study.resolutionCheck.gridStepMm > study.grid.step_mm);
  assert.equal(study.resolutionCheck.decision.packetId, decision.packetId);
  return study;
}

export function verifyCellLoadPath(inputs) {
  const exhibit = verifyRecording(inputs, "sage-public-cell-load-path-v1.json");
  const refined = verifyRecording(inputs, "sage-public-cell-load-path-12mm-v1.json");
  assert.deepEqual(refined.plateView, exhibit.plateView, "Grid comparison must use the same registered camera");
  assert.deepEqual(refined.hardpoints, exhibit.hardpoints);
  assert.deepEqual(refined.jointInterfaces, exhibit.jointInterfaces);
  assert.deepEqual(refined.resolutionCheck.decision, exhibit.decision);
  assert.deepEqual(refined.resolutionCheck.laterLoads, exhibit.postDecision.overall);
  const table = JSON.parse(inputs.read("data/sage-public-arm-grid-refinement-v1.json"));
  assert.equal(table.schema, "sage-public-arm-grid-refinement/v1");
  assert.equal(table.evidenceClass, "SIMULATED");
  assert.equal(table.physicalAuthority, "non-actuating");
  assert.equal(table.observedSampleCount, 0);
  assert.equal(table.validationMode, "sensor-replay");
  assert.equal(table.sensorSha256, exhibit.sensorSha256);
  assert.equal(table.geometrySha256, exhibit.geometrySha256);
  assert.equal(table.frozenTrainingPacketSha256, exhibit.frozenTrainingPacketSha256);
  for (const [key, value] of Object.entries(table.heldOutPacket)) assert.deepEqual(value, exhibit.decision[key]);
  assert.deepEqual(table.rows.map(r => r.gridStepMm), [24, 16, 12]);
  assert.equal(new Set(table.rows.map(r => r.solveSha256)).size, 3);
  assert.equal(table.decisionAgreement, new Set(table.rows.map(r => r.selectedDesignId)).size === 1);
  for (const row of table.rows) {
    const source = row.gridStepMm === 24 ? exhibit.resolutionCheck :
      row.gridStepMm === 16 ? exhibit : refined;
    assert.equal(row.selectedDesignId, source.decision.selectedDesignId);
    assert.equal(row.elementCount, source.elementCount ?? source.solver.element_count);
    assert.deepEqual(row.laterLoads, source.laterLoads ?? source.postDecision.overall);
    assert.match(row.solveSha256, /^[0-9a-f]{64}$/);
    assert.deepEqual(row.candidates.map(c => c.designId).sort(), ["alternate", "baseline"]);
    for (const candidate of row.candidates) {
      const expected = source.decision.evaluations.find(e => e.designId === candidate.designId);
      assert.equal(candidate.displacementUm, expected.displacementUm);
      assert.equal(candidate.densitySha256, expected.frozenDensitySha256);
      assert.equal(candidate.relativeResidual, expected.relativeResidual);
      assert.equal(candidate.pcgIterations, expected.pcgIterations);
    }
  }
}
