export type Point = [latitude: number, longitude: number];

export type RoadTags = Record<string, string>;

export interface Corridor {
  id: string;
  name: string;
  isNationalHighway: boolean;
  path: Point[];
  originLabel?: string;
  historicalAliases?: string[];
  competingPaths?: Point[][];
}

export interface Facility {
  id: string;
  name: string;
  point: Point;
  osmType: string;
  osmId: string;
  capability: 'unknown';
}

export interface RoadExtract {
  nodes: Record<string, Point>;
  nodeTags?: Record<string, RoadTags>;
  ways: { id: string; nodes: string[]; tags: RoadTags }[];
  facilities: Facility[];
  metadata: {
    kind: 'public-reference' | 'schematic';
    source: string;
    bounds: [south: number, west: number, north: number, east: number];
    extractedAt: string;
    osmDataAsOf?: string;
    query?: string;
    attribution?: string;
    license?: string;
    referenceCounts?: Record<string, number>;
  };
}
