export const AS_OF = "2026-12-08";
export const MAPPING_VERSION = "crash-canonical-v1";
export const KOLKATA = "Asia/Kolkata";

export type Point = [lat: number, lon: number];
export type Severity = "fatal" | "grievous" | "minor" | "no_injury" | "unknown";
export const SEVERITIES: Severity[] = ["fatal", "grievous", "minor", "no_injury", "unknown"];
export type Status = "synthetic" | "public-reference" | "authorized-private";
export type Provenance = {
  status: Status;
  source: string;
  coverageStart: string | null;
  coverageEnd: string | null;
  importedAt: string;
  mappingVersion: string;
  parameters: Record<string, string | number | boolean>;
};
export type RoadMatch = {
  roadId: string;
  original: Point;
  snapped: Point;
  chainageM: number;
  distanceM: number;
  confidence: "high" | "uncertain";
};
export type Road = { id: string; name: string; isNationalHighway: boolean; path: Point[] };
export type Facility = { id: string; name: string; point: Point; source: string; capability: "unknown" };

export type Crash = {
  id: string;
  sourceId: string;
  occurredAt: string;
  point: Point | null;
  match: RoadMatch | null;
  policeStation: string;
  roadUsers: string[];
  collisionType: string;
  weather: string;
  light: string;
  reportedSeverity: Severity | null;
  severity: Severity;
  deaths: number | null;
  seriousInjuries: number | null;
  minorInjuries: number | null;
  flags: string[];
  batchId: string;
  sourceRow: number | null;
  period: "historical" | "current" | "outside-demo";
};
export type Site = {
  id: string;
  name: string;
  context: "highway" | "market" | "junction" | "non-NH";
  point: Point;
  roadId: string | null;
  reason: string;
  scopeM: number;
  verification: "synthetic" | "pending" | "field-verified";
};
export const CARE_STAGES = [
  "crash", "call", "dispatch", "sceneArrival", "sceneDeparture",
  "firstHospital", "referralDeparture", "definitiveCare",
] as const;
export type CareStage = typeof CARE_STAGES[number];
export type CareTimes = Record<CareStage, string | null>;
export type Outcome = "reached_care" | "death_before_care" | "death_after_care" | "unknown";
export type Within60Status = "achieved" | "not_achieved" | "unknown";
export type CareEpisode = {
  id: string;
  crashId: string;
  eligible: boolean;
  source: string;
  confidence: "high" | "uncertain";
  times: CareTimes;
  definitiveCareVerified: boolean;
  outcome: Outcome;
  outcomeVerified: boolean;
  within60Status: Within60Status;
  within60Evidence: string;
};
export const AUDIT_ITEMS = [
  "Sight distance", "Signs", "Markings", "Shoulders", "Crossings", "Lighting", "Parking",
  "Lane transitions", "Work zones", "Night/fog visibility",
] as const;
export type Audit = {
  id: string;
  siteId: string;
  period: "day" | "night";
  observedAt: string;
  status: "draft" | "needs-review" | "reviewed";
  observations: Record<string, string>;
  notes: string;
  conflictCount: number | null;
  durationMinutes: number | null;
};
export type SpeedCalibration = {
  distanceM: number;
  source: string;
  gateA?: [number, number, number, number];
  gateB?: [number, number, number, number];
};
export type SpeedMeasurement = {
  id: string;
  vehicleClass: string;
  gateASeconds: number | null;
  gateBSeconds: number | null;
  speedKmh: number | null;
  excluded: boolean;
  reason: string;
};
export type SpeedSurvey = {
  id: string;
  siteId: string;
  label: string;
  collectedAt: string;
  calibration: SpeedCalibration;
  measurements: SpeedMeasurement[];
  provenance: Provenance;
};
export const ACTION_STATUSES = ["proposed", "approved", "in_progress", "completed", "verified", "cancelled"] as const;
export type ActionStatus = typeof ACTION_STATUSES[number];
export type ActionHistory = {
  at: string;
  kind: "created" | "updated" | "rescheduled" | "completed" | "completion-corrected" | "reopened" | "cancelled";
  detail: string;
  completionDate?: string;
};
export type Action = {
  id: string;
  siteId: string;
  issue: string;
  evidence: string;
  remedy: string;
  leadAgency: string;
  supportingAgencies: string[];
  ownershipVerified: boolean;
  priority: "high" | "medium" | "low";
  costTier: "low" | "medium" | "high";
  originalDueDate: string;
  dueDate: string;
  reviewDate: string;
  status: ActionStatus;
  completedAt: string | null;
  closureEvidence: string;
  closureReview: string;
  history: ActionHistory[];
};
export type ImportIssue = {
  field: string;
  kind: "completeness" | "validity" | "contradiction" | "location" | "duplicate" | "privacy";
  message: string;
};
export type ImportRow = {
  sourceRow: number;
  disposition: "accepted" | "quarantined" | "duplicate" | "review" | "excluded";
  crash: Crash | null;
  values: Record<string, string>;
  errors: ImportIssue[];
  warnings: ImportIssue[];
  decision?: string;
};
export type ImportBatch = {
  id: string;
  fingerprint: string;
  provenance: Provenance;
  rows: ImportRow[];
  accepted: number;
  quarantined: number;
  duplicates: number;
  excluded: number;
  discardedColumns: string[];
};
export type Dataset = {
  provenance: Provenance;
  crashes: Crash[];
  episodes: CareEpisode[];
  sites: Site[];
  audits: Audit[];
  surveys: SpeedSurvey[];
  actions: Action[];
  batches: ImportBatch[];
};
export type Filters = { start: string; end: string; road: string; policeStation: string; severity: Severity | ""; roadUser: string };
export type Weights = { fatal: number; grievous: number; minor: number };

const dateFormat = new Intl.DateTimeFormat("en-CA", {
  timeZone: KOLKATA, year: "numeric", month: "2-digit", day: "2-digit",
});
const dateTimeFormat = new Intl.DateTimeFormat("en-IN", {
  timeZone: KOLKATA, dateStyle: "medium", timeStyle: "short",
});

export function kolkataDate(iso: string): string {
  const value = Date.parse(iso);
  if (!Number.isFinite(value)) return "";
  const parts = dateFormat.formatToParts(value);
  const get = (key: string) => parts.find((part) => part.type === key)?.value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}

export function formatTime(iso: string | null): string {
  if (!iso || !Number.isFinite(Date.parse(iso))) return "Unavailable";
  return dateTimeFormat.format(Date.parse(iso));
}

export function normalizeSeverity(deaths: number | null, serious: number | null, minor: number | null): Severity {
  if (deaths === null) return "unknown";
  if (deaths > 0) return "fatal";
  if (serious === null) return "unknown";
  if (serious > 0) return "grievous";
  if (minor === null) return "unknown";
  return minor > 0 ? "minor" : "no_injury";
}
