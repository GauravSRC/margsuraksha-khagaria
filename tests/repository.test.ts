import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import Papa from "papaparse";
import { createDemoDataset } from "@/lib/domain/fixtures";
import { DEFAULT_FILTERS, DEFAULT_WEIGHTS, selectCrashes } from "@/lib/domain/analysis";
import { applyChange, demoRepository } from "@/lib/repository/demo";
import { buildEvidenceExports, getEvidenceScope } from "@/components/report-data";

describe("local persistence", () => {
  it("persists mutations across repository instances and restores only the local demo", async () => {
    const store = demoRepository();
    const data = await store.commit({ kind: "reset" });
    const action = { ...data.actions[0], id: "persistence-check", issue: "Persistence check" };
    await store.commit({ kind: "action", value: action });
    const refreshed = await demoRepository().load();
    expect(refreshed.actions.some(({id}) => id === action.id)).toBe(true);
    await store.commit({ kind: "reset" });
    expect((await demoRepository().load()).actions.some(({id}) => id === action.id)).toBe(false);
  });

  it("leaves the stored snapshot intact if an import has a duplicate", async () => {
    const store = demoRepository();
    const data = await store.load();
    const batch = { ...data.batches[0], id: "rollback-check" };
    const fresh = { ...data.crashes[0], sourceId: "ROLLBACK-NEW", id: "ROLLBACK-NEW" };
    const change = {kind:"import" as const, batch, crashes:[fresh,data.crashes[0]]};
    expect(() => applyChange(data, change)).toThrow(/source IDs changed/);
    await expect(store.commit(change)).rejects.toThrow(/source IDs changed/);
    const state = await store.load();
    expect(state.crashes.some(({sourceId}) => sourceId === fresh.sourceId)).toBe(false);
    expect(state.batches.some(({id}) => id === batch.id)).toBe(false);
  });
});

describe("evidence reports", () => {
  it("shares the crash selection and handles an empty period", () => {
    const data = createDemoDataset();
    const filters = { ...DEFAULT_FILTERS, start: "2023-01-01", end: "2025-12-31" };
    const exports = buildEvidenceExports(data, filters, DEFAULT_WEIGHTS, "2026-12-08T00:00:00.000Z");
    const map = JSON.parse(exports.geojson);
    expect(map.features.map((row: {id:string}) => row.id)).toEqual(selectCrashes(data.crashes, filters).map(({id}) => id));
    expect(map.metadata.analysis.events).toBe(600);
    expect(map.metadata.analysis.missingOriginalCoordinates).toBe(24);
    const csv = Papa.parse<{ record_type: string; source_id: string; metadata: string }>(exports.csv, { header: true, skipEmptyLines: true });
    expect(csv.errors).toEqual([]);
    expect(csv.data.filter(({record_type}) => record_type === "crash").map(({source_id}) => source_id)).toEqual(map.features.map(({id}: {id: string}) => id));
    expect(JSON.parse(csv.data[0].metadata).analysis).toEqual(map.metadata.analysis);
    expect(JSON.parse(buildEvidenceExports(data, { ...filters, start: "2028-01-01" }, DEFAULT_WEIGHTS).geojson).features).toEqual([]);
  });

  it("uses the dossier catchment and shows the true range when evidence filters are open", () => {
    const data = createDemoDataset();
    const firstSite = data.sites[0];
    const laterCrash = { ...data.crashes[0], id: "LATER-1", sourceId: "LATER-1", occurredAt: "2027-01-05T18:30:00.000Z" };
    const withLaterCrash = { ...data, crashes: [...data.crashes, laterCrash] };
    const generated = "2026-12-09T00:00:00.000Z";
    const dossier = getEvidenceScope(withLaterCrash, DEFAULT_FILTERS, DEFAULT_WEIGHTS, generated, firstSite);
    expect(dossier.records).toHaveLength(115);
    expect(dossier.metadata.analysis).toMatchObject({
      siteId: firstSite.id, catchmentM: firstSite.scopeM, observedEnd: "2027-01-06", missingOriginalCoordinates: 0, events: 115,
    });
    const historical = getEvidenceScope(withLaterCrash, { ...DEFAULT_FILTERS, end: "2025-12-31" }, DEFAULT_WEIGHTS, generated, firstSite);
    expect(historical.metadata.analysis).toMatchObject({ events: 108, filteredOut: 7 });
  });
});
