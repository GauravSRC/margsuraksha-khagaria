import { burden, selectCrashes, siteCrashes } from "@/lib/domain/analysis";
import { csv } from "@/lib/domain/import";
import { AS_OF, KOLKATA, kolkataDate, type Dataset, type Filters, type Site, type Weights } from "@/lib/domain/model";

export function getEvidenceScope(dataset: Dataset, filters: Filters, weights: Weights, generatedAt: string, site?: Site) {
  const catchment = site ? siteCrashes(site, dataset.crashes) : dataset.crashes;
  const records = selectCrashes(catchment, filters);
  const summary = burden(records, weights);
  const batchIds = new Set(records.map((row) => row.batchId));
  let observedStart: string | null = null;
  let observedEnd: string | null = null;
  for (const row of records) {
    const date = kolkataDate(row.occurredAt);
    if (!date) continue;
    if (!observedStart || date < observedStart) observedStart = date;
    if (!observedEnd || date > observedEnd) observedEnd = date;
  }
  const metadata = {
    label: "Synthetic interview demonstrator",
    source: dataset.provenance,
    batches: dataset.batches.filter((batch) => batchIds.has(batch.id)).map(({id, provenance}) => ({id, provenance})),
    asOf: AS_OF, generatedAt, timezone: KOLKATA, filters, weights,
    analysis: {
      scope: site ? "Recorded distinct crash events within the example catchment" : "Recorded distinct crash events",
      siteId: site?.id ?? null,
      catchmentM: site?.scopeM ?? null,
      observedStart, observedEnd,
      priority: "fatal events × fatal weight + grievous events × grievous weight + minor events × minor weight",
      ...summary, filteredOut: catchment.length - records.length,
      missingOriginalCoordinates: records.filter((row) => !row.point).length,
      uncertainMatches: records.filter((row) => row.match?.confidence === "uncertain").length,
    },
  };
  return { records, metadata };
}

export function buildEvidenceExports(dataset: Dataset, filters: Filters, weights: Weights, generatedAt = new Date().toISOString()) {
  const { records, metadata } = getEvidenceScope(dataset, filters, weights, generatedAt);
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
