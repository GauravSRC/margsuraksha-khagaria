import type { SpeedMeasurement } from "./model";
import { percentile } from "./statistics";

export function measureSpeed(distanceM: number, gateASeconds: number | null, gateBSeconds: number | null): number | null {
  if (!Number.isFinite(distanceM) || distanceM <= 0 || gateASeconds === null || gateBSeconds === null
    || !Number.isFinite(gateASeconds) || !Number.isFinite(gateBSeconds) || gateASeconds < 0 || gateBSeconds <= gateASeconds) return null;
  const speed = 3.6 * distanceM / (gateBSeconds - gateASeconds);
  return Number.isFinite(speed) ? speed : null;
}

export function summarizeSpeed(measurements: readonly SpeedMeasurement[]) {
  const valid = measurements.flatMap(({ excluded, speedKmh }) => !excluded && speedKmh !== null
    && speedKmh > 0 && Number.isFinite(speedKmh) ? [speedKmh] : []);
  return { n: valid.length, excluded: measurements.length - valid.length, p85: percentile(valid, 0.85), median: percentile(valid, 0.5), lowN: valid.length < 20 };
}
