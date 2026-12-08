"use client";

import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import type { RoadExtract } from "@/lib/geo/types";
import type { Point } from "@/lib/domain/model";
import bundledCorridors from "@/lib/geo/khagaria-corridors.json";

export type MapPoint = { id: string; point: Point; label: string; color: string; href?: string };
export type MapLine = { id: string; shapes: Point[][]; color: string; weight?: number };
export type MapProps = { extract: RoadExtract | null; points: MapPoint[]; lines?: MapLine[]; center?: Point; zoom?: number };

export const RoadMap = dynamic(() => import("./LeafletMap"), {
  ssr: false,
  loading: () => <div className="map-frame" style={{minHeight: 280}} role="status">Loading map…</div>,
});

let localExtract: Promise<RoadExtract> | undefined;

export function useGeography() {
  const [extract, setExtract] = useState<RoadExtract | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    localExtract ??= fetch("/khagaria-osm.json").then((response) => {
      if (!response.ok) throw new Error("Bundled road geometry could not be loaded.");
      return response.json() as Promise<RoadExtract>;
    });
    localExtract.then((data) => { if (active) setExtract(data); }, (failure: Error) => {
      if (active) setError(failure.message);
    });
    return () => { active = false; };
  }, []);
  return { extract, error };
}

export function GeometryImage({ extract, points, lines = [], center }: MapProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const context = canvas.current?.getContext("2d");
    if (!context) return;
    const width = 1000;
    const height = 340;
    const minLat = center ? center[0] - .014 : extract?.metadata.bounds[0] ?? 25.43;
    const maxLat = center ? center[0] + .014 : extract?.metadata.bounds[2] ?? 25.59;
    const minLon = center ? center[1] - .026 : extract?.metadata.bounds[1] ?? 86.37;
    const maxLon = center ? center[1] + .026 : extract?.metadata.bounds[3] ?? 86.61;
    const x = (point: Point) => 18 + (point[1] - minLon) * (width - 36) / (maxLon - minLon);
    const y = (point: Point) => 12 + (maxLat - point[0]) * (height - 24) / (maxLat - minLat);
    context.fillStyle = "#edf3eb";
    context.fillRect(0, 0, width, height);
    function path(shape: Point[], color: string, weight: number) {
      if (!context || shape.length < 2) return;
      context.beginPath();
      context.moveTo(x(shape[0]), y(shape[0]));
      for (const coord of shape.slice(1)) context.lineTo(x(coord), y(coord));
      context.lineWidth = weight;
      context.strokeStyle = color;
      context.stroke();
    }
    for (const way of extract?.ways ?? []) {
      const coords = way.nodes.flatMap((id) => extract?.nodes[id] ? [extract.nodes[id]] : []);
      path(coords, way.tags.ref ? "#788f79" : "#b5c5b2", way.tags.ref ? 2.5 : 1);
    }
    if (!extract) {
      for (const road of bundledCorridors) path(road.path as Point[], "#788f79", road.isNationalHighway ? 2.5 : 1);
    }
    for (const line of lines) for (const shape of line.shapes) path(shape, line.color, line.weight ?? 2);
    for (const marker of points) {
      context.beginPath();
      context.arc(x(marker.point), y(marker.point), 4, 0, 2 * Math.PI);
      context.fillStyle = marker.color;
      context.fill();
    }
    context.font = "15px Arial";
    context.fillStyle = "#304b3c";
    context.fillText(!extract || extract.metadata.kind === "public-reference" ? "© OpenStreetMap contributors (ODbL) · Synthetic event overlay" : "Synthetic site geometry", 16, height - 12);
  }, [extract, points, lines, center]);
  return <canvas ref={canvas} className="report-map" width={1000} height={340} role="img" aria-label="Report geometry showing selected site or district road network and observations" />;
}
