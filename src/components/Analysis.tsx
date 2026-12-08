"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { ArrowDownToLine, ArrowRight, CircleAlert, HeartPulse, Route, ShieldAlert } from "lucide-react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { burden, rankSites, selectCrashes } from "@/lib/domain/analysis";
import type { AnalysisRequest, AnalysisResponse } from "@/lib/domain/analysis.worker";
import { DEMO_ROADS } from "@/lib/domain/fixtures";
import { corridorSegment } from "@/lib/geo/spatial";
import { kolkataDate, type Crash, type Dataset, type Filters, type Severity, type Weights } from "@/lib/domain/model";
import { RoadMap, useGeography, type MapPoint } from "./geography";
import { download, Field, Heading, Metric, number, Panel, severityColors, severityNames, Table } from "./ui";
import { buildEvidenceExports } from "./report-data";

export type AnalysisProps = { dataset: Dataset; base: string; filters: Filters; weights: Weights };
type Screening = Extract<AnalysisResponse, { type: "screen" }>["result"];

function useSpatialAnalysis(request: AnalysisRequest | null) {
  const [completed, setCompleted] = useState<{request: AnalysisRequest; response: AnalysisResponse} | null>(null);
  useEffect(() => {
    if (!request) return;
    const worker = new Worker(new URL("../lib/domain/analysis.worker.ts", import.meta.url));
    worker.onmessage = (event: MessageEvent<AnalysisResponse>) => {
      setCompleted({request, response: event.data});
      worker.terminate();
    };
    worker.onerror = () => {
      setCompleted({request, response: {type: "error", message: "The spatial analysis worker could not complete this request."}});
      worker.terminate();
    };
    worker.postMessage(request);
    return () => worker.terminate();
  }, [request]);
  return completed?.request === request ? completed.response : null;
}

export function crashMarkers(crashes: Crash[]): MapPoint[] {
  return crashes.flatMap((crash) => crash.point ? [{
    id: crash.id, point: crash.point, label: crash.sourceId + " · " + severityNames[crash.severity], color: severityColors[crash.severity],
  }] : []);
}

function trend(crashes: Crash[]) {
  const result = new Map<string, number>();
  for (const crash of crashes) {
    const month = kolkataDate(crash.occurredAt).slice(0, 7);
    result.set(month, (result.get(month) ?? 0) + 1);
  }
  return Array.from(result, ([month, events]) => ({ month, events })).sort((left, right) => left.month.localeCompare(right.month));
}

