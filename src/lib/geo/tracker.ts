import Papa from 'papaparse';
import { z } from 'zod';
import { measureSpeed, summarizeSpeed } from '../domain/speed';

const sha = z.string().regex(/^[a-f0-9]{64}$/);
const typedString = z.string().trim().min(1).max(1000);
const pair = z.tuple([z.number(), z.number()]);
const calibrationSchema = z.object({
  imageWidth: z.number().int().positive(), imageHeight: z.number().int().positive(),
  roi: z.tuple([z.number(), z.number(), z.number(), z.number()]),
  gateA: z.tuple([pair, pair]), gateB: z.tuple([pair, pair]), direction: pair,
  distanceM: z.number().positive(), maxGapSeconds: z.number().positive(), maxJumpPixelsPerSecond: z.number().positive(),
  source: typedString,
});
const manifestSchema = z.object({
  schemaVersion: z.literal(1),
  kind: z.enum(['simulation', 'precomputed-inference']),
  model: z.object({ name: typedString, version: typedString, sha256: sha.nullable() }),
  clipSha256: sha,
  calibrationSource: typedString,
  calibration: calibrationSchema,
  timingMethod: typedString,
  timingVerified: z.boolean(),
  timingEvidence: typedString.nullable().optional(),
  tracker: z.object({ name: typedString, settings: z.record(z.string(), z.unknown()) }),
  reviewStatus: typedString.optional(),
});
const tracksSchema = z.object({
  schemaVersion: z.literal(1),
  tracks: z.array(z.object({
    id: typedString, vehicleClass: typedString,
    points: z.array(z.object({
      t: z.number().nonnegative().nullable(), x: z.number(), y: z.number(),
      confidence: z.number().min(0).max(1), vehicleClass: typedString.optional(),
    })).min(1),
  })).max(10000),
});
const summarySchema = z.object({
  schemaVersion: z.literal(1),
  sampleSize: z.number().int().nonnegative(),
  excludedCount: z.number().int().nonnegative(),
  trackCount: z.number().int().nonnegative(),
  p85Kmh: z.number().nonnegative().nullable(),
  lowSampleSize: z.boolean(),
});

export type TrackerManifest = z.infer<typeof manifestSchema>;
export interface TrackerMeasurement {
  id: string;
  vehicleClass: string;
  gateASeconds: number | null;
  gateBSeconds: number | null;
  distanceM: number;
  speedKmh: number | null;
  exclusionReason: string | null;
}

const fields = ['id', 'vehicleClass', 'gateASeconds', 'gateBSeconds', 'distanceM', 'speedKmh', 'exclusionReason'];

function numericCell(value: string, field: string, row: number) {
  if (!value.trim()) return null;
  if (!/^\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(value.trim())) {
    throw new Error(`Tracker row ${row} has an invalid ${field}.`);
  }
  const number = Number(value);
  if (Number.isFinite(number)) return number;
  throw new Error(`Tracker row ${row} has a non-finite ${field}.`);
}

function validCalibration(calibration: TrackerManifest['calibration']) {
  const [left, top, right, bottom] = calibration.roi;
  if (left < 0 || top < 0 || left >= right || top >= bottom
    || right > calibration.imageWidth || bottom > calibration.imageHeight) return false;
  const gateValid = (gate: [number, number][]) => gate.every(
    ([x, y]) => x >= left && x <= right && y >= top && y <= bottom,
  ) && (gate[0][0] !== gate[1][0] || gate[0][1] !== gate[1][1]);
  const dx = calibration.gateB[0][0] + calibration.gateB[1][0] - calibration.gateA[0][0] - calibration.gateA[1][0];
  const dy = calibration.gateB[0][1] + calibration.gateB[1][1] - calibration.gateA[0][1] - calibration.gateA[1][1];
  return gateValid(calibration.gateA) && gateValid(calibration.gateB)
    && calibration.direction[0] * dx + calibration.direction[1] * dy > 0;
}

function closeEnough(first: number | null, second: number | null) {
  if (first === null || second === null) return first === second;
  return Math.abs(first - second) <= 1e-6 * Math.max(1, Math.abs(first));
}

