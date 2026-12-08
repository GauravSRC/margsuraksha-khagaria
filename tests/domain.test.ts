import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import fixture from "../fixtures/EXPECTED_RESULTS.json";
import { DEFAULT_FILTERS, actionOverdue, burden, monitoring, onTimeActions, rankSites, screenNationalHighways, selectCrashes } from "../src/lib/domain/analysis";
import { changeLead, recordActionUpdate } from "../src/lib/domain/actions";
import { careTimeline, goldenHour, summarizeCare, validateChronology } from "../src/lib/domain/care";
import { createDemoDataset, DEMO_ROADS } from "../src/lib/domain/fixtures";
import { commitImport, csv, inspectCsv, parseImportTimestamp, qualityCsv, validateImport } from "../src/lib/domain/import";
import { normalizeSeverity, type CareEpisode, type Crash, type Point, type SpeedMeasurement } from "../src/lib/domain/model";
import { measureSpeed, summarizeSpeed } from "../src/lib/domain/speed";
import { distanceM } from "../src/lib/geo/spatial";

const demo = createDemoDataset();
const reviewTime = "2026-12-08T06:11:00.000Z";
const sample = (name: string) => readFileSync(new URL("../public/samples/" + name, import.meta.url), "utf8");

function makeCrash(index: number, chainage: number, changes: Partial<Crash> = {}): Crash {
  const point: Point = [25.50, 86.46];
  return {
    ...demo.crashes[0], id: "test-" + index, sourceId: "test-" + index, deaths: 0, seriousInjuries: 1, severity: "grievous",
    occurredAt: "2023-01-01T00:00:00+05:30", point,
    match: { roadId: DEMO_ROADS[0].id, original: point, snapped: point, chainageM: chainage, distanceM: 0, confidence: "high" },
    ...changes,
  };
}

describe("crash burden", () => {
  it("uses mutually exclusive evidence-based classes and counts each event once", () => {
    expect(normalizeSeverity(3, 2, 1)).toBe("fatal");
    expect(normalizeSeverity(0, 2, 1)).toBe("grievous");
    expect(normalizeSeverity(0, 0, 1)).toBe("minor");
    expect(normalizeSeverity(0, 0, 0)).toBe("no_injury");
    expect(normalizeSeverity(null, 2, 1)).toBe("unknown");
    expect(normalizeSeverity(0, null, 5)).toBe("unknown");
    const fatal = makeCrash(1, 10, { deaths: 12, severity: "fatal" });
    const summary = burden([fatal, fatal, makeCrash(2, 11, { deaths: null, severity: "unknown" })]);
    expect(summary).toMatchObject({ events: 2, deaths: 12, deathsKnown: 1, score: 5 });
    expect(Object.values(summary.severity).reduce((sum, count) => sum + count)).toBe(2);
  });

  it("reproduces independently counted fixture totals and rank order", () => {
    const historical = selectCrashes(demo.crashes, { ...DEFAULT_FILTERS, start: "2023-01-01", end: "2025-12-31" });
    const current = selectCrashes(demo.crashes, { ...DEFAULT_FILTERS, start: "2026-01-01", end: "2026-12-07" });
    const { ranks, rankedSiteIds, ...totals } = fixture.historical;
    expect(burden(historical)).toMatchObject(totals);
    expect(burden(current)).toMatchObject(fixture.current);
    const sites = rankSites(demo.sites, historical);
    expect(sites.map(({ site }) => site.id)).toEqual(rankedSiteIds);
    expect(sites.map(({ burden }) => burden.score)).toEqual(ranks);
    expect(rankSites(demo.sites, historical, { fatal: 0, grievous: 0, minor: 0 }).every((entry) => entry.burden.score === 0)).toBe(true);
    const screening = screenNationalHighways(demo.crashes, DEMO_ROADS);
    expect(screening.eligible).toBe(fixture.demoScreening.qualifyingMatchedCrashes);
    expect(screening.groups).toHaveLength(fixture.demoScreening.displayGroups);
    expect(screening.windows).toHaveLength(fixture.demoScreening.qualifyingWindows);
    for (const group of screening.groups) {
      expect(group.windows[0]).toMatchObject({
        fatalGrievous: fixture.demoScreening.firstWindowEventsPerGroup,
        deaths: fixture.demoScreening.firstWindowDeathsPerGroup,
      });
    }
  });

  it("preserves zero-data filters and distinguishes deaths per 100 from a probability", () => {
    const empty = selectCrashes(demo.crashes, { ...DEFAULT_FILTERS, policeStation: "Absent station" });
    expect(burden(empty)).toMatchObject({ events: 0, deathsKnown: 0, score: 0 });
    expect(monitoring(demo, empty).deathsPer100Crashes).toBeNull();
    expect(monitoring(demo, [makeCrash(1, 100, { deaths: 2, severity: "fatal" })]).deathsPer100Crashes).toBe(200);
    const motorcycle = selectCrashes(demo.crashes, { ...DEFAULT_FILTERS, roadUser: "motorcycle" });
    expect(motorcycle.some((crash) => crash.roadUsers.includes("truck"))).toBe(true);
  });
});

