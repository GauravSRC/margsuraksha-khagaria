import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildGraph, corridorSegment, dbscan, distanceM, routeFacilities, snapPoint } from '../src/lib/geo';
import { validateTrackerRun } from '../src/lib/geo/tracker';
import type { Facility, Point, RoadExtract } from '../src/lib/geo';
import corridors from '../src/lib/geo/khagaria-corridors.json';

const oneWay = {
  id: 'oneway', nodes: ['left', 'middle', 'right'],
  tags: { highway: 'residential', oneway: 'yes' },
};
const bridge = {
  id: 'bridge', nodes: ['south', 'north'],
  tags: { highway: 'residential', bridge: 'yes', layer: '1' },
};
const fixture: RoadExtract = {
  metadata: { kind: 'schematic', source: 'Hand-constructed topology fixture', bounds: [-1, -1, 1, 1], extractedAt: '2026-12-08' },
  nodes: {
    left: [0, 0], middle: [0, .01], right: [0, .02],
    south: [-.01, .01], north: [.01, .01],
    reverseStart: [0, .02], reverseEnd: [.01, .02],
  },
  ways: [oneWay, bridge, { id: 'reverse', nodes: ['reverseStart', 'reverseEnd'], tags: { highway: 'residential', oneway: '-1' } }],
  facilities: [],
};
const facility = (id: string, point: Point): Facility => ({ id, point, name: id, osmType: 'schematic', osmId: '', capability: 'unknown' });

describe('metric spatial analysis', () => {
  it('uses a metric radius, keeps boundary density and separates missing coordinates', () => {
    const points: { id: string; point: Point | null }[] = [
      { id: 'a', point: [25, 86] }, { id: 'b', point: [25.0004, 86] },
      { id: 'c', point: [25.0008, 86] }, { id: 'far', point: [25.005, 86] },
      { id: 'missing', point: null },
    ];
    expect(distanceM(points[0].point!, points[1].point!)).toBeCloseTo(44.478, 2);
    expect(dbscan(points, 46, 3).clusters.map(cluster => cluster.map(point => point.id).sort())).toEqual([['a','b','c']]);
    expect(dbscan(points, 46, 3).noise.map(point => point.id)).toEqual(['far']);
    expect(dbscan(points, 40, 3).unlocated).toEqual([points[4]]);
    expect(dbscan(points, 40, 3).clusters).toEqual([]);
  });

  it('retains original placement and excludes a snap beyond the limit', () => {
    const a = { id: 'a', name: 'A', isNationalHighway: true, path: [[0, 0], [0, .02]] as Point[] };
    const b = { ...a, id: 'b', path: [[.0001, 0], [.0001, .02]] as Point[] };
    const point: Point = [.000045, .01];
    const result = snapPoint(point, [a, b]);
    expect(result).toMatchObject({ original: point, snapped: [0, .01], roadId: 'a', confidence: 'uncertain' });
    expect(result?.chainageM).toBeCloseTo(1111.95, 1);
    expect(result?.distanceM).toBeCloseTo(5, 1);
    expect(snapPoint(point, [{ ...a, competingPaths: [b.path] }])?.confidence).toBe('uncertain');
    expect(snapPoint([.01, .01], [a, b])).toBeNull();
    const line = corridorSegment(a.path, 500, 1000);
    expect(distanceM(line[0], line.at(-1)!)).toBeCloseTo(500, 2);
  });
});

