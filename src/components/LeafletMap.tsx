"use client";

import { useEffect, useState } from "react";
import { CircleMarker, MapContainer, Polyline, Popup, TileLayer, useMap } from "react-leaflet";
import type { Point } from "@/lib/domain/model";
import type { MapProps } from "./geography";
import { Field } from "./ui";

function Center({ center, zoom }: { center: Point; zoom: number }) {
  const map = useMap();
  useEffect(() => { map.setView(center, zoom); }, [center, zoom, map]);
  return null;
}

export default function LeafletMap({ extract, points, lines = [], center = [25.505, 86.49], zoom = 12 }: MapProps) {
  const [tiles, setTiles] = useState(true);
  const [tilesFailed, setTilesFailed] = useState(false);
  const roads = new Map<string, Point[][]>();
  for (const way of extract?.ways ?? []) {
    const color = way.tags.ref ? "#648976" : "#a0b5a4";
    const shape = way.nodes.flatMap((id) => extract?.nodes[id] ? [extract.nodes[id]] : []);
    if (shape.length < 2) continue;
    const segments = roads.get(color) ?? [];
    segments.push(shape);
    roads.set(color, segments);
  }
  return <>
    <div className="map-frame" data-testid="road-map">
      <MapContainer center={center} zoom={zoom} preferCanvas scrollWheelZoom={false}>
        <Center center={center} zoom={zoom} />
        {tiles && !tilesFailed && <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>'
          url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
          eventHandlers={{ tileerror: () => setTilesFailed(true) }}
        />}
        {Array.from(roads, ([color, segments]) => <Polyline key={color} positions={segments} pathOptions={{ color, weight: 1.6, opacity: .67, interactive: false }} />)}
        {lines.map((line) => <Polyline key={line.id} positions={line.shapes} pathOptions={{ color: line.color, weight: line.weight ?? 3, opacity: .9, interactive: false }} />)}
        {points.map((marker) => <CircleMarker key={marker.id} center={marker.point} radius={marker.href ? 6 : 4} pathOptions={{ color: marker.color, fillColor: marker.color, fillOpacity: .8, weight: 1 }}>
          <Popup><strong>{marker.label}</strong>{marker.href && <><br /><a href={marker.href}>Open site dossier</a></>}</Popup>
        </CircleMarker>)}
      </MapContainer>
    </div>
    <div className="map-legend">
      <Field label="OSM basemap"><input aria-label="OSM basemap" type="checkbox" checked={tiles} onChange={(event) => { setTiles(event.target.checked); setTilesFailed(false); }} /></Field>
      {tilesFailed && <span role="status">Basemap tiles unavailable. Bundled geometry is active.</span>}
      {extract?.metadata.kind === "public-reference" && <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors · ODbL</a>}
    </div>
  </>;
}