export function Analysis({ dataset, base, filters, weights, mode, filterBar }: AnalysisProps & { mode: "overview" | "hotspots"; filterBar: React.ReactNode }) {
  const { extract, error } = useGeography();
  const [radius, setRadius] = useState(150);
  const [minimum, setMinimum] = useState(4);
  const [displayCandidates, setDisplayCandidates] = useState(false);
  const [explore, setExplore] = useState({radius: 150, minimum: 4});
  const selected = useMemo(() => selectCrashes(dataset.crashes, filters), [dataset.crashes, filters]);
  const excluded = dataset.crashes.length - selected.length;
  const results = burden(selected, weights);
  const ranking = rankSites(dataset.sites, selected, weights);
  const located = selected.filter(({point}) => point !== null);
  const points = crashMarkers(located.slice(0, 1200));
  const trendRows = trend(selected);
  const offHighway = useMemo(() => selected.filter((row) => row.point && row.match?.confidence === "high" &&
    DEMO_ROADS.some((road) => road.id === row.match?.roadId && !road.isNationalHighway)), [selected]);
  const clusterRequest = useMemo<AnalysisRequest | null>(() => mode === "hotspots" ? {
    type: "cluster", points: offHighway.map(({point}) => ({point})), radius: explore.radius, minimum: explore.minimum,
  } : null, [mode, offHighway, explore]);
  const screenRequest = useMemo<AnalysisRequest | null>(() => mode === "hotspots" ? {
    type: "screen", crashes: dataset.crashes,
    completeCoverage: dataset.provenance.parameters.coverageComplete === true && dataset.crashes.some(({ period }) => period === "historical"),
  } : null, [mode, dataset.crashes, dataset.provenance.parameters.coverageComplete]);
  const clusterResponse = useSpatialAnalysis(clusterRequest);
  const screenResponse = useSpatialAnalysis(screenRequest);
  const clusters = clusterResponse?.type === "cluster" ? clusterResponse.result : null;
  const screening = screenResponse?.type === "screen" ? screenResponse.result : null;
  const candidateLines = displayCandidates ? (screening?.windows ?? []).flatMap((window, index) => {
    const road = DEMO_ROADS.find(({id}) => id === window.roadId);
    return road ? [{id: "window-" + index, shapes: [corridorSegment(road.path, window.startM, window.endM)], color: "#98555a", weight: 4}] : [];
  }) : [];

  function exportEvidence(kind: "csv" | "geojson") {
    const files = buildEvidenceExports(dataset, filters, weights);
    if (kind === "csv") download("margsuraksha-synthetic-crashes.csv", files.csv);
    else download("margsuraksha-synthetic-crashes.geojson", files.geojson, "application/geo+json");
  }

  return <div className="stack">
    <Heading label={mode === "overview" ? "District observatory" : "Crash analysis"} text={mode === "overview" ? "Road safety overview" : "Hotspot explorer"} description={mode === "overview" ? "Track recorded crash burden, inspect priority sites and follow up on interventions." : "Rank example sites, screen National Highway chainage and explore non-NH clusters."}>
      {mode === "overview" ? <Link className="btn btn-primary" href={base + "/reports/committee"}>Committee scorecard <ArrowRight size={15} aria-hidden /></Link> :
        <><button className="btn" onClick={() => exportEvidence("csv")}><ArrowDownToLine size={15} aria-hidden />Export CSV</button><button className="btn" onClick={() => exportEvidence("geojson")}>Export GeoJSON</button></>}
    </Heading>
    {filterBar}
    <div className="metrics">
      <Metric label="Crash events" value={number(results.events)} detail={excluded + " excluded by evidence filters"} icon={Route} />
      <Metric label="Known fatalities" value={results.deathsKnown ? number(results.deaths) : "Unavailable"} detail={results.deathsKnown + " of " + results.events + " events with counts"} icon={ShieldAlert} />
      <Metric label="Known serious injuries" value={results.seriousInjuriesKnown ? number(results.seriousInjuries) : "Unavailable"} detail={results.seriousInjuriesKnown + " of " + results.events + " events with counts"} icon={HeartPulse} />
      <Metric label="Illustrative priority score" value={results.events ? number(results.score, 1) : "Unavailable"} detail={weights.fatal + " fatal · " + weights.grievous + " grievous · " + weights.minor + " minor weights"} icon={CircleAlert} />
    </div>
    <div className="split">
      <Panel title="Crash locations" description={located.length + " mapped of " + results.events + " crashes · " + (results.events - located.length) + " missing valid coordinates" + (located.length > points.length ? " · " + points.length + " points visible on map" : "")}>
        {error && <p className="notice notice-warn">{error}</p>}
        <RoadMap extract={extract} points={points} lines={candidateLines} center={[25.516, 86.542]} zoom={11} />
        {screening && <Field label="Show full-rule NH windows (2023–2025)"><input type="checkbox" checked={displayCandidates} onChange={(event) => setDisplayCandidates(event.target.checked)} /></Field>}
        <div className="map-legend">{Object.entries(severityNames).map(([severity, label]) => <span key={severity}><i aria-hidden className="legend-dot" style={{background: severityColors[severity as Severity]}} />{label}</span>)}</div>
      </Panel>
      <div className="stack">
        <Panel title="Recorded crash trend" description="Monthly distinct events in the selected scope · Asia/Kolkata">
          {trendRows.length ? <><div className="chart">
            <ResponsiveContainer width="100%" height="100%" minWidth={1}><AreaChart data={trendRows} margin={{ left: -20, right: 12, top: 8 }}>
              <CartesianGrid stroke="#e4ede4" strokeDasharray="4 3" vertical={false} /><XAxis dataKey="month" minTickGap={20} fontSize={11} /><YAxis allowDecimals={false} fontSize={11} /><Tooltip />
              <Area type="monotone" dataKey="events" name="Crash events" stroke="#226c51" fill="#d9eee0" strokeWidth={2} />
            </AreaChart></ResponsiveContainer>
          </div><details><summary>Monthly trend values</summary><Table headers={["Month","Events"]} rows={trendRows.map(({month,events}) => ({key:month,cells:[month,events]}))} /></details></> : <p className="empty">No events in this scope.</p>}
        </Panel>
        <Panel title="Score components" description="Recorded burden and illustrative assumptions. Exposure data are unavailable.">
          <Table headers={["Event class", "Events", "Weight", "Contribution"]} rows={Object.entries(weights).map(([key, weight]) => ({
            key, cells: [severityNames[key as Severity], results.severity[key as Severity], weight, number(results.components[key as keyof Weights], 1)],
          }))} />
        </Panel>
      </div>
    </div>
    <Panel title="Priority site ranking" description="Site catchments can overlap. District totals use distinct events across the selected scope."
      action={mode === "overview" && <Link href={base + "/hotspots"} className="btn">Explore hotspots <ArrowRight size={14} aria-hidden /></Link>}>
      <Table headers={["Rank", "Example site", "Context", "Fatal", "Grievous", "Minor", "Events", "Score"]} rows={ranking.filter((row) => row.burden.events > 0).map((row, index) => ({
        key: row.site.id, cells: [index + 1, <Link key="site" href={base + "/sites/" + row.site.id}>{row.site.name}</Link>, row.site.context, row.burden.severity.fatal, row.burden.severity.grievous, row.burden.severity.minor, row.burden.events, <strong key="score">{row.burden.score}</strong>],
      }))} />
    </Panel>
    {mode === "hotspots" && !screening && <Panel title="National Highway candidate screening">
      {screenResponse?.type === "error" ? <p role="alert" className="notice notice-error">{screenResponse.message}</p> : <p role="status" className="muted">Screening ordered road chainage…</p>}
    </Panel>}
    {screening && <Panel title="National Highway candidate screening" description={"Fixed full data screen " + screening.start + " to " + screening.end + ". Exploration controls above do not change this screen."}>
      <p>Sliding 500 m windows on ordered analysis chainage. A candidate meets at least five distinct fatal or grievous crashes, or ten known fatalities. Each window requires authority review.</p>
      <div className="row small"><span className="tag">{screening.windows.length} qualifying windows</span><span className="tag tag-gray">{screening.groups.length} display groups</span><span>{screening.eligible} eligible NH events · {screening.excluded} excluded for uncertain or unavailable matches · {screening.outsideNationalHighways} matched to non-NH roads</span><strong>{screening.status.replaceAll("_", " ")}</strong></div>
      <p className="small muted">{screening.completeCoverage ? "Complete fixture years. Coverage describes the synthetic fixture." : "Available coverage is incomplete. Unmet thresholds have insufficient evidence."} Overlapping windows share crash IDs and cannot be summed as district totals.</p>
      <ScreeningTable screening={screening} />
    </Panel>}
    {mode === "hotspots" && <Panel title="Exploratory non-NH DBSCAN" description="Uses geodesic distance in metres among high-confidence mapped events on non-NH corridors.">
      <form className="filters" onSubmit={(event) => { event.preventDefault(); setExplore({radius, minimum}); }}>
        <Field label="Radius (m)"><input type="number" value={radius} min={10} max={1000} required onChange={(event) => setRadius(Number(event.target.value))} /></Field>
        <Field label="Minimum points"><input type="number" value={minimum} min={2} max={100} required onChange={(event) => setMinimum(Number(event.target.value))} /></Field>
        <button className="btn" type="submit">Run clustering</button>
      </form>
      {clusters ? <>
        <p className="small muted" style={{marginTop: ".55rem"}}>{offHighway.length} usable non-NH points · {selected.length - offHighway.length} outside the non-NH subset · {clusters.sizes.length} clusters at {explore.radius} m / {explore.minimum} points · {clusters.noise} unclustered · {clusters.sensitivityCount} clusters at {Math.round(explore.radius * 1.25)} m. {offHighway.length < explore.minimum ? "Low sample for this minimum." : "Parameters are exploratory."}</p>
        <Table headers={["Cluster", "Distinct events"]} rows={clusters.sizes.map((count, index) => ({key: String(index),cells: [index + 1, count]}))} />
      </> : clusterResponse?.type === "error" ? <p role="alert" className="notice notice-error">{clusterResponse.message}</p> : <p role="status" className="muted">Clustering selected road events…</p>}
    </Panel>}
  </div>;
}