describe("national highway screening", () => {
  const five = fixture.candidate.chainagesM.map((chainage, index) => makeCrash(index, chainage));
  it("checks sliding chainage windows with a closed 500 m boundary", () => {
    const report = screenNationalHighways(five, DEMO_ROADS);
    expect(report.windows).toHaveLength(1);
    expect(report.windows[0]).toMatchObject({ startM: 480, endM: 980, lengthM: 500, spanM: 500, fatalGrievous: 5 });
    expect(report.windows[0].crashIds).toEqual(five.map(({ id }) => id));
    expect(screenNationalHighways([...five.slice(0, 4), five[1]], DEMO_ROADS).status).toBe("insufficient_evidence");
    expect(screenNationalHighways(five.slice(0, 4), DEMO_ROADS, { completeCoverage: true }).status).toBe("threshold_not_met");
    expect(screenNationalHighways([...five.slice(0, 4), makeCrash(4, 980.01)], DEMO_ROADS).windows).toHaveLength(0);
  });

  it("allows ten known deaths even with fewer than five qualifying crashes", () => {
    const fatal = makeCrash(7, 700, { deaths: fixture.candidate.alternativeFatalities, severity: "fatal" });
    expect(screenNationalHighways([fatal], DEMO_ROADS).windows[0]).toMatchObject({ fatalGrievous: 1, deaths: 10 });
    expect(screenNationalHighways([{ ...fatal, deaths: 9 }], DEMO_ROADS).windows).toHaveLength(0);
  });

  it("shifts the final window inward to keep 500 m and stay on the mapped path", () => {
    const start: Point = [25.5, 86.45];
    const end: Point = [25.51, 86.45];
    const length = distanceM(start, end);
    const road = { ...DEMO_ROADS[0], path: [start, end] };
    const events = [10, 20, 30, 40, 50].map((offset, i) => makeCrash(i, length - offset));
    const report = screenNationalHighways(events, [road]);
    expect(report.windows).toHaveLength(1);
    expect(report.windows[0].endM).toBeCloseTo(length);
    expect(report.windows[0].lengthM).toBeCloseTo(500);
    expect(report.windows[0].spanM).toBeCloseTo(40);
  });

  it("honors Kolkata calendar boundaries and retains distinct overlapping windows", () => {
    const boundary = [
      makeCrash(1, 100, { occurredAt: "2022-12-31T18:29:59Z" }),
      makeCrash(2, 200, { occurredAt: "2022-12-31T18:30:00Z" }),
      makeCrash(3, 300), makeCrash(4, 400), makeCrash(5, 500),
      makeCrash(6, 600, { occurredAt: "2025-12-31T18:29:59Z" }),
      makeCrash(7, 650, { occurredAt: "2025-12-31T18:30:00Z" }),
      makeCrash(8, 700),
    ];
    const result = screenNationalHighways(boundary, DEMO_ROADS);
    expect(result.groups).toHaveLength(1);
    expect(result.windows.map(({ crashIds }) => crashIds)).toEqual([
      ["test-2", "test-3", "test-4", "test-5", "test-6", "test-8"],
      ["test-3", "test-4", "test-5", "test-6", "test-8"],
    ]);
    expect(result.groups[0].endM - result.groups[0].startM).toBe(600);
    expect(result.windows.every(({ lengthM }) => lengthM === 500)).toBe(true);
  });
});

