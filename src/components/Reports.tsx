"use client";

import Link from "next/link";
import { useState } from "react";
import { Download, FileText, Printer } from "lucide-react";
import { burden, monitoring, selectCrashes, siteCrashes } from "@/lib/domain/analysis";
import { AS_OF, formatTime, type Dataset, type Filters, type Site } from "@/lib/domain/model";
import { summarizeSpeed } from "@/lib/domain/speed";
import { crashMarkers, type AnalysisProps } from "./Analysis";
import { GeometryImage, useGeography } from "./geography";
import { buildEvidenceExports } from "./report-data";
import { PatternTable } from "./Sites";
import { download, Field, Heading, number, Panel, percent, Table, title } from "./ui";

export function Reports({ dataset, base, filters, weights, report, siteId }: AnalysisProps & { report: string; siteId: string }) {
  const [month, setMonth] = useState("");
  const { extract, error } = useGeography();
  const [generated] = useState(() => new Date().toISOString());
  const reportFilters = report === "committee" && month ? restrictMonth(filters, month) : filters;
  const { csv, geojson, metadata } = buildEvidenceExports(dataset, reportFilters, weights, generated);
  const site = dataset.sites.find(({id}) => id === siteId);
  const selected = selectCrashes(dataset.crashes, reportFilters);
  if (report === "committee" || (report === "dossier" && site)) return <div className="stack">
    <Heading label="Print-ready report" text={report === "committee" ? "Committee scorecard" : "Site dossier"}
      description="Use Print / Save as PDF. Bundled geometry is included in the print layout.">
      <Link className="btn" href={base + "/reports"}>Reports & methods</Link>
      <button className="btn btn-primary" onClick={() => window.print()}><Printer size={16} aria-hidden />Print / Save as PDF</button>
    </Heading>
    {report === "committee" && <div className="no-print panel" style={{maxWidth: 330}}>
      <Field label="Monthly reporting period (optional)"><input type="month" value={month} onChange={(event) => setMonth(event.target.value)} /></Field>
      <p className="small muted" style={{margin:".35rem 0 0"}}>A selected month narrows the active evidence scope.</p>
    </div>}
    {error && <p className="notice notice-warn no-print">{error}</p>}
    <article className="panel report-canvas" aria-label={report === "committee" ? "Printable committee scorecard" : "Printable site dossier"}>
      {report === "committee" ? <section className="report-page">
        <ReportHeader title="Committee scorecard" dataset={dataset} filters={reportFilters} generated={generated} metadata={metadata} />
        <GeometryImage extract={extract} points={crashMarkers(selected)} />
        <h2>Monitoring indicators</h2>
        <MonitoringTable dataset={dataset} crashes={selected} />
        <p className="report-meta">Review allocation and field checks. Site ownership remains proposed until the relevant agency verifies it. Period coverage and counts reflect the available synthetic evidence.</p>
      </section> : site && <Dossier dataset={dataset} site={site} base={base} filters={reportFilters} generated={generated} metadata={metadata} extract={extract} />}
    </article>
  </div>;

  return <div className="stack">
    <Heading label="Review and handover" text="Reports & methods" description="Export the current evidence scope, review the analytical assumptions or print a committee brief." />
    <div className="split equal">
      <Panel title="Committee scorecard" description="A one-page brief with all seven monitoring indicators and a map of the available evidence.">
        <Link className="btn btn-primary" href={base + "/reports/committee"}><FileText size={16} aria-hidden />Open print view</Link>
      </Panel>
      <Panel title="Evidence exports" description="CSV and GeoJSON carry the same crash selection, with source status, query filters, weights and data gaps.">
        <div className="row">
          <button className="btn" onClick={() => download("margsuraksha-synthetic-crashes.csv", csv)}><Download size={15} aria-hidden />Export CSV</button>
          <button className="btn" onClick={() => download("margsuraksha-synthetic-crashes.geojson", geojson, "application/geo+json")}>Export GeoJSON</button>
        </div>
      </Panel>
    </div>
    <Panel title="Monitoring indicators" description="Scope follows the evidence controls. The action calendar and speed surveys use their own eligible records.">
      <MonitoringTable dataset={dataset} crashes={selected} />
    </Panel>
    <Panel title="Methods and data readiness">
      <div className="stack">
        <div><h3>Event counting and illustrative weights</h3><p>One source event ID contributes one crash. Severity classes are mutually exclusive. Positive fatalities establish a fatal event. Grievous requires confirmed zero deaths and positive serious injuries. Missing counts stay unknown. Road-user categories are crash-level and nonexclusive.</p></div>
        <div><h3>National Highway screening</h3><p>Review approximately 500 m on ordered road chainage during 1 January 2023 through 31 December 2025. Five distinct fatal or grievous crashes, or ten known fatalities, meet the rule in available data. Windows retain their own IDs and overlap within display groups. Official chainage and local records require authority verification.</p></div>
        <div><h3>Exploratory mapping and travel</h3><p>DBSCAN uses geodesic metres and is sensitive to radius and sample size. Local travel estimates use mapped node connectivity and configurable road-class speeds. Facility capabilities require independent verification.</p></div>
        <div><h3>Future evaluation</h3><p>Empirical Bayes requires locally appropriate safety performance functions, comparable reference sites, configuration and exposure data such as traffic volume. Comparable before/after periods and a defensible design are needed for impact evaluation. Synthetic inputs demonstrate workflows and do not estimate exposure-adjusted risk.</p></div>
        <div><h3>References for professional review</h3><p className="small">The original observation form is intended for follow-up with IRC road safety audit, signs and markings guidance. This district pilot is designed to complement iRAD/e-DAR.</p>
          <div className="row"><a href="https://www.pib.gov.in/Pressreleaseshare.aspx?PRID=1806485&lang=2&reg=48">MoRTH screening definition</a><a href="https://coers.iitm.ac.in/irad/">iRAD / e-DAR</a><a href="https://highways.dot.gov/safety/hsip/hsip-noteworthy-practice-series-hsip-project-evaluation/project-evaluations-using">FHWA Empirical Bayes guidance</a></div>
        </div>
      </div>
    </Panel>
  </div>;
}

