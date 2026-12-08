import { distanceM, pointAtChainage } from "../geo/spatial";
import bundledCorridors from "../geo/khagaria-corridors.json";
import {
  AS_OF, AUDIT_ITEMS, MAPPING_VERSION, normalizeSeverity,
  type Action, type Audit, type CareEpisode, type CareTimes, type Crash, type Dataset, type Point, type Road, type Site, type SpeedSurvey,
} from "./model";
import { goldenHour } from "./care";
import { measureSpeed } from "./speed";

export const DEMO_ROADS = bundledCorridors.map((road) => ({ ...road, path: road.path as Point[] }));

const sitePlan = [
  { name: "West approach", context: "highway", roadId: "demo-nh-east-west", fraction: 0.4, reason: "Concentrated severe crashes at an approach and lane transition." },
  { name: "East approach", context: "highway", roadId: "demo-nh-connector", fraction: 0.4, reason: "Repeated serious outcomes within a short highway segment." },
  { name: "Market access", context: "market", roadId: "demo-market", fraction: 0.38, reason: "Pedestrian activity and motorcycle involvement in recorded crashes." },
  { name: "Feeder junction", context: "junction", roadId: "demo-local", fraction: 0.34, reason: "Crossing and turning movements warrant a field check." },
  { name: "Trading frontage", context: "market", roadId: "demo-market", fraction: 0.65, reason: "Parking and roadside activity near the travel lane." },
  { name: "Local connector", context: "non-NH", roadId: "demo-local", fraction: 0.5, reason: "Local-road crash concentration appropriate for exploratory clustering." },
  { name: "Village bend", context: "non-NH", roadId: "demo-local", fraction: 0.72, reason: "Sight distance and night visibility merit review." },
  { name: "East connector junction", context: "junction", roadId: "demo-local", fraction: 0.85, reason: "Junction approach conflicts and follow-up speed observations." },
] as const;

const plannedCounts = [36, 32, 28, 24, 22, 20, 16, 14];
const yearlyCounts = [
  [2, 1, 0], [0, 2, 1], [0, 0, 1], [0, 0, 0], [null, 1, null], [0, 0, 2],
] as const;

const batchId = "synthetic-seed-v1";
const fixedTime = "2026-12-08T00:00:00.000Z";