describe("care chronology", () => {
  const selected: CareEpisode = {
    ...demo.episodes[0], times: {
      crash: "2025-10-07T23:45:00+05:30", call: "2025-10-07T23:49:00+05:30",
      dispatch: "2025-10-07T23:52:00+05:30", sceneArrival: "2025-10-08T00:03:00+05:30",
      sceneDeparture: "2025-10-08T00:08:00+05:30", firstHospital: "2025-10-08T00:23:00+05:30",
      referralDeparture: null, definitiveCare: "2025-10-08T00:25:00+05:30",
    },
    definitiveCareVerified: true, outcome: "death_after_care", outcomeVerified: true,
  };
  const unknown: CareEpisode = {
    ...selected, outcome: "unknown", outcomeVerified: false, definitiveCareVerified: false,
    times: { ...selected.times, call: null, sceneArrival: null, definitiveCare: null },
  };
  const death: CareEpisode = { ...unknown, outcome: "death_before_care", outcomeVerified: true };

  it("handles cross-midnight duration, late stages, and three-state golden-hour coverage", () => {
    const timeline = careTimeline(selected);
    expect(timeline.total).toEqual({ status: "valid", minutes: 40 });
    expect(timeline.referralWait.status).toBe("missing");
    expect(goldenHour(selected)).toBe("achieved");
    expect(goldenHour(unknown)).toBe("unknown");
    expect(goldenHour(death)).toBe("not_achieved");
    const result = summarizeCare([selected, death, unknown]);
    expect(result.goldenHour).toMatchObject({ achieved: 1, known: 2, eligible: 3, successRate: 1 / 2, coverage: 2 / 3 });
    expect(result.intervals.ambulanceResponse).toMatchObject({ n: 1, N: 3, median: fixture.care.callToSceneMedian, missing: 2 });
    expect(result.intervals.total.median).toBe(fixture.care.totalMedian);
    expect(summarizeCare([]).intervals.total.median).toBeNull();
  });

  it("surfaces negative stages independently of other usable intervals", () => {
    const reversed = { ...selected, times: { ...selected.times, dispatch: "2025-10-07T23:48:00+05:30" } };
    expect(validateChronology(reversed)).toContain("dispatch precedes an earlier stage");
    expect(careTimeline(reversed).dispatch).toEqual({ status: "excluded", minutes: null });
    expect(careTimeline(reversed).reporting).toEqual({ status: "valid", minutes: 4 });
    expect(careTimeline(reversed).travelToScene).toEqual({ status: "excluded", minutes: null });
    expect(goldenHour(reversed)).toBe("achieved");
  });

  it("excludes definitive care intervals contradicted by a verified death before care", () => {
    const contradiction = { ...selected, outcome: "death_before_care" as const };
    expect(validateChronology(contradiction)).toContain("Definitive-care timestamp conflicts with the verified death-before-care outcome");
    expect(careTimeline(contradiction).onward).toEqual({ status: "excluded", minutes: null });
    expect(careTimeline(contradiction).ambulanceResponse).toEqual({ status: "valid", minutes: 14 });
    expect(goldenHour(contradiction)).toBe("unknown");
  });
});

