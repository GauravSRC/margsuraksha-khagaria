import turfDistance from '@turf/distance';
import type { Corridor, Point } from './types';

const radians = Math.PI / 180;
const earthRadiusM = 6371008.8;

export function distanceM(a: Point, b: Point): number {
  return turfDistance([a[1], a[0]], [b[1], b[0]], { units: 'meters' });
}

export function interpolate(a: Point, b: Point, fraction: number): Point {
  return [a[0] + (b[0] - a[0]) * fraction, a[1] + (b[1] - a[1]) * fraction];
}

/** Local equirectangular projection for short road segments in the demonstration area. */
export function projectOnSegment(p: Point, a: Point, b: Point) {
  const longitudeScale = Math.cos((a[0] + b[0]) * radians / 2);
  const x = (b[1] - a[1]) * longitudeScale;
  const y = b[0] - a[0];
  const denominator = x * x + y * y;
  const dot = (p[1] - a[1]) * longitudeScale * x + (p[0] - a[0]) * y;
  const fraction = denominator > 0 ? Math.max(0, Math.min(1, dot / denominator)) : 0;
  const point = interpolate(a, b, fraction);
  return { point, fraction, distanceM: distanceM(p, point) };
}

export function pointAtChainage(path: Point[], chainageM: number): Point | null {
  if (!path.length || !Number.isFinite(chainageM)) return null;
  let remaining = Math.max(0, chainageM);
  for (let index = 1; index < path.length; index++) {
    const length = distanceM(path[index - 1], path[index]);
    if (length > 0 && remaining <= length) return interpolate(path[index - 1], path[index], remaining / length);
    remaining -= length;
  }
  return path[path.length - 1];
}

export function corridorSegment(path: Point[], startM: number, endM: number): Point[] {
  if (startM < 0 || endM < startM || path.length < 2) return [];
  const start = pointAtChainage(path, startM);
  const end = pointAtChainage(path, endM);
  if (!start || !end) return [];
  const selected = [start];
  let travelled = 0;
  for (let index = 1; index < path.length; index++) {
    travelled += distanceM(path[index - 1], path[index]);
    if (travelled > startM && travelled < endM) selected.push(path[index]);
  }
  return [...selected, end];
}

function nearestOnPath(point: Point, path: Point[]) {
  let chainageM = 0;
  let best: ReturnType<typeof projectOnSegment> & { chainageM: number } | undefined;
  for (let index = 1; index < path.length; index++) {
    const start = path[index - 1];
    const end = path[index];
    const length = distanceM(start, end);
    if (length === 0) continue;
    const projection = projectOnSegment(point, start, end);
    if (!best || projection.distanceM < best.distanceM) {
      best = { ...projection, chainageM: chainageM + length * projection.fraction };
    }
    chainageM += length;
  }
  return best;
}

export function snapPoint(point: Point, corridors: Corridor[], options: { maxDistanceM?: number; ambiguityM?: number } = {}) {
  const { maxDistanceM = 75, ambiguityM = 12 } = options;
  const candidates = corridors.flatMap(road => {
    const nearest = nearestOnPath(point, road.path);
    return nearest ? [{ ...nearest, roadId: road.id }] : [];
  }).sort((a, b) => a.distanceM - b.distanceM);

  const best = candidates[0];
  if (!best || best.distanceM > maxDistanceM) return null;
  const competingPaths = corridors.flatMap(road => road.competingPaths ?? []);
  const ambiguousCarriageway = competingPaths.some(path => {
    const alternative = nearestOnPath(point, path);
    return alternative && alternative.distanceM - best.distanceM <= ambiguityM;
  });
  const uncertain = ambiguousCarriageway || (candidates[1] && candidates[1].distanceM - best.distanceM <= ambiguityM);
  return {
    original: point,
    snapped: best.point,
    roadId: best.roadId,
    chainageM: best.chainageM,
    distanceM: best.distanceM,
    confidence: uncertain ? 'uncertain' as const : 'high' as const,
  };
}

function spatialCell(point: Point, size: number): [number, number, number] {
  const latitude = point[0] * radians;
  const longitude = point[1] * radians;
  const plane = earthRadiusM * Math.cos(latitude);
  return [
    Math.floor(plane * Math.cos(longitude) / size),
    Math.floor(plane * Math.sin(longitude) / size),
    Math.floor(earthRadiusM * Math.sin(latitude) / size),
  ];
}

export function dbscan<T extends { point: Point | null }>(events: T[], radiusM: number, minPoints: number) {
  if (!Number.isFinite(radiusM) || radiusM <= 0 || !Number.isInteger(minPoints) || minPoints < 2) {
    throw new RangeError('Use a positive radius in metres and a minimum of at least two points.');
  }
  const located = events.filter((event): event is T & { point: Point } => event.point !== null);
  const cells = new Map<string, number[]>();
  const cellKeys = located.map((event, index) => {
    const cell = spatialCell(event.point, radiusM);
    const key = cell.join(',');
    const bucket = cells.get(key);
    if (bucket) bucket.push(index);
    else cells.set(key, [index]);
    return cell;
  });
  const neighbours = (index: number) => {
    const [x, y, z] = cellKeys[index];
    const matches: number[] = [];
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dz = -1; dz <= 1; dz++) {
          const bucket = cells.get([x + dx, y + dy, z + dz].join(','));
          for (const candidate of bucket ?? []) {
            if (distanceM(located[index].point, located[candidate].point) <= radiusM) matches.push(candidate);
          }
        }
      }
    }
    return matches;
  };

  const clusterIds = new Int32Array(located.length).fill(-2);
  const clusters: T[][] = [];
  for (let index = 0; index < located.length; index++) {
    if (clusterIds[index] !== -2) continue;
    const initial = neighbours(index);
    if (initial.length < minPoints) {
      clusterIds[index] = -1;
      continue;
    }
    const clusterId = clusters.length;
    const cluster = [located[index]];
    clusters.push(cluster);
    clusterIds[index] = clusterId;
    const queue = [...initial];
    const queued = new Set(queue);
    for (let cursor = 0; cursor < queue.length; cursor++) {
      const candidate = queue[cursor];
      if (clusterIds[candidate] >= 0) continue;
      const wasUnvisited = clusterIds[candidate] === -2;
      clusterIds[candidate] = clusterId;
      cluster.push(located[candidate]);
      if (!wasUnvisited) continue;
      const adjoining = neighbours(candidate);
      if (adjoining.length >= minPoints) {
        for (const neighbor of adjoining) {
          if (queued.has(neighbor) || clusterIds[neighbor] >= 0) continue;
          queued.add(neighbor);
          queue.push(neighbor);
        }
      }
    }
  }
  return {
    clusters,
    noise: located.filter((_, index) => clusterIds[index] === -1),
    unlocated: events.filter(event => event.point === null),
  };
}
