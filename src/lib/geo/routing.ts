import { distanceM, interpolate, projectOnSegment } from './spatial';
import type { Facility, Point, RoadExtract, RoadTags } from './types';

export const defaultSpeeds: Record<string, number> = {
  motorway: 70, trunk: 55, primary: 45, secondary: 38, tertiary: 32,
  unclassified: 25, residential: 22, living_street: 15, service: 15,
  motorway_link: 40, trunk_link: 35, primary_link: 30, secondary_link: 25, tertiary_link: 22,
};

const reachBudgets = [15, 30, 60] as const;
const denied = new Set(['no', 'private', 'agricultural', 'forestry', 'emergency', 'customers', 'delivery', 'permit']);

function motorAccess(tags: RoadTags): string | undefined {
  return tags.motorcar ?? tags.motor_vehicle ?? tags.vehicle ?? tags.access;
}

function barrierAllowed(tags: RoadTags | undefined): boolean {
  if (!tags) return true;
  const access = motorAccess(tags);
  if (access) return !denied.has(access);
  return !['bollard', 'block', 'cycle_barrier', 'bus_trap', 'stile'].includes(tags.barrier ?? '');
}

interface Segment {
  wayId: string;
  from: string;
  to: string;
  a: Point;
  b: Point;
  minutes: number;
  forward: boolean;
  reverse: boolean;
}

interface Edge {
  wayId: string;
  from: string;
  to: string;
  minutes: number;
}

export interface RoadGraph {
  nodes: Record<string, Point>;
  adjacent: Map<string, Edge[]>;
  segments: Segment[];
}

export interface FacilityRoute {
  facility: Facility;
  status: 'reachable' | 'disconnected' | 'off_network';
  minutes: number | null;
  path: Point[];
  snapDistanceM: number | null;
}

export interface ReachableEdge {
  wayId: string;
  from: Point;
  to: Point;
}

function directions(tags: RoadTags) {
  const value = tags.oneway?.toLowerCase();
  if (value === '-1' || value === 'reverse') return { forward: false, reverse: true };
  if (value === 'no' || value === '0' || value === 'false') return { forward: true, reverse: true };
  const forwardOnly = value === 'yes' || value === '1' || value === 'true'
    || tags.junction === 'roundabout' || tags.highway === 'motorway' || tags.highway === 'motorway_link';
  return { forward: true, reverse: !forwardOnly };
}

export function buildGraph(extract: RoadExtract, speeds: Record<string, number> = {}): RoadGraph {
  const adjacent = new Map<string, Edge[]>();
  const segments: Segment[] = [];
  const append = (edge: Edge) => {
    const outgoing = adjacent.get(edge.from);
    if (outgoing) outgoing.push(edge);
    else adjacent.set(edge.from, [edge]);
  };
  for (const way of extract.ways) {
    const highway = way.tags.highway;
    if (!Object.hasOwn(defaultSpeeds, highway) || denied.has(motorAccess(way.tags) ?? '')) continue;
    const speed = speeds[highway] ?? defaultSpeeds[highway];
    if (!Number.isFinite(speed) || speed <= 0) throw new RangeError(`Invalid planning speed for ${highway}.`);
    const direction = directions(way.tags);
    for (let index = 1; index < way.nodes.length; index++) {
      const from = way.nodes[index - 1];
      const to = way.nodes[index];
      const a = extract.nodes[from];
      const b = extract.nodes[to];
      if (!a || !b) continue;
      const metres = distanceM(a, b);
      if (metres === 0) continue;
      const minutes = metres * 0.06 / speed;
      // Gate access is conservative. A prohibited endpoint disconnects its adjacent segments.
      if (!barrierAllowed(extract.nodeTags?.[from]) || !barrierAllowed(extract.nodeTags?.[to])) continue;
      segments.push({ wayId: way.id, from, to, a, b, minutes, ...direction });
      if (direction.forward) append({ wayId: way.id, from, to, minutes });
      if (direction.reverse) append({ wayId: way.id, from: to, to: from, minutes });
    }
  }
  return { nodes: extract.nodes, adjacent, segments };
}

interface Attachment {
  segment: Segment;
  point: Point;
  fraction: number;
  distanceM: number;
}

function attach(graph: RoadGraph, point: Point, maxDistanceM: number): Attachment | null {
  let best: Attachment | null = null;
  for (const segment of graph.segments) {
    const candidate = projectOnSegment(point, segment.a, segment.b);
    if (candidate.distanceM <= maxDistanceM && (!best || candidate.distanceM < best.distanceM)) {
      best = { ...candidate, segment };
    }
  }
  return best;
}

interface QueueItem { node: string; minutes: number }

class MinQueue {
  private items: QueueItem[] = [];

  push(item: QueueItem) {
    let index = this.items.length;
    while (index > 0) {
      const parent = Math.floor((index - 1) / 2);
      if (this.items[parent].minutes <= item.minutes) break;
      this.items[index] = this.items[parent];
      index = parent;
    }
    this.items[index] = item;
  }

  pop(): QueueItem | undefined {
    const root = this.items[0];
    const last = this.items.pop();
    if (!last || this.items.length === 0) return root;
    let index = 0;
    while (index * 2 + 1 < this.items.length) {
      const left = index * 2 + 1;
      const right = left + 1;
      const child = right < this.items.length && this.items[right].minutes < this.items[left].minutes ? right : left;
      if (this.items[child].minutes >= last.minutes) break;
      this.items[index] = this.items[child];
      index = child;
    }
    this.items[index] = last;
    return root;
  }
}

