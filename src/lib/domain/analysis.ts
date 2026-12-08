import { distanceM } from "../geo/spatial";
import { summarizeCare } from "./care";
import { AS_OF, kolkataDate, type Action, type Crash, type Dataset, type Filters, type Road, type Severity, type Site, type Weights } from "./model";
import { summarizeSpeed } from "./speed";

export const DEFAULT_FILTERS: Filters = { start: "", end: "", road: "", policeStation: "", severity: "", roadUser: "" };
export const DEFAULT_WEIGHTS: Weights = { fatal: 5, grievous: 3, minor: 1 };
export const SCREEN_WINDOW_M = 500;

export function selectCrashes(crashes: Crash[], filters: Filters): Crash[] {
  return crashes.filter((crash) => {
    const date = filters.start || filters.end ? kolkataDate(crash.occurredAt) : "";
    return (!filters.start || (date && date >= filters.start))
      && (!filters.end || (date && date <= filters.end))
      && (!filters.road || crash.match?.roadId === filters.road)
      && (!filters.policeStation || crash.policeStation === filters.policeStation)
      && (!filters.severity || crash.severity === filters.severity)
      && (!filters.roadUser || crash.roadUsers.includes(filters.roadUser));
  });
}

export function burden(crashes: Crash[], weights: Weights = DEFAULT_WEIGHTS) {
  const unique = [...new Map(crashes.map((crash) => [crash.id, crash])).values()];
  const severity: Record<Severity, number> = { fatal: 0, grievous: 0, minor: 0, no_injury: 0, unknown: 0 };
  let deaths = 0;
  let seriousInjuries = 0;
  let minorInjuries = 0;
  let deathsKnown = 0;
  let seriousInjuriesKnown = 0;
  let minorInjuriesKnown = 0;
  for (const crash of unique) {
    severity[crash.severity]++;
    if (crash.deaths !== null) { deaths += crash.deaths; deathsKnown++; }
    if (crash.seriousInjuries !== null) { seriousInjuries += crash.seriousInjuries; seriousInjuriesKnown++; }
    if (crash.minorInjuries !== null) { minorInjuries += crash.minorInjuries; minorInjuriesKnown++; }
  }
  const components = {
    fatal: weights.fatal * severity.fatal,
    grievous: weights.grievous * severity.grievous,
    minor: weights.minor * severity.minor,
  };
  const score = components.fatal + components.grievous + components.minor;
  return {
    events: unique.length, deaths, seriousInjuries, minorInjuries,
    deathsKnown, seriousInjuriesKnown, minorInjuriesKnown, severity, score, components,
  };
}

export function siteCrashes(site: Site, crashes: Crash[]): Crash[] {
  return crashes.filter((crash) => crash.point
    && (!site.roadId || (crash.match?.roadId === site.roadId && crash.match.confidence === "high"))
    && distanceM(site.point, crash.point) <= site.scopeM);
}

export function rankSites(sites: Site[], crashes: Crash[], weights: Weights = DEFAULT_WEIGHTS) {
  return sites.map((site) => {
    const included = siteCrashes(site, crashes);
    return { site, crashes: included, burden: burden(included, weights) };
  }).sort((a, b) => b.burden.score - a.burden.score || a.site.name.localeCompare(b.site.name));
}

export type CandidateWindow = {
  roadId: string;
  startM: number;
  endM: number;
  lengthM: number;
  spanM: number;
  crashIds: string[];
  fatalGrievous: number;
  deaths: number;
};
export type CandidateGroup = { roadId: string; startM: number; endM: number; windows: CandidateWindow[] };

export function screenNationalHighways(
  crashes: Crash[],
  roads: Road[],
  { startYear = 2023, completeCoverage = false }: { startYear?: number; completeCoverage?: boolean } = {},
) {
  const start = `${startYear}-01-01`;
  const end = `${startYear + 2}-12-31`;
  const byRoad = new Map<string, { crashes: Crash[]; length: number }>();
  const roadIds = new Set(roads.map((road) => road.id));
  let excluded = 0;
  let eligible = 0;
  let outsideNationalHighways = 0;
  for (const road of roads) {
    if (road.isNationalHighway) {
      const length = road.path.slice(1).reduce((sum, point, index) => sum + distanceM(road.path[index], point), 0);
      byRoad.set(road.id, { crashes: [], length });
    }
  }
  for (const crash of new Map(crashes.map((record) => [record.id, record])).values()) {
    const date = kolkataDate(crash.occurredAt);
    if (!date || date < start || date > end) continue;
    const qualifying = crash.severity === "fatal" || crash.severity === "grievous" || (crash.deaths ?? 0) > 0;
    if (!qualifying) continue;
    const match = crash.match;
    const records = match ? byRoad.get(match.roadId) : undefined;
    if (!records && match?.confidence === "high" && roadIds.has(match.roadId)) {
      outsideNationalHighways++;
      continue;
    }
    if (!records || match?.confidence !== "high" || !Number.isFinite(match.chainageM)
      || match.chainageM < 0 || match.chainageM > records.length) {
      excluded++;
      continue;
    }
    records.crashes.push(crash);
    eligible++;
  }
  const windows: CandidateWindow[] = [];
  const groups: CandidateGroup[] = [];
  for (const [roadId, reference] of byRoad) {
    const rows = reference.crashes.map((crash) => ({ crash, chainage: crash.match!.chainageM }))
      .sort((a, b) => a.chainage - b.chainage || a.crash.id.localeCompare(b.crash.id));
    let first = 0;
    let stop = 0;
    let fatalities = 0;
    let seriousEvents = 0;
    let previousStart = -1;
    for (const { chainage } of rows) {
      const startM = Math.min(chainage, Math.max(0, reference.length - SCREEN_WINDOW_M));
      if (startM === previousStart) continue;
      previousStart = startM;
      const endM = Math.min(startM + SCREEN_WINDOW_M, reference.length);
      while (stop < rows.length && rows[stop].chainage <= endM) {
        const record = rows[stop++].crash;
        fatalities += record.deaths ?? 0;
        seriousEvents += Number(record.severity === "fatal" || record.severity === "grievous");
      }
      while (first < stop && rows[first].chainage < startM) {
        const record = rows[first++].crash;
        fatalities -= record.deaths ?? 0;
        seriousEvents -= Number(record.severity === "fatal" || record.severity === "grievous");
      }
      if (seriousEvents >= 5 || fatalities >= 10) {
        const window = {
          roadId, startM, endM, lengthM: endM - startM, spanM: rows[stop - 1].chainage - rows[first].chainage,
          crashIds: rows.slice(first, stop).map(({ crash }) => crash.id),
          fatalGrievous: seriousEvents, deaths: fatalities,
        };
        windows.push(window);
        const group = groups.at(-1);
        if (group && group.roadId === roadId && group.endM >= startM) {
          group.endM = Math.max(group.endM, endM);
          group.windows.push(window);
        } else {
          groups.push({ roadId, startM, endM, windows: [window] });
        }
      }
    }
  }
  const status = windows.length ? "threshold_met_in_available_data" : completeCoverage && !excluded ? "threshold_not_met" : "insufficient_evidence";
  return { start, end, eligible, excluded, outsideNationalHighways, completeCoverage, windows, groups, status };
}