function createRandom(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function roadLength(road: Road) {
  return road.path.slice(1).reduce((length, point, index) => length + distanceM(road.path[index], point), 0);
}

function planSites(roads: Road[]) {
  const usable = roads.map((road) => ({ road, length: roadLength(road) })).filter(({ length }) => length > 700)
    .sort((a, b) => b.length - a.length || a.road.id.localeCompare(b.road.id));
  const national = usable.filter(({ road }) => road.isNationalHighway);
  const local = usable.filter(({ road }) => !road.isNationalHighway);
  const placements: { point: Point; road: Road; chainageM: number }[] = [];
  return sitePlan.map(({ name, context, reason, roadId, fraction }, index) => {
    const preferred = index < 2 ? national : local;
    const choice = preferred.length ? preferred : usable;
    const options = [...choice].sort((a, b) => Number(b.road.id === roadId) - Number(a.road.id === roadId));
    const segments = options.flatMap(({ road, length }) => {
      const step = 450;
      const count = Math.max(1, Math.floor((length - 400) / step) + 1);
      const anchor = Math.min(length - 200, Math.max(200, length * fraction));
      const chainages = [anchor, ...Array.from({ length: count }, (_, segment) =>
        count === 1 ? length * 0.5 : 200 + (length - 400) * segment / (count - 1))];
      return chainages.map((chainageM) => ({ road, chainageM, point: pointAtChainage(road.path, chainageM)! }));
    });
    const placement = segments.find(({ point }) => placements.every((prior) => distanceM(point, prior.point) > 360))
      ?? (() => {
        // An isolated synthetic point is preferable to assigning this scenario an invented OSM match.
        const point: Point = [25.473 - index * 0.006, 86.442 - index * 0.002];
        return { road: null, chainageM: 0, point };
      })();
    if (placement.road) placements.push({ ...placement, road: placement.road });
    const site: Site = {
      id: "site-" + (index + 1), name, context, reason, scopeM: 150, verification: "synthetic",
      roadId: placement.road?.id ?? null, point: placement.point,
    };
    return { site, placement };
  });
}

function scenarioEpisode(crash: Crash, index: number): CareEpisode {
  const base = Date.parse(crash.occurredAt);
  const at = (minutes: number) => new Date(base + minutes * 60_000).toISOString();
  const phase = index % 4;
  const times: CareTimes = {
    crash: crash.occurredAt,
    call: at(4 + index % 5),
    dispatch: at(7 + index % 5),
    sceneArrival: phase === 3 ? null : at(18 + index % 7),
    sceneDeparture: phase === 3 ? null : at(28 + index % 7),
    firstHospital: phase === 2 || phase === 3 ? null : at(40 + index % 6),
    referralDeparture: phase === 1 ? at(59 + index % 5) : null,
    definitiveCare: phase === 0 ? at(48 + index % 5) : phase === 1 ? at(90 + index % 9) : null,
  };
  const episode: CareEpisode = {
    id: "episode-" + String(index + 1).padStart(3, "0"), crashId: crash.id, eligible: true,
    source: "Seeded synthetic care chronology", confidence: phase === 3 ? "uncertain" : "high", times,
    definitiveCareVerified: !!times.definitiveCare,
    outcome: phase < 2 ? "reached_care" : phase === 2 ? "death_before_care" : "unknown",
    outcomeVerified: phase !== 3, within60Status: "unknown",
    within60Evidence: phase < 2 ? "Verified synthetic injury and definitive-care timestamps."
      : phase === 2 ? "Synthetic record documents death before definitive care." : "",
  };
  return { ...episode, within60Status: goldenHour(episode) };
}

export function createDemoDataset(roads = DEMO_ROADS): Dataset {
  const random = createRandom(305);
  const planned = planSites(roads.length ? roads : DEMO_ROADS);
  const crashes: Crash[] = [];
  const collisions = ["Side impact", "Rear impact", "Run off road", "Turning conflict", "Head-on"];
  for (const year of [2023, 2024, 2025, 2026]) {
    for (const [siteIndex, { site, placement }] of planned.entries()) {
      const count = year === 2026 ? 6 : plannedCounts[siteIndex];
      for (let sequence = 0; sequence < count; sequence++) {
        const id = "SYN-" + year + "-" + String(siteIndex + 1).padStart(2, "0") + "-" + String(sequence + 1).padStart(2, "0");
        const month = String(1 + Math.floor(random() * (year === 2026 ? 11 : 12))).padStart(2, "0");
        const day = String(1 + Math.floor(random() * 28)).padStart(2, "0");
        const hour = Math.floor(random() * 24);
        const occurredAt = new Date(`${year}-${month}-${day}T${String(hour).padStart(2, "0")}:15:00+05:30`).toISOString();
        const [deaths, seriousInjuries, minorInjuries] = yearlyCounts[sequence % yearlyCounts.length];
        const severity = normalizeSeverity(deaths, seriousInjuries, minorInjuries);
        const chainageM = placement.chainageM + (random() - 0.5) * 190;
        const point: Point = placement.road
          ? pointAtChainage(placement.road.path, chainageM)!
          : [site.point[0] + (random() - 0.5) * 0.0004, site.point[1] + (random() - 0.5) * 0.0004];
        crashes.push({
          id, sourceId: id, occurredAt, point,
          match: placement.road ? { roadId: placement.road.id, original: point, snapped: point, chainageM, distanceM: 0, confidence: "high" } : null,
          policeStation: ["Pilot town PS", "Pilot highway PS", "Pilot rural PS"][siteIndex % 3],
          roadUsers: sequence % 3 === 0 ? ["motorcycle", "truck"] : sequence % 3 === 1 ? ["pedestrian", "motorcycle"] : ["car"],
          collisionType: collisions[(siteIndex + sequence) % collisions.length], weather: sequence % 7 === 0 ? "Fog" : "Clear",
          light: hour >= 6 && hour < 18 ? "Daylight" : "Night", severity, reportedSeverity: severity,
          deaths, seriousInjuries, minorInjuries, flags: severity === "unknown" ? ["completeness"] : [],
          batchId, sourceRow: null, period: year === 2026 ? "current" : "historical",
        });
      }
    }
    if (year === 2026) continue;
    for (let index = 0; index < 8; index++) {
      const id = `SYN-${year}-MISSING-${index + 1}`;
      crashes.push({
        id, sourceId: id, occurredAt: `${year}-09-0${index + 1}T10:00:00.000Z`, point: null, match: null,
        policeStation: "Pilot rural PS", roadUsers: ["motorcycle"], collisionType: "Unspecified", weather: "", light: "Daylight",
        severity: "no_injury", reportedSeverity: "no_injury", deaths: 0, seriousInjuries: 0, minorInjuries: 0,
        flags: ["completeness"], batchId, sourceRow: null, period: "historical",
      });
    }
  }

  const sites = planned.map(({ site }) => site);
  const eligible = crashes.filter((crash) => (crash.seriousInjuries ?? 0) > 0);
  const episodes = Array.from({ length: 32 }, (_, i) => scenarioEpisode(eligible[(i * 11 + 2) % eligible.length], i));
  const audits: Audit[] = sites.flatMap((site, index) => (["day", "night"] as const).map((period) => ({
    id: `audit-${site.id}-${period}`, siteId: site.id, period,
    observedAt: period === "day" ? `2026-11-${10 + index}T05:00:00.000Z` : `2026-11-${10 + index}T13:00:00.000Z`,
    status: "needs-review",
    observations: Object.fromEntries(AUDIT_ITEMS.map((item, itemIndex) => [
      item, (itemIndex + index + Number(period === "night")) % 3 === 0 ? "Review in field" : "No issue in this simulated observation",
    ])),
    notes: period === "day" ? "Illustrative observation only. Check turning and crossing demand during the peak."
      : "Illustrative observation only. Check visibility from both approaches under low-light conditions.",
    conflictCount: 2 + index % 3 + Number(period === "night"), durationMinutes: 30,
  })));

  const leadAgencies = ["National Highways Authority of India", "Road Construction Department", "Urban Local Body", "Traffic Police"];
  const remedies = ["Survey approach speed and review delineation", "Check crossing location and sight lines",
    "Verify parking controls and sight triangles", "Inspect shoulder recovery and lane markings", "Review lighting at conflict points"];
  const actions: Action[] = Array.from({ length: 20 }, (_, index) => {
    const status = (["proposed", "approved", "in_progress", "completed", "verified", "cancelled"] as const)[index % 6];
    const originalDueDate = index < 16 ? `2026-11-${String(12 + index).padStart(2, "0")}` : `2027-01-${String(index).padStart(2, "0")}`;
    const completedAt = status === "completed" || status === "verified"
      ? (index < 12 ? `2026-11-${10 + index}T10:00:00.000Z` : "2026-12-01T10:00:00.000Z") : null;
    const dueDate = index === 2 ? "2026-12-21" : originalDueDate;
    const action: Action = {
      id: `action-${index + 1}`, siteId: sites[index % sites.length].id,
      issue: ["Visibility", "Crossing exposure", "Access and parking", "Roadside condition", "Night visibility"][index % remedies.length],
      evidence: "Synthetic crash history and example audit observation.",
      remedy: remedies[index % remedies.length],
      leadAgency: leadAgencies[index % leadAgencies.length],
      supportingAgencies: index % 3 === 0 ? ["District Transport Office"] : [],
      ownershipVerified: false, priority: (["high", "medium", "low"] as const)[index % 3],
      costTier: index % 3 === 0 ? "medium" : "low", originalDueDate, dueDate,
      reviewDate: "2026-12-28", status, completedAt,
      closureEvidence: completedAt ? "Synthetic closure evidence for workflow demonstration." : "",
      closureReview: status === "verified" ? "Example review recorded." : "",
      history: [{ kind: "created", at: "2026-11-07T10:00:00.000Z", detail: "Synthetic proposal opened." }],
    };
    if (dueDate !== originalDueDate) action.history.push({ kind: "rescheduled", at: "2026-11-09T10:00:00.000Z", detail: `Due date: ${originalDueDate} to ${dueDate}` });
    if (action.completedAt) action.history.push({ kind: "completed", at: action.completedAt, detail: "Synthetic completion recorded." });
    if (status === "cancelled") action.history.push({ kind: "cancelled", at: "2026-11-10T10:00:00.000Z", detail: "Example withdrawal recorded." });
    return action;
  });
  const provenance: Dataset["provenance"] = {
    status: "synthetic", source: "MargSuraksha deterministic scenario, seed 305",
    coverageStart: "2023-01-01", coverageEnd: "2026-12-07", importedAt: fixedTime, mappingVersion: MAPPING_VERSION,
    parameters: { seed: 305, asOf: AS_OF, historicalYears: "2023–2025", coverageComplete: false },
  };
  const surveys: SpeedSurvey[] = sites.map((site, i) => ({
    id: "survey-" + site.id, siteId: site.id, label: "Simulated manual gate survey", collectedAt: "2026-11-20T10:00:00.000Z",
    calibration: { distanceM: 20, source: "Synthetic measured-path assumption for the timing exercise" },
    measurements: [2, 2.4, 1.6, 1.9].map((elapsed, j) => ({
      id: `vehicle-${i + 1}-${j + 1}`, vehicleClass: j % 2 ? "car" : "motorcycle", gateASeconds: 1 + j,
      gateBSeconds: 1 + j + elapsed, speedKmh: measureSpeed(20, 1 + j, 1 + j + elapsed), excluded: false, reason: "",
    })),
    provenance: { ...provenance, source: "Simulated manual gate timings", coverageStart: "2026-11-20", coverageEnd: "2026-11-20" },
  }));
  return {
    provenance, crashes, episodes, sites, audits, surveys, actions,
    batches: [{ id: batchId, fingerprint: batchId, provenance, rows: [], accepted: crashes.length,
      quarantined: 0, duplicates: 0, excluded: 0, discardedColumns: [] }],
  };
}