function connectors(attachment: Attachment, role: 'origin' | 'destination'): QueueItem[] {
  const { segment, fraction } = attachment;
  const towardStart = role === 'origin' ? segment.reverse : segment.forward;
  const towardEnd = role === 'origin' ? segment.forward : segment.reverse;
  const result: QueueItem[] = [];
  if (towardStart || fraction === 0) result.push({ node: segment.from, minutes: segment.minutes * fraction });
  if (towardEnd || fraction === 1) result.push({ node: segment.to, minutes: segment.minutes * (1 - fraction) });
  return result;
}

function shortestPaths(graph: RoadGraph, origin: Attachment) {
  const distances = new Map<string, number>();
  const predecessors = new Map<string, string>();
  const queue = new MinQueue();
  for (const item of connectors(origin, 'origin')) {
    distances.set(item.node, item.minutes);
    queue.push(item);
  }
  let item = queue.pop();
  while (item) {
    if (distances.get(item.node) === item.minutes) {
      for (const edge of graph.adjacent.get(item.node) ?? []) {
        const minutes = item.minutes + edge.minutes;
        if (minutes < (distances.get(edge.to) ?? Infinity)) {
          distances.set(edge.to, minutes);
          predecessors.set(edge.to, item.node);
          queue.push({ node: edge.to, minutes });
        }
      }
    }
    item = queue.pop();
  }
  return { distances, predecessors };
}

function makeFacilityRoute(graph: RoadGraph, origin: Attachment | null, results: ReturnType<typeof shortestPaths> | null, facility: Facility, maxDistanceM: number): FacilityRoute {
  const target = attach(graph, facility.point, maxDistanceM);
  const unavailable = { facility, minutes: null, path: [], snapDistanceM: target?.distanceM ?? null };
  if (!target) return { ...unavailable, status: 'off_network' };
  if (!origin || !results) return { ...unavailable, status: 'disconnected' };

  let minutes = Infinity;
  let end: string | undefined;
  for (const connector of connectors(target, 'destination')) {
    const total = connector.minutes + (results.distances.get(connector.node) ?? Infinity);
    if (total < minutes) {
      minutes = total;
      end = connector.node;
    }
  }
  const directDifference = target.fraction - origin.fraction;
  const sameSegmentReachable = origin.segment === target.segment
    && (directDifference === 0 || (directDifference > 0 && origin.segment.forward) || (directDifference < 0 && origin.segment.reverse));
  if (sameSegmentReachable && Math.abs(directDifference) * origin.segment.minutes <= minutes) {
    return { facility, status: 'reachable', minutes: Math.abs(directDifference) * origin.segment.minutes,
      path: [origin.point, target.point], snapDistanceM: target.distanceM };
  }
  if (!end) return { ...unavailable, status: 'disconnected' };
  const reversed: Point[] = [];
  let node: string | undefined = end;
  while (node) {
    reversed.push(graph.nodes[node]);
    node = results.predecessors.get(node);
  }
  return {
    facility, status: 'reachable', minutes,
    path: [origin.point, ...reversed.reverse(), target.point],
    snapDistanceM: target.distanceM,
  };
}

function buildReachable(graph: RoadGraph, origin: Attachment | null, results: ReturnType<typeof shortestPaths> | null) {
  const reachable: Record<15 | 30 | 60, ReachableEdge[]> = { 15: [], 30: [], 60: [] };
  if (!origin || !results) return reachable;
  for (const budget of reachBudgets) {
    for (const segment of graph.segments) {
      const intervals: [number, number][] = [];
      const forward = (budget - (results.distances.get(segment.from) ?? Infinity)) / segment.minutes;
      const reverse = (budget - (results.distances.get(segment.to) ?? Infinity)) / segment.minutes;
      if (segment.forward && forward > 0) intervals.push([0, Math.min(1, forward)]);
      if (segment.reverse && reverse > 0) intervals.push([Math.max(0, 1 - reverse), 1]);
      if (segment === origin.segment) {
        const available = budget / segment.minutes;
        if (segment.forward) intervals.push([origin.fraction, Math.min(1, origin.fraction + available)]);
        if (segment.reverse) intervals.push([Math.max(0, origin.fraction - available), origin.fraction]);
      }
      const union: [number, number][] = [];
      for (const [start, end] of intervals.sort((a, b) => a[0] - b[0])) {
        if (end <= start) continue;
        const previous = union.at(-1);
        if (previous && start <= previous[1]) previous[1] = Math.max(previous[1], end);
        else union.push([start, end]);
      }
      for (const [start, end] of union) {
        reachable[budget].push({
          wayId: segment.wayId,
          from: interpolate(segment.a, segment.b, start),
          to: interpolate(segment.a, segment.b, end),
        });
      }
    }
  }
  return reachable;
}

export function routeFacilities(graph: RoadGraph, startPoint: Point, facilities: Facility[], options: { maxSnapDistanceM?: number } = {}) {
  const maxDistanceM = options.maxSnapDistanceM ?? 250;
  const origin = attach(graph, startPoint, maxDistanceM);
  const results = origin ? shortestPaths(graph, origin) : null;
  const routes = facilities.map(facility => makeFacilityRoute(graph, origin, results, facility, maxDistanceM))
    .sort((a, b) => (a.minutes ?? Infinity) - (b.minutes ?? Infinity));
  return {
    origin: origin ? { point: origin.point, distanceM: origin.distanceM } : null,
    fastest: routes.find(route => route.status === 'reachable') ?? null,
    facilities: routes,
    reachable: buildReachable(graph, origin, results),
  };
}
