import { dbscan } from "../geo/spatial";
import { screenNationalHighways } from "./analysis";
import { DEMO_ROADS } from "./fixtures";
import type { Crash, Point } from "./model";

export type AnalysisRequest =
  | { type: "screen"; crashes: Crash[]; completeCoverage: boolean }
  | { type: "cluster"; points: { point: Point | null }[]; radius: number; minimum: number };

export type AnalysisResponse =
  | { type: "screen"; result: ReturnType<typeof screenNationalHighways> }
  | { type: "cluster"; result: { sizes: number[]; sensitivityCount: number; noise: number } }
  | { type: "error"; message: string };

self.onmessage = (event: MessageEvent<AnalysisRequest>) => {
  const request = event.data;
  let response: AnalysisResponse;
  try {
    if (request.type === "screen") {
      response = { type: "screen", result: screenNationalHighways(request.crashes, DEMO_ROADS, { completeCoverage: request.completeCoverage }) };
    } else {
      const { points, radius, minimum } = request;
      const result = dbscan(points, radius, minimum);
      response = { type: "cluster", result: {
        sizes: result.clusters.map(({ length }) => length),
        sensitivityCount: dbscan(points, radius * 1.25, minimum).clusters.length,
        noise: result.noise.length,
      } };
    }
  } catch (error) {
    response = { type: "error", message: error instanceof Error ? error.message : "Spatial analysis failed." };
  }
  self.postMessage(response);
};