describe("CSV staging, import and export", () => {
  const options = { timezone: "Asia/Kolkata", source: "Test dirty sample", existingCrashes: demo.crashes, importedAt: reviewTime } as const;
  it("quarantines invalid rows, discards private data, retains optional invalid locations and requires duplicate review", () => {
    const inspected = inspectCsv(sample("crashes-dirty.csv"));
    expect(inspected.errors).toEqual([]);
    expect(inspected.discardedColumns).toEqual(["phone_number"]);
    expect(JSON.stringify(inspected)).not.toContain("REDACTED-TEST");
    const staged = validateImport(inspected, inspected.defaultMapping, options);
    expect(staged).toMatchObject({ accepted: fixture.import.accepted, quarantined: fixture.import.quarantined, duplicates: fixture.import.duplicates });
    expect(staged.rows.filter(({ disposition }) => disposition === "review")).toHaveLength(fixture.import.review);
    expect(staged.rows[3].crash).toMatchObject({ point: null, severity: "grievous", flags: expect.arrayContaining(["validity", "contradiction"]) });
    expect(staged.rows[4].crash).toMatchObject({ deaths: null, severity: "unknown" });
    const committed = commitImport(demo, staged, { 8: "include" });
    expect(committed.crashes).toHaveLength(demo.crashes.length + 4);
    expect(commitImport(committed, staged)).toBe(committed);
    const revalidated = validateImport(inspected, inspected.defaultMapping, { ...options, existingCrashes: committed.crashes });
    expect(revalidated.accepted).toBe(0);
    expect(qualityCsv(committed.batches.at(-1)!)).toContain("Confirmed distinct by reviewer.");
  });
  it("keeps the dataset unchanged when staging fails and makes approvals explicit", () => {
    const inspected = inspectCsv(sample("crashes-clean.csv"));
    const snapshot = JSON.stringify(demo);
    expect(() => validateImport(inspected, {}, options)).toThrow("Map source identity");
    expect(JSON.stringify(demo)).toBe(snapshot);
    const preview = validateImport(inspected, inspected.defaultMapping, options);
    const committed = commitImport(demo, preview, { 2: "exclude", 3: "exclude", 4: "exclude" });
    expect(committed.crashes).toHaveLength(demo.crashes.length);
    expect(committed.batches.at(-1)).toMatchObject({ accepted: 0, excluded: 3 });
    expect(qualityCsv(committed.batches.at(-1)!)).toContain("Excluded by reviewer.");
  });
  it("retains correction decisions and accepts newly corrected rows without reinserting existing source IDs", () => {
    const inspected = inspectCsv(sample("crashes-dirty.csv"));
    const first = commitImport(demo, validateImport(inspected, inspected.defaultMapping, options));
    const corrected = {
      ...inspected, rows: inspected.rows.map((row) => row.sourceRow === 4
        ? { ...row, cells: ["DIRTY-3", ...row.cells.slice(1)] } : row),
    };
    const staged = validateImport(corrected, corrected.defaultMapping, { ...options, existingCrashes: first.crashes });
    staged.rows[2].decision = "Corrected source ID.";
    const second = commitImport(first, staged);
    expect(second.crashes).toHaveLength(first.crashes.length + 1);
    expect(second.crashes.at(-1)?.id).toBe("DIRTY-3");
    expect(second.batches.at(-1)?.rows[2].decision).toBe("Corrected source ID. Approved for import.");
    expect(commitImport(second, staged)).toBe(second);
  });
  it("handles BOM and quoted fields, source timezone and spreadsheet formulas", () => {
    const inspected = inspectCsv("\uFEFF" + sample("crashes-clean.csv"));
    expect(inspected.headers[0]).toBe("source_id");
    expect(inspected.rows[0].cells[6]).toBe("Side impact, turning");
    expect(parseImportTimestamp("2025-10-07T20:18:00", "Asia/Kolkata")).toBe("2025-10-07T14:48:00.000Z");
    expect(parseImportTimestamp("2025-02-30T12:00", "UTC")).toBeNull();
    expect(csv([["=2+2", " \t@SUM(1,1)", 'Quote "escaped"', -5, null]])).toBe('"\'=2+2","\' \t@SUM(1,1)","Quote ""escaped""","-5",""\r\n');
  });
  it("includes provenance even for a quality report without source rows", () => {
    const report = qualityCsv(demo.batches[0], reviewTime);
    expect(report).toContain('"coverage_start","coverage_end","generated_at"');
    expect(report).toContain('"batch","synthetic-seed-v1","2023-01-01","2026-12-07","' + reviewTime + '"');
    expect(report).toContain('"mapping_version"');
  });
});

