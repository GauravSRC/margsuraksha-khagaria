import Papa from "papaparse";
import { z } from "zod";
import {
  AS_OF, MAPPING_VERSION, SEVERITIES, kolkataDate, normalizeSeverity,
  type Crash, type Dataset, type ImportBatch, type ImportIssue, type ImportRow, type Point, type RoadMatch, type Severity,
} from "./model";

export const MAX_BYTES = 5 * 1024 * 1024;
export const MAX_ROWS = 10_000;

export const CANONICAL_FIELDS = [
  "source_id", "occurred_at", "latitude", "longitude", "police_station", "road_users",
  "collision_type", "weather", "light", "reported_severity", "fatalities", "serious_injuries", "minor_injuries",
] as const;

export type CanonicalField = typeof CANONICAL_FIELDS[number];
export type FieldMapping = Partial<Record<CanonicalField, string>>;
export const CSV_TEMPLATE = [
  CANONICAL_FIELDS.join(","),
  "TEST-701,2025-10-07T20:18:00,25.502,86.472,Pilot station,motorcycle|truck,Side impact,Clear,Night,grievous,0,1,0",
].join("\r\n") + "\r\n";

type ParsedRow = { sourceRow: number; cells: string[]; errors: string[] };
export type InspectedCsv = {
  headers: string[];
  rows: ParsedRow[];
  defaultMapping: FieldMapping;
  discardedColumns: string[];
  errors: string[];
  fingerprint: string;
};

const privateHeader = /(?:^|_)(?:name|naam|contact|phone|mobile|telephone|email|e_mail|aadhaar|aadhar|address|registration|reg_no|number_plate|vehicle_no|vehicle_number|licence|license|dob|birth_date|pin_code|postal_code|victim|patient|driver|owner)(?:_|$)/i;
const plainId = z.string().min(1).max(100).regex(/^[a-zA-Z0-9][a-zA-Z0-9_.:-]*$/);
const piiPattern = /(?:\d[\s-]?){8,}|\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b/i;
const aliases: Partial<Record<CanonicalField, string[]>> = {
  source_id: ["crash_id", "event_id", "sourceid"], occurred_at: ["timestamp", "crash_time", "occurrence_time", "occurredat"],
  latitude: ["lat"], longitude: ["lon", "lng"], fatalities: ["deaths"], police_station: ["station"], road_users: ["users"],
  serious_injuries: ["grievous_injuries"], reported_severity: ["severity"], minor_injuries: ["slight_injuries"],
};

function normalizedHeader(name: string) {
  return name.trim().replace(/([a-z])([A-Z])/g, "$1_$2").toLowerCase().replace(/[^a-z0-9]+/g, "_");
}

function safeHeader(name: string) {
  return name.length <= 90 && !piiPattern.test(name) && !/[\p{Cc}\p{Cf}]/u.test(name);
}

function hashText(text: string): string {
  let first = 2166136261;
  let second = 0x9e3779b9;
  for (let index = 0; index < text.length; index++) {
    const code = text.charCodeAt(index);
    first = Math.imul(first ^ code, 16777619);
    second = Math.imul(second ^ code, 2246822519);
  }
  return (first >>> 0).toString(16).padStart(8, "0") + (second >>> 0).toString(16).padStart(8, "0");
}

function countLineBreaks(text: string) {
  return text.match(/\r\n|\n|\r/g)?.length ?? 0;
}

export function inspectCsv(text: string): InspectedCsv {
  const result: InspectedCsv = { headers: [], rows: [], defaultMapping: {}, discardedColumns: [], errors: [], fingerprint: "" };
  if (new TextEncoder().encode(text).byteLength > MAX_BYTES) {
    result.errors.push("The file exceeds the 5 MB limit.");
    return result;
  }
  const content = text.replace(/^\uFEFF/, "");
  let sourceLine = 1;
  let cursor = 0;
  let headerRow: string[] | null = null;
  const rejectedIndexes = new Set<number>();
  Papa.parse<string[]>(content, {
    delimiter: ",",
    step({ data: cells, errors, meta }, parser) {
      const row = sourceLine;
      sourceLine += countLineBreaks(content.slice(cursor, meta.cursor));
      cursor = meta.cursor;
      if (cells.length === 1 && !cells[0].trim() && !errors.length) return;
      if (headerRow === null) {
        headerRow = cells.map((name) => name.trim());
        if (errors.length) result.errors.push("The header is malformed.");
        for (const [index, name] of headerRow.entries()) {
          if (!name || !safeHeader(name) || privateHeader.test(normalizedHeader(name))) {
            rejectedIndexes.add(index);
            result.discardedColumns.push(safeHeader(name) && name ? name : "Column " + (index + 1));
          }
        }
        result.headers = headerRow.flatMap((name, index) => rejectedIndexes.has(index) ? [] : [name]);
        const normalized = result.headers.map(normalizedHeader);
        if (new Set(normalized).size !== normalized.length) result.errors.push("Header columns must be unique.");
        for (const field of CANONICAL_FIELDS) {
          const index = normalized.findIndex((name) => name === field || aliases[field]?.includes(name));
          if (index >= 0) result.defaultMapping[field] = result.headers[index];
        }
        return;
      }
      if (result.rows.length >= MAX_ROWS) {
        result.errors.push("The file exceeds the 10,000 row limit.");
        parser.abort();
        return;
      }
      const messages = errors.map((error) => error.message);
      if (cells.length !== headerRow.length) messages.push("Row column count does not match the header.");
      result.rows.push({
        sourceRow: row,
        cells: Array.from({ length: headerRow.length }, (_, index) => cells[index] ?? "")
          .filter((_, index) => !rejectedIndexes.has(index)),
        errors: messages,
      });
    },
  });
  if (!result.headers.length) result.errors.push("No usable headers were found.");
  if (!result.rows.length) result.errors.push("No data rows were found.");
  if (!result.errors.length) result.fingerprint = hashText(JSON.stringify([result.headers, result.rows]));
  return result;
}