describe('mapped motor-vehicle topology', () => {
  it('honors signed one-way tags and leaves an unconnected bridge crossing disconnected', () => {
    const graph = buildGraph(fixture, { residential: 30 });
    const result = routeFacilities(graph, [0, .005], [
      facility('behind one-way', [0, .001]),
      facility('forward', [0, .015]),
      facility('crossing bridge', [.001, .01]),
      facility('far off roads', [.5, .5]),
    ]);
    expect(result.fastest?.facility.id).toBe('forward');
    expect(result.fastest?.minutes).toBeCloseTo(2.2239, 3); // 1.112 km at 30 km/h
    expect(result.facilities.map(row => [row.facility.id, row.status])).toEqual([
      ['forward', 'reachable'], ['behind one-way', 'disconnected'],
      ['crossing bridge', 'disconnected'], ['far off roads', 'off_network'],
    ]);
    expect(result.reachable[15].every(edge => edge.wayId === 'oneway')).toBe(true);
    expect(routeFacilities(graph, [.006, .02], [facility('reverse target', [.001, .02])]).fastest).not.toBeNull();
    expect(routeFacilities(graph, [.001, .02], [facility('wrong reverse', [.006, .02])]).fastest).toBeNull();
  });

  it('ranks reachable facilities by directed road time and clips each driving-time budget', () => {
    const network: RoadExtract = {
      ...fixture,
      nodes: { a: [0, 0], b: [0, .01], c: [.001, .01], d: [.001, 0], east: [0, .2] },
      ways: [
        { id: 'traverse', nodes: ['a', 'b', 'c', 'd'], tags: { highway: 'service' } },
        { id: 'fast', nodes: ['b', 'east'], tags: { highway: 'trunk' } },
        { id: 'private', nodes: ['a', 'd'], tags: { highway: 'service', access: 'private' } },
      ],
    };
    const graph = buildGraph(network, { service: 10, trunk: 30 });
    const result = routeFacilities(graph, [0, 0], [
      facility('straight-line nearest', [.001, .001]),
      facility('road-time fastest', [0, .012]),
    ]);
    expect(result.fastest?.facility.id).toBe('road-time fastest');
    expect(result.facilities[1].minutes).toBeGreaterThan(12);
    const fifteen = result.reachable[15].find(edge => edge.wayId === 'fast')!;
    const thirty = result.reachable[30].find(edge => edge.wayId === 'fast')!;
    const sixty = result.reachable[60].find(edge => edge.wayId === 'fast')!;
    expect(distanceM(fifteen.from, fifteen.to)).toBeCloseTo(4164.147, 0);
    expect(distanceM(thirty.from, thirty.to) - distanceM(fifteen.from, fifteen.to)).toBeCloseTo(7500, 1);
    expect(sixty.to).toEqual([0, .2]);
    expect(result.reachable[60].every(edge => edge.wayId !== 'private')).toBe(true);
  });

  it('defaults roundabouts forward and honors an explicit bidirectional override', () => {
    for (const oneway of [undefined, 'no']) {
      const tags = { highway: 'residential', junction: 'roundabout', ...(oneway ? { oneway } : {}) };
      const graph = buildGraph({ ...fixture, ways: [{ ...oneWay, tags }] });
      const result = routeFacilities(graph, [0, .015], [facility('reverse on roundabout', [0, .005])]);
      expect(result.facilities[0].status).toBe(oneway ? 'reachable' : 'disconnected');
    }
  });

  it('contains a real bounded extract and continuous curated corridors', () => {
    const extract = JSON.parse(readFileSync('public/khagaria-osm.json', 'utf8')) as RoadExtract;
    expect(extract.metadata.kind).toBe('public-reference');
    expect(extract.metadata.bounds).toEqual([25.465, 86.412, 25.573, 86.705]);
    expect(extract.metadata.referenceCounts).toMatchObject({ NH31: 9, NH231: 4 });
    expect(extract.facilities).toHaveLength(3);
    expect(corridors.every(road => road.path.length > 15)).toBe(true);
    const graph = buildGraph(extract);
    const mainRoad = corridors[0].path[85] as Point;
    const result = routeFacilities(graph, mainRoad, extract.facilities);
    expect(result.fastest?.minutes).toBeGreaterThan(0);
    expect(result.fastest?.facility.capability).toBe('unknown');
  });
});

function trackerFiles() {
  const read = (file: string) => readFileSync('public/tracker-fixture/' + file, 'utf8');
  return {
    manifest: JSON.parse(read('manifest.json')),
    tracks: JSON.parse(read('tracks.json')),
    summary: JSON.parse(read('summary.json')),
    csv: read('measurements.csv'),
  };
}

describe('reviewable local tracker outputs', () => {
  it('matches independently computed fixture speeds, exclusions and P85', () => {
    const { manifest, tracks, summary, csv } = trackerFiles();
    const run = validateTrackerRun(manifest, tracks, summary, csv);
    expect(run.manifest.kind).toBe('simulation');
    expect(run.measurements.map(item => item.speedKmh)).toEqual([36, 28.8, null]);
    expect(run.measurements[2].exclusionReason).toBe('wrong_crossing_direction');
    expect(run.summary).toEqual({ sampleSize: 2, p85Kmh: 34.92 });
  });

  it('rejects tampered arithmetic, missing measurement records and unverified timestamps', () => {
    const { manifest, tracks, summary, csv } = trackerFiles();
    expect(() => validateTrackerRun(manifest, tracks, summary, csv.replace(',36.0,', ',360,'))).toThrow(/inconsistent/);
    expect(() => validateTrackerRun(manifest, tracks, { ...summary, sampleSize: 3 }, csv)).toThrow(/summary/);
    expect(() => validateTrackerRun({ ...manifest, timingVerified: false }, tracks, summary, csv)).toThrow(/invalid timing/);
  });

  it('keeps a precomputed no-detection run empty and P85 unavailable', () => {
    const { manifest, summary, csv } = trackerFiles();
    const run = validateTrackerRun({
      ...manifest, kind: 'precomputed-inference', model: { ...manifest.model, sha256: 'a'.repeat(64) },
    }, { schemaVersion: 1, tracks: [] }, {
      ...summary, sampleSize: 0, excludedCount: 0, trackCount: 0, p85Kmh: null,
    }, csv.split(/\r?\n/)[0] + '\n');
    expect(run.tracks).toEqual([]);
    expect(run.measurements).toEqual([]);
    expect(run.summary).toEqual({ sampleSize: 0, p85Kmh: null });
  });
});