describe("speed and action monitoring", () => {
  it("reproduces independently enumerated monitoring results for the seeded records", () => {
    const expected = fixture.demoMonitoring;
    const metrics = monitoring(demo);
    expect(metrics.medianAmbulanceResponse).toMatchObject({ median: expected.callToSceneMedian, n: expected.callToSceneValid });
    expect(metrics.goldenHour).toMatchObject({
      achieved: expected.goldenHourAchieved, known: expected.goldenHourKnown, eligible: expected.goldenHourEligible,
    });
    expect(metrics.p85.n).toBe(expected.pooledSpeedSampleSize);
    expect(metrics.p85.p85).toBeCloseTo(expected.pooledP85Kmh, 8);
    expect(metrics.onTimeActions).toMatchObject({ numerator: expected.onTimeActions, denominator: expected.dueNoncancelledActions });
    expect(summarizeCare(demo.episodes).intervals.total).toMatchObject({ median: expected.totalMedian, n: expected.totalValid });
  });
  it("computes calibrated speeds and interpolated P85 while flagging low n", () => {
    const observations: SpeedMeasurement[] = [30, 45, 20, 25].map((speedKmh, index) => ({
      id: String(index), vehicleClass: "car", gateASeconds: 1, gateBSeconds: 1 + 72 / speedKmh, speedKmh, excluded: false, reason: "",
    }));
    expect(measureSpeed(fixture.speed.distanceM, 1, 1 + fixture.speed.elapsedSeconds)).toBe(fixture.speed.speedKmh);
    expect(measureSpeed(20, 2, 1)).toBeNull();
    expect(measureSpeed(0, 1, 2)).toBeNull();
    expect(measureSpeed(20, 1, null)).toBeNull();
    expect(summarizeSpeed([...observations, { ...observations[0], excluded: true }])).toMatchObject({
      n: 4, excluded: 1, p85: fixture.speed.exampleP85, lowN: true,
    });
    expect(summarizeSpeed([]).p85).toBeNull();
  });
  it("counts overdue unfinished in the original-date denominator and preserves prior completions on reopening", () => {
    const [base] = demo.actions;
    const records = [
      { ...base, id: "reopened", originalDueDate: "2026-11-20", dueDate: "2026-12-31",
        completedAt: null, history: [{ kind: "completed" as const, at: "2026-11-15T10:00:00Z", detail: "Closed before reopening" }] },
      { ...base, id: "overdue", originalDueDate: "2026-11-20", dueDate: "2026-12-01" },
      { ...base, id: "future", originalDueDate: "2026-12-30", dueDate: "2026-12-30" },
      { ...base, id: "cancelled", status: "cancelled" as const, originalDueDate: "2026-11-20" },
    ];
    expect(onTimeActions(records)).toEqual({ numerator: 1, denominator: 2, rate: 0.5 });
    expect(onTimeActions([]).rate).toBeNull();
    expect(actionOverdue(records[0])).toBe(false);
    expect(actionOverdue(records[1])).toBe(true);
  });

  it("keeps completion corrections and reopened closure events separately in the on-time record", () => {
    const base = demo.actions.find((action) => action.status === "completed")!;
    const at = "2026-12-08T13:00:00.000Z";
    expect(onTimeActions([base]).numerator).toBe(1);
    const corrected = recordActionUpdate(base, { ...base, completedAt: "2026-12-01" }, at);
    expect(corrected.history.slice(0, base.history.length)).toEqual(base.history);
    expect(corrected.history.at(-1)).toMatchObject({ kind: "completion-corrected", at, completionDate: "2026-12-01" });
    expect(onTimeActions([corrected]).numerator).toBe(0);
    const cancelled = recordActionUpdate(base, { ...base, status: "cancelled" }, at);
    const reopened = recordActionUpdate(cancelled, { ...cancelled, status: "completed", completedAt: "2026-12-01" }, at);
    expect(reopened.history.map(({ kind }) => kind).slice(-4)).toEqual(["cancelled", "updated", "reopened", "completed"]);
    expect(onTimeActions([reopened]).numerator).toBe(1);
  });

  it("requires lead verification to be recorded again after a change in agency", () => {
    const action = { ...demo.actions[0], ownershipVerified: true, supportingAgencies: ["District Transport Office", "District Police"] };
    expect(changeLead(action, action.leadAgency)).toBe(action);
    expect(changeLead(action, "District Transport Office")).toMatchObject({
      leadAgency: "District Transport Office", ownershipVerified: false, supportingAgencies: ["District Police"],
    });
  });
});