function ScreeningTable({screening}: {screening: Screening}) {
  return screening.groups.length ? <div className="stack">{screening.groups.map((group, groupIndex) => <details key={groupIndex}>
    <summary>{DEMO_ROADS.find(({id}) => id === group.roadId)?.name ?? group.roadId} · {group.windows.length} overlapping candidate window(s)</summary>
    <CandidateWindows windows={group.windows} />
  </details>)}</div> : <p className="empty">No qualifying windows in the available records.</p>;
}

function CandidateWindows({ windows }: { windows: Screening["windows"] }) {
  const [page, setPage] = useState(0);
  const total = Math.max(1, Math.ceil(windows.length / 15));
  const current = Math.min(page, total - 1);
  return <>
    <Table headers={["Start (m)", "End (m)", "Length (m)", "Eligible crashes", "Known deaths", "Evidence"]} rows={windows.slice(current * 15, (current + 1) * 15).map((window) => ({
      key: String(window.startM), cells: [number(window.startM, 1), number(window.endM, 1), window.lengthM, window.fatalGrievous, window.deaths, <details key="ids"><summary>Crash IDs</summary>{window.crashIds.join(", ")}</details>],
    }))} />
    {total > 1 && <div className="row small"><button className="btn" disabled={current === 0} onClick={() => setPage(current - 1)}>Previous windows</button><span>Page {current + 1} of {total}</span><button className="btn" disabled={current + 1 === total} onClick={() => setPage(current + 1)}>Next windows</button></div>}
  </>;
}