export type ImportOptions = {
  timezone: "Asia/Kolkata" | "UTC";
  source: string;
  existingCrashes: Crash[];
  importedAt?: string;
  snap?: (point: Point) => RoadMatch | null;
};

const isoTimestamp = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})?$/;

export function parseImportTimestamp(value: string, timezone: ImportOptions["timezone"]): string | null {
  const match = isoTimestamp.exec(value);
  if (!match) return null;
  const [, yyyy, mm, dd, hh, min, ss = "00", milliseconds = "", explicitZone] = match;
  const date = new Date(yyyy + "-" + mm + "-" + dd + "T00:00:00Z");
  if (!Number.isFinite(+date) || date.toISOString().slice(0, 10) !== yyyy + "-" + mm + "-" + dd
    || Number(hh) > 23 || Number(min) > 59 || Number(ss) > 59) return null;
  const zone = explicitZone ?? (timezone === "Asia/Kolkata" ? "+05:30" : "Z");
  const parsed = Date.parse(yyyy + "-" + mm + "-" + dd + "T" + hh + ":" + min + ":" + ss + milliseconds + zone);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : null;
}

function safeText(value: string) {
  return value.length <= 120 && !piiPattern.test(value) && !/[\p{Cc}\p{Cf}]/u.test(value) ? value : "";
}

function duplicateKey(crash: Crash) {
  if (!crash.point || !crash.policeStation) return null;
  return [
    crash.occurredAt.slice(0, 16), crash.policeStation.toLowerCase(),
    crash.point[0].toFixed(4), crash.point[1].toFixed(4),
  ].join("|");
}