function restrictMonth(filters: Filters, month: string): Filters {
  const start = month + "-01";
  const [year, index] = month.split("-").map(Number);
  const day = new Date(Date.UTC(year, index, 0)).getUTCDate();
  const end = month + "-" + String(day).padStart(2, "0");
  return { ...filters, start: filters.start && filters.start > start ? filters.start : start, end: filters.end && filters.end < end ? filters.end : end };
}

function ReportHeader({ title: heading, dataset, filters, generated, metadata }: {
  title: string; dataset: Dataset; filters: Filters; generated: string; metadata: ReturnType<typeof buildEvidenceExports>["metadata"];
}) {
  const { analysis, weights } = metadata;
  return <>
    <span className="section-label">MargSuraksha · Khagaria · Synthetic interview demonstrator</span>
    <h1>{heading}</h1>
    <p className="report-meta">Period {filters.start || "All available dates"} to {filters.end || AS_OF} · Printed scope generated {formatTime(generated)} Asia/Kolkata · Demo as of {AS_OF}</p>
    <p className="report-meta">Source {dataset.provenance.source} ({dataset.provenance.status}) · {dataset.provenance.mappingVersion} · Dataset coverage {dataset.provenance.coverageStart ?? "Unknown"} to {dataset.provenance.coverageEnd ?? "Unknown"} · Source recorded {formatTime(dataset.provenance.importedAt)}.</p>
    <p className="report-meta">Filters · Road {filters.road || "All"} · Station {filters.policeStation || "All"} · Severity {filters.severity || "All"} · Involvement {filters.roadUser || "All"}.</p>
    <p className="report-meta">Weights · Fatal {weights.fatal} · Grievous {weights.grievous} · Minor {weights.minor}. Evidence gaps · {analysis.filteredOut} filtered out · {analysis.missingOriginalCoordinates} missing coordinates · {analysis.uncertainMatches} uncertain matches · fatality count known for {analysis.deathsKnown}/{analysis.events} events.</p>
  </>;
}