export function validateTrackerRun(manifestInput: unknown, tracksInput: unknown, summaryInput: unknown, measurementsCsv: string) {
  const manifest = manifestSchema.parse(manifestInput);
  const trackFile = tracksSchema.parse(tracksInput);
  const summary = summarySchema.parse(summaryInput);
  if (!validCalibration(manifest.calibration) || manifest.calibrationSource !== manifest.calibration.source) {
    throw new Error('Tracker calibration geometry or provenance is invalid.');
  }
  if (manifest.kind === 'precomputed-inference' && manifest.model.sha256 === null) {
    throw new Error('A precomputed inference run requires a model checksum.');
  }
  const tracked = new Map<string, { first: number | null; last: number | null; vehicleClass: string }>();
  for (const track of trackFile.tracks) {
    if (tracked.has(track.id) || track.id.includes(':')) throw new Error('Tracker file contains an invalid or duplicate track ID.');
    let previous = -1;
    for (const point of track.points) {
      if (point.x < 0 || point.x > manifest.calibration.imageWidth || point.y < 0 || point.y > manifest.calibration.imageHeight) {
        throw new Error(`Track ${track.id} has a point outside the calibrated image.`);
      }
      if (manifest.timingVerified && (point.t === null || point.t <= previous)) {
        throw new Error(`Track ${track.id} has missing or unordered timestamps.`);
      }
      if (point.t !== null) previous = point.t;
    }
    tracked.set(track.id, { first: track.points[0].t, last: track.points.at(-1)?.t ?? null, vehicleClass: track.vehicleClass });
  }
  if (summary.trackCount !== tracked.size) throw new Error('Tracker summary and trajectory counts disagree.');

  const parsed = Papa.parse<string[]>(measurementsCsv, { skipEmptyLines: 'greedy' });
  if (parsed.errors.length || parsed.data.length === 0 || parsed.data.length > 10001
    || parsed.data[0].length !== fields.length || parsed.data[0].some((column, index) => column !== fields[index])) {
    throw new Error('Use the version 1 tracker measurements CSV with its original columns and at most 10,000 rows.');
  }
  const seen = new Set<string>();
  const reviewedTracks = new Set<string>();
  const measurements: TrackerMeasurement[] = parsed.data.slice(1).map((cells, index) => {
    const row = index + 2;
    if (cells.length !== fields.length) throw new Error(`Tracker row ${row} has the wrong number of columns.`);
    const [id, vehicleClass, a, b, distance, speed, reason] = cells;
    const match = /^([^:]+):[1-9]\d*$/.exec(id);
    if (!match) throw new Error(`Tracker row ${row} does not identify a valid traversal.`);
    const track = tracked.get(match[1]);
    if (!track || track.vehicleClass !== vehicleClass || seen.has(id)) {
      throw new Error(`Tracker row ${row} has an unknown or duplicate track traversal.`);
    }
    seen.add(id);
    reviewedTracks.add(match[1]);
    const gateASeconds = numericCell(a, 'gate A timestamp', row);
    const gateBSeconds = numericCell(b, 'gate B timestamp', row);
    const distanceM = numericCell(distance, 'calibration distance', row);
    const speedKmh = numericCell(speed, 'speed', row);
    const exclusionReason = reason.trim() || null;
    if (distanceM === null || !closeEnough(distanceM, manifest.calibration.distanceM)
      || (exclusionReason !== null && speedKmh !== null)) {
      throw new Error(`Tracker row ${row} disagrees with the calibration or exclusion reason.`);
    }
    if (!exclusionReason) {
      const expected = measureSpeed(distanceM, gateASeconds, gateBSeconds);
      if (!manifest.timingVerified || expected === null || !closeEnough(speedKmh, expected)
        || gateASeconds === null || gateBSeconds === null || track.first === null || track.last === null
        || gateASeconds < track.first - 1e-7 || gateBSeconds > track.last + 1e-7) {
        throw new Error(`Tracker row ${row} has invalid timing or a speed inconsistent with the calibration.`);
      }
    }
    return { id, vehicleClass, gateASeconds, gateBSeconds, distanceM, speedKmh, exclusionReason };
  });
  if (reviewedTracks.size !== tracked.size) throw new Error('One or more trajectories have no measurement or exclusion record.');

  const computed = summarizeSpeed(measurements.map(item => ({
    ...item,
    excluded: item.exclusionReason !== null,
    reason: item.exclusionReason ?? '',
  })));
  if (computed.n !== summary.sampleSize || computed.excluded !== summary.excludedCount
    || computed.lowN !== summary.lowSampleSize || !closeEnough(computed.p85, summary.p85Kmh)) {
    throw new Error('Tracker summary does not match the reviewed measurements.');
  }
  return { manifest, measurements, tracks: trackFile.tracks, summary: { sampleSize: computed.n, p85Kmh: computed.p85 } };
}