export function validateImport(input: InspectedCsv, mapping: FieldMapping, options: ImportOptions): ImportBatch {
  if (input.errors.length) throw new Error(input.errors.join(" "));
  const mappedHeaders = CANONICAL_FIELDS.flatMap((field) => mapping[field] ? [mapping[field]] : []);
  if (new Set(mappedHeaders).size !== mappedHeaders.length) throw new Error("Each source column may be mapped only once.");
  if (mappedHeaders.some((name) => !input.headers.includes(name))) throw new Error("A mapped source column no longer exists.");
  if (!mapping.source_id || !mapping.occurred_at) throw new Error("Map source identity and occurrence time to validate the CSV.");

  const mappedFields = CANONICAL_FIELDS.map((field) => [field, mapping[field] ?? ""]);
  const fingerprint = hashText(JSON.stringify([input.headers, input.rows, mappedFields, options.timezone]));
  const id = "import-" + fingerprint;
  const existingIds = new Set(options.existingCrashes.map(({ sourceId }) => sourceId));
  const duplicateKeys = new Set(options.existingCrashes.map(duplicateKey));
  const index = new Map(input.headers.map((name, position) => [name, position]));

  const rows = input.rows.map(({ sourceRow, cells, errors: structuralErrors }): ImportRow => {
    const warnings: ImportIssue[] = [];
    const errors: ImportIssue[] = structuralErrors.map((message) => ({ field: "row", kind: "validity", message }));
    const values: Record<string, string> = {};
    const redacted = new Set<CanonicalField>();
    for (const field of CANONICAL_FIELDS) {
      const name = mapping[field];
      if (!name) continue;
      const raw = cells[index.get(name)!].trim();
      const allowNumericEvidence = ["latitude", "longitude", "fatalities", "serious_injuries", "minor_injuries", "occurred_at"].includes(field)
        && /^[0-9.+:TZ -]{1,45}$/.test(raw);
      values[field] = allowNumericEvidence ? raw : safeText(raw);
      if (raw && !values[field]) {
        redacted.add(field);
        warnings.push({ field, kind: "privacy", message: "Potential identifier, control character or oversized field discarded." });
      }
    }
    const get = (field: CanonicalField) => values[field] ?? "";
    const sourceId = get("source_id");
    if (!plainId.safeParse(sourceId).success) {
      errors.push({ field: "source_id", kind: sourceId ? "validity" : "completeness", message: "A stable pseudonymous source ID is required." });
    }
    const occurredAt = parseImportTimestamp(get("occurred_at"), options.timezone);
    if (!occurredAt) {
      errors.push({
        field: "occurred_at", kind: get("occurred_at") ? "validity" : "completeness",
        message: "A valid occurrence timestamp is required, such as 2025-08-31T15:45:00.",
      });
    }
    const parseCount = (field: "fatalities" | "serious_injuries" | "minor_injuries") => {
      const value = get(field);
      if (redacted.has(field)) {
        errors.push({ field, kind: "validity", message: "The supplied count is not a valid whole number." });
        return null;
      }
      if (!value) {
        warnings.push({ field, kind: "completeness", message: "Unknown casualty count." });
        return null;
      }
      const quantity = Number(value);
      if (!/^\d+$/.test(value) || !Number.isSafeInteger(quantity) || quantity > 10_000) {
        errors.push({ field, kind: "validity", message: "Count must be a whole number from 0 to 10,000 or blank." });
        return null;
      }
      return quantity;
    };
    const deaths = parseCount("fatalities");
    const seriousInjuries = parseCount("serious_injuries");
    const minorInjuries = parseCount("minor_injuries");
    const severity = normalizeSeverity(deaths, seriousInjuries, minorInjuries);
    const reported = get("reported_severity").toLowerCase().replace(/[\s-]+/g, "_") as Severity;
    const reportedSeverity = SEVERITIES.includes(reported) ? reported : null;
    if (reported && !reportedSeverity) {
      warnings.push({ field: "reported_severity", kind: "validity", message: "Unrecognized severity label discarded." });
    }
    const contradicts = !!reportedSeverity && reportedSeverity !== "unknown" && (
      (severity !== "unknown" && reportedSeverity !== severity)
      || (reportedSeverity === "fatal" && deaths === 0)
      || (reportedSeverity === "grievous" && seriousInjuries === 0)
      || (reportedSeverity === "minor" && minorInjuries === 0)
      || (reportedSeverity === "no_injury" && ((seriousInjuries ?? 0) > 0 || (minorInjuries ?? 0) > 0))
    );
    if (contradicts) {
      warnings.push({ field: "reported_severity", kind: "contradiction", message: "Reported severity conflicts with casualty evidence. Counts determine the analytical class." });
    }
    const lat = get("latitude");
    const lon = get("longitude");
    const decimal = /^[-+]?(?:\d+(?:\.\d*)?|\.\d+)$/;
    const point: Point | null = decimal.test(lat) && decimal.test(lon) && Math.abs(+lat) <= 90 && Math.abs(+lon) <= 180 ? [+lat, +lon] : null;
    if (!point) warnings.push({ field: "coordinates", kind: lat && lon ? "validity" : "completeness", message: "Unusable coordinates. Event can be imported without a canonical location." });

    if (errors.length || !occurredAt) return { sourceRow, disposition: "quarantined", crash: null, values, errors, warnings };
    if (existingIds.has(sourceId)) {
      errors.push({ field: "source_id", kind: "duplicate", message: "Exact source ID duplicate." });
      return { sourceRow, disposition: "duplicate", crash: null, values, errors, warnings };
    }
    const match = point && options.snap ? options.snap(point) : null;
    if (point && options.snap && !match) warnings.push({ field: "coordinates", kind: "location", message: "No road within the match distance." });
    if (match?.confidence === "uncertain") warnings.push({ field: "coordinates", kind: "location", message: "Road match is uncertain and excluded from highway screening." });
    const date = kolkataDate(occurredAt);
    const period = date >= "2023-01-01" && date <= "2025-12-31" ? "historical"
      : date >= "2026-01-01" && date < AS_OF ? "current" : "outside-demo";
    const crash: Crash = {
      id: sourceId, sourceId, occurredAt, point, match, severity, reportedSeverity, deaths, seriousInjuries, minorInjuries,
      policeStation: get("police_station"), roadUsers: [...new Set(get("road_users").split("|").map((name) => name.trim().toLowerCase()).filter(Boolean))],
      collisionType: get("collision_type"), weather: get("weather"), light: get("light"), flags: [...new Set(warnings.map(({ kind }) => kind))],
      batchId: id, sourceRow, period,
    };
    const key = duplicateKey(crash);
    const suspected = key !== null && duplicateKeys.has(key);
    if (suspected) warnings.push({ field: "source_id", kind: "duplicate", message: "Another record has the same minute, station and rounded coordinates. Confirm if distinct." });
    if (key !== null) duplicateKeys.add(key);
    existingIds.add(sourceId);
    return { sourceRow, disposition: suspected ? "review" : "accepted", crash, values, errors, warnings };
  });
  const dates = rows.flatMap(({ crash }) => crash ? [kolkataDate(crash.occurredAt)] : []).sort();
  return {
    id, fingerprint, rows,
    provenance: {
      status: "synthetic", source: safeText(options.source.trim()) || "Visitor test CSV", coverageStart: dates[0] ?? null,
      coverageEnd: dates.at(-1) ?? null, importedAt: options.importedAt ?? new Date().toISOString(), mappingVersion: MAPPING_VERSION,
      parameters: {
        sourceTimezone: options.timezone,
        fieldMapping: JSON.stringify(Object.fromEntries(mappedFields)),
        candidateDuplicateRule: "same minute, station and coordinates rounded to four decimals",
      },
    },
    accepted: rows.filter((row) => row.disposition === "accepted").length,
    quarantined: rows.filter((row) => row.disposition === "quarantined").length,
    duplicates: rows.filter((row) => row.disposition === "duplicate").length,
    excluded: 0, discardedColumns: input.discardedColumns,
  };
}