function Dossier({ dataset, site, base, filters, generated, metadata, extract }: {
  dataset: Dataset; site: Site; base: string; filters: Filters; generated: string; metadata: ReturnType<typeof buildEvidenceExports>["metadata"];
  extract: ReturnType<typeof useGeography>["extract"];
}) {
  const crashes = siteCrashes(site, selectCrashes(dataset.crashes, filters));
  const count = burden(crashes, metadata.weights);
  const actions = dataset.actions.filter(({siteId}) => siteId === site.id);
  const audits = dataset.audits.filter(({siteId}) => siteId === site.id);
  const surveys = dataset.surveys.filter(({siteId}) => siteId === site.id);
  return <>
    <section className="report-page">
      <ReportHeader title={site.name + " · Site dossier"} dataset={dataset} filters={filters} generated={generated} metadata={metadata} />
      <GeometryImage extract={extract} points={[...crashMarkers(crashes), {id:site.id,point:site.point,color:"#164734",label:site.name}]} center={site.point} />
      <h2>Selection and recorded events</h2>
      <p>{site.reason} {site.scopeM} m catchment. Field checks remain pending for synthetic examples.</p>
      <p>{count.events} distinct events · {count.severity.fatal} fatal · {count.severity.grievous} grievous · {count.severity.minor} minor · score {count.score}.</p>
      <PatternTable crashes={crashes} />
      <p className="report-meta">Crash IDs ({crashes.length}) · {crashes.slice(0, 12).map(({sourceId}) => sourceId).join(", ") || "None recorded"}{crashes.length > 12 ? " · Full history in the application." : ""}</p>
    </section>
    <section className="report-page">
      <span className="section-label">Synthetic site dossier · {site.name}</span>
      <h2>Day and night observations</h2>
      <Table headers={["Period","Observations","Manual conflicts"]} rows={audits.map((row) => ({key:row.id, cells:[
        title(row.period) + " · " + title(row.status), Object.entries(row.observations).slice(0, 5).map(([key,value]) => key + ": " + value).join(" · ") + (row.notes ? " · " + row.notes : ""),
        row.conflictCount == null ? "Unavailable" : row.conflictCount + " in " + (row.durationMinutes ?? "unknown") + " min",
      ]})).slice(0, 4)} />
      <h2>Speed and follow-up</h2>
      <Table headers={["Survey","Valid n","P85 (km/h)"]} rows={surveys.slice(0,4).map((survey) => {
        const stats = summarizeSpeed(survey.measurements);
        return {key:survey.id,cells:[survey.label,stats.n + (stats.lowN ? " · Low n" : ""),number(stats.p85,1)]};
      })} />
      <h2>Proposed and assigned actions</h2>
      <Table headers={["Issue / remedy","Accountable lead","Target","Status"]} rows={actions.slice(0,6).map((action) => ({key:action.id,cells:[
        action.issue + " · " + action.remedy, action.leadAgency + (action.ownershipVerified ? " (verified)" : " (proposed)"), action.dueDate, title(action.status),
      ]}))} />
      <p className="report-meta">Draft remedies require field evidence and engineering review. Repeat counts, speed survey and case journey review under comparable conditions after implementation.</p>
      <Link className="btn no-print" href={base + "/sites/" + site.id}>Open interactive dossier</Link>
    </section>
  </>;
}

function MonitoringTable({ dataset, crashes }: { dataset: Dataset; crashes: Dataset["crashes"] }) {
  const metrics = monitoring(dataset, crashes);
  const onTime = metrics.onTimeActions;
  const care = metrics.goldenHour;
  const speed = metrics.p85;
  const validity = metrics.dataValidity;
  const response = metrics.medianAmbulanceResponse;
  return <Table headers={["Indicator", "Recorded result", "Denominator / interpretation"]} rows={[
    {key:"serious",cells:["Serious crashes at treated sites", number(metrics.seriousCrashesAtTreatedSites), "Distinct fatal or grievous events in treated-site catchments"]},
    {key:"deaths",cells:["Deaths per 100 crashes", number(metrics.deathsPer100Crashes,1), crashes.length + " distinct recorded events · rates may exceed 100"]},
    {key:"speed",cells:["P85 speed", speed.p85 == null ? "Unavailable" : number(speed.p85,1) + " km/h", speed.n + " valid traversals across saved surveys" + (speed.lowN ? " · Low n" : "")]},
    {key:"actions",cells:["Actions completed by original due date", percent(onTime.rate), onTime.numerator + " on time of " + onTime.denominator + " due, noncancelled actions across the register"]},
    {key:"response",cells:["Median call-to-scene response", response.median == null ? "Unavailable" : number(response.median,1) + " min", response.n + " valid of " + response.N + " eligible episodes"]},
    {key:"golden",cells:["Golden-hour access", percent(care.successRate), care.achieved + "/" + care.known + " known · " + percent(care.coverage) + " outcome coverage"]},
    {key:"validity",cells:["Essential-field validity", percent(validity.rate), validity.numerator + " of " + validity.denominator + " evaluated rows · ID, date, resolved severity, location, and no severity contradiction"]},
  ]} />;
}
