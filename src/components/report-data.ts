import { burden, selectCrashes } from "@/lib/domain/analysis";
import { csv } from "@/lib/domain/import";
import { AS_OF, KOLKATA, type Dataset, type Filters, type Weights } from "@/lib/domain/model";

export function buildEvidenceExports(dataset: Dataset, filters: Filters, weights: Weights, generatedAt = new Date().toISOString()) {
  const records = selectCrashes(dataset.crashes, filters);
  const summary = burden(records, weights);
  const metadata = {
    label: "Synthetic interview demonstrator",
    source: dataset.provenance,
    batches: dataset.batches.filter((batch) => records.some((row) => row.batchId === batch.id)).map(({id, provenance}) => ({id, provenance})),
    asOf: AS_OF, generatedAt, timezone: KOLKATA, filters, weights,
    analysis: {
      scope: "Recorded distinct crash events",
      priority: "fatal events × fatal weight + grievous events × grievous weight + minor events × minor weight",
      ...summary, filteredOut: dataset.crashes.length - records.length,
      missingOriginalCoordinates: records.filter((row) => !row.point).length,
      uncertainMatches: records.filter((row) => row.match?.confidence === "uncertain").length,
    },
  };
  const csvText = csv([
    ["record_type", "status", "source_id", "occurred_at_utc", "lat", "lon", "matched_lat", "matched_lon", "road", "chainage_m", "snap_m", "match_confidence", "police_station", "road_users_involved", "collision_type", "weather", "light", "reported_severity", "severity", "deaths", "serious_injuries", "minor_injuries", "quality_flags", "batch_id", "source_row", "metadata"],
    ["report_metadata", "synthetic", ...Array(23).fill(""), JSON.stringify(metadata)],
    ...records.map((row) => [
      "crash", "synthetic", row.sourceId, row.occurredAt, row.point?.[0], row.point?.[1],
      row.match?.snapped[0], row.match?.snapped[1], row.match?.roadId, row.match?.chainageM, row.match?.distanceM, row.match?.confidence,
      row.policeStation, row.roadUsers.join("|"), row.collisionType, row.weather, row.light, row.reportedSeverity, row.severity,
      row.deaths, row.seriousInjuries, row.minorInjuries, row.flags.join("|"), row.batchId, row.sourceRow, "",
    ]),
  ]);
  const geojson = JSON.stringify({
    type: "FeatureCollection", metadata,
    features: records.map(({id, point, match, ...properties}) => ({
      type: "Feature", id,
      geometry: point ? {type:"Point", coordinates:[point[1], point[0]]} : null,
      properties: { ...properties, matchedCoordinates: match ? [match.snapped[1], match.snapped[0]] : null, road: match?.roadId,
        chainageM: match?.chainageM, snapDistanceM: match?.distanceM, matchConfidence: match?.confidence },
    })),
  }, null, 2);
  return { metadata, csv: csvText, geojson };
}