export function actionOverdue(action: Action, asOf = AS_OF): boolean {
  return !!action.dueDate && action.dueDate < asOf && !["completed", "verified", "cancelled"].includes(action.status);
}

export function onTimeActions(actions: Action[], asOf = AS_OF) {
  const due = actions.filter((action) => action.status !== "cancelled" && action.originalDueDate && action.originalDueDate <= asOf);
  const numerator = due.filter((action) => {
    const completion = [action.completedAt, ...action.history.filter((entry) => entry.kind === "completed").map((entry) => entry.at)]
      .filter((date): date is string => !!date)
      .map((date) => date.includes("T") ? kolkataDate(date) : date)
      .sort()[0];
    return !!completion && completion <= action.originalDueDate;
  }).length;
  return { numerator, denominator: due.length, rate: due.length ? numerator / due.length : null };
}

export function essentialValidity(dataset: Dataset, crashes = dataset.crashes, includeQuarantine = crashes === dataset.crashes) {
  const valid = crashes.filter((crash) => crash.sourceId && kolkataDate(crash.occurredAt)
    && crash.severity !== "unknown" && crash.point !== null && !crash.flags.includes("contradiction")).length;
  const quarantined = includeQuarantine ? dataset.batches.reduce((sum, batch) => sum + batch.quarantined, 0) : 0;
  const denominator = crashes.length + quarantined;
  return { numerator: valid, denominator, quarantined, rate: denominator ? valid / denominator : null };
}

export function monitoring(dataset: Dataset, crashes = dataset.crashes, asOf = AS_OF) {
  const selected = new Set(crashes.map((crash) => crash.id));
  const selectedBurden = burden(crashes);
  const care = summarizeCare(dataset.episodes.filter((episode) => selected.has(episode.crashId)));
  const treatedSites = new Set(dataset.actions.filter((action) => action.completedAt
    && action.completedAt.slice(0, 10) <= asOf && (action.status === "completed" || action.status === "verified"))
    .map((action) => action.siteId));
  const treatedCrashes = new Set(dataset.sites.filter((site) => treatedSites.has(site.id)).flatMap((site) =>
    siteCrashes(site, crashes).filter((crash) => crash.severity === "fatal" || crash.severity === "grievous").map((crash) => crash.id)));
  return {
    seriousCrashesAtTreatedSites: treatedSites.size ? treatedCrashes.size : null,
    treatedSiteCount: treatedSites.size,
    deathsPer100Crashes: selectedBurden.events && selectedBurden.deathsKnown ? 100 * selectedBurden.deaths / selectedBurden.events : null,
    deathsKnown: selectedBurden.deathsKnown,
    recordedCrashes: selectedBurden.events,
    p85: summarizeSpeed(dataset.surveys.flatMap((survey) => survey.measurements)),
    onTimeActions: onTimeActions(dataset.actions, asOf),
    medianAmbulanceResponse: care.intervals.ambulanceResponse,
    goldenHour: care.goldenHour,
    dataValidity: essentialValidity(dataset, crashes),
  };
}

export function crashPatterns(crashes: Crash[]) {
  const time = new Map<string, number>();
  const users = new Map<string, number>();
  const collisions = new Map<string, number>();
  const hourFormat = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", hourCycle: "h23" });
  const increment = (map: Map<string, number>, label: string) => map.set(label, (map.get(label) ?? 0) + 1);
  for (const crash of new Map(crashes.map((row) => [row.id, row])).values()) {
    if (kolkataDate(crash.occurredAt)) increment(time, `${hourFormat.format(Date.parse(crash.occurredAt))}:00`);
    else increment(time, "Unknown");
    for (const user of new Set(crash.roadUsers.length ? crash.roadUsers : ["Unknown"])) increment(users, user);
    increment(collisions, crash.collisionType || "Unknown");
  }
  const pairs = (map: Map<string, number>) => [...map].map(([label, value]) => ({ label, value }));
  return {
    hours: pairs(time).sort((a, b) => a.label.localeCompare(b.label)),
    roadUsers: pairs(users).sort((a, b) => b.value - a.value),
    collisions: pairs(collisions).sort((a, b) => b.value - a.value),
  };
}