export function commitImport(dataset: Dataset, preview: ImportBatch, decisions: Record<number, "include" | "exclude"> = {}): Dataset {
  if (dataset.batches.some((batch) => batch.fingerprint === preview.fingerprint)) return dataset;
  const ids = new Set(dataset.crashes.map((crash) => crash.sourceId));
  const accepted: Crash[] = [];
  const rows = preview.rows.map((row): ImportRow => {
    if (!row.crash) return row;
    if (row.disposition !== "accepted" && row.disposition !== "review") return row;
    const review = (decision: string) => [row.decision, decision].filter(Boolean).join(" ");
    if (ids.has(row.crash.sourceId)) return {
      ...row, crash: null, disposition: "duplicate", decision: review("Source ID already exists on confirmation."),
      errors: [...row.errors, { field: "source_id", kind: "duplicate", message: "Exact source ID duplicate." }],
    };
    const decision = decisions[row.sourceRow] ?? (row.disposition === "accepted" ? "include" : "exclude");
    if (decision !== "include") return { ...row, disposition: "excluded", decision: review(decisions[row.sourceRow] ? "Excluded by reviewer." : "Suspected duplicate awaiting review.") };
    ids.add(row.crash.sourceId);
    accepted.push(row.crash);
    return { ...row, disposition: "accepted", decision: review(row.disposition === "review" ? "Confirmed distinct by reviewer." : "Approved for import.") };
  });
  const batch = {
    ...preview, rows, accepted: accepted.length,
    quarantined: rows.filter((row) => row.disposition === "quarantined").length,
    duplicates: rows.filter((row) => row.disposition === "duplicate").length,
    excluded: rows.filter((row) => row.disposition === "excluded").length,
  };
  return { ...dataset, batches: [...dataset.batches, batch], crashes: [...dataset.crashes, ...accepted] };
}

export function csv(rows: unknown[][]): string {
  return rows.map((row) => row.map((value) => {
    let safe = value == null ? "" : String(value);
    if (typeof value === "string" && /^[\s\uFEFF]*[=+\-@\t\r\n]/.test(safe)) safe = "'" + safe;
    return '"' + safe.replace(/"/g, '""') + '"';
  }).join(",")).join("\r\n") + "\r\n";
}

export function qualityCsv(batch: ImportBatch, generatedAt = new Date().toISOString()): string {
  const { provenance } = batch;
  const source = [provenance.status, provenance.source, provenance.importedAt, provenance.mappingVersion];
  const metadata = [batch.id, provenance.coverageStart, provenance.coverageEnd, generatedAt];
  return csv([
    ["source_status", "source", "imported_at", "mapping_version", "source_row", "disposition", "errors", "warnings", "decision",
      "record_type", "batch_id", "coverage_start", "coverage_end", "generated_at", "validation_metadata"],
    [...source, null, null, null, null, null, "batch", ...metadata, JSON.stringify({
      accepted: batch.accepted, quarantined: batch.quarantined, duplicates: batch.duplicates, excluded: batch.excluded,
      discardedColumns: batch.discardedColumns, parameters: provenance.parameters,
    })],
    ...batch.rows.map((row) => [
      ...source,
      row.sourceRow, row.disposition,
      row.errors.map(({ field, message }) => field + ": " + message).join(" | "),
      row.warnings.map(({ field, message }) => field + ": " + message).join(" | "),
      row.decision, "source_row", ...metadata, null,
    ]),
  ]);
}
