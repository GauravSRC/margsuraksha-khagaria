"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ArrowRight, ClipboardCheck, Clock3, MapPin, Route } from "lucide-react";
import { burden, crashPatterns, selectCrashes, siteCrashes } from "@/lib/domain/analysis";
import { kolkataDate, type Crash, type Site } from "@/lib/domain/model";
import { summarizeSpeed } from "@/lib/domain/speed";
import { buildGraph, defaultSpeeds, routeFacilities } from "@/lib/geo";
import type { Change } from "@/lib/repository/types";
import { crashMarkers, type AnalysisProps } from "./Analysis";
import { RoadMap, useGeography, type MapLine } from "./geography";
import { SiteAudit } from "./SiteAudit";
import { Field, Heading, Metric, number, Panel, Table, title } from "./ui";

type SiteProps = AnalysisProps & { siteId: string; canEdit: boolean; save: (change: Change) => Promise<boolean> };

export function Sites(props: SiteProps) {
  const { dataset, base, filters, siteId } = props;
  const site = dataset.sites.find(({id}) => id === siteId);
  const selected = selectCrashes(dataset.crashes, filters);
  if (siteId && !site) return <Heading label="Field evidence" text="Site unavailable" description="This dossier could not be found in the current dataset."><Link href={base + "/sites"} className="btn">All example sites</Link></Heading>;
  if (site) return <SiteDetail key={site.id} {...props} site={site} crashes={siteCrashes(site, selected)} />;
  return <div className="stack">
    <Heading label="Field evidence" text="Site audits" description="Eight synthetic example dossiers span highway, junction, market and non-NH settings." />
    {dataset.sites.length ? <div className="site-grid">{dataset.sites.map((row) => <Link className="panel site-card" href={base + "/sites/" + row.id} key={row.id}>
      <div className="row"><MapPin size={15} aria-hidden /><span className="tag tag-gray">{title(row.context)}</span></div>
      <h2 style={{marginTop: ".45rem"}}>{row.name}</h2><p className="small muted">{row.reason}</p>
      <p className="small">{siteCrashes(row, selected).length} selected events <ArrowRight style={{display: "inline"}} size={13} aria-hidden /></p>
    </Link>)}</div> : <p className="empty">No dossiers are available. An administrator can seed a new synthetic workspace from Overview.</p>}
  </div>;
}

function SiteDetail({ dataset, site, crashes, base, weights, canEdit, save }: SiteProps & {site: Site; crashes: Crash[]}) {
  const { extract, error } = useGeography();
  const [band, setBand] = useState<15 | 30 | 60>(15);
  const [displayEdges, setDisplayEdges] = useState(true);
  const [roadClass, setRoadClass] = useState("trunk");
  const [speeds, setSpeeds] = useState(defaultSpeeds);
  const [classSpeed, setClassSpeed] = useState<number>(defaultSpeeds.trunk);
  const graph = useMemo(() => extract ? buildGraph(extract, speeds) : null, [extract, speeds]);
  const routes = useMemo(() => graph && extract ? routeFacilities(graph, site.point, extract.facilities) : null, [graph, extract, site.point]);
  const lines: MapLine[] = [];
  if (displayEdges && routes) lines.push({id:"reachable", shapes:routes.reachable[band].map((edge) => [edge.from, edge.to]), color:"#55a386", weight:2});
  if (routes?.fastest?.path.length) lines.push({id:"fastest-route", shapes:[routes.fastest.path], color:"#22574e", weight:5});
  const points = [
    ...crashMarkers(crashes),
    {id: site.id, point: site.point, label: site.name, color:"#27463e"},
    ...(extract?.facilities.map((facility) => ({id: facility.id, point:facility.point, label:facility.name + " · care capability unknown", color:"#4b63a1"})) ?? []),
  ];
  const summary = burden(crashes, weights);
  const audits = dataset.audits.filter(({siteId}) => siteId === site.id);
  const surveys = dataset.surveys.filter(({siteId}) => siteId === site.id);
  const actions = dataset.actions.filter(({siteId}) => siteId === site.id);
  return <div className="stack">
    <Heading label={"Site dossier · " + title(site.context)} text={site.name} description={site.reason}>
      <Link className="btn" href={base + "/sites"}>All sites</Link>
      <Link className="btn btn-primary" href={base + "/reports/dossier/" + site.id}>Printable dossier</Link>
    </Heading>
    <div className="metrics">
      <Metric label="Selected crash events" value={summary.events} detail={site.scopeM + " m example catchment"} icon={Route} />
      <Metric label="Fatal and grievous events" value={summary.severity.fatal + summary.severity.grievous} detail="Distinct severity classes" icon={MapPin} />
      <Metric label="Field verification" value={site.verification === "synthetic" ? "Pending" : title(site.verification)} detail="Synthetic observation history" icon={ClipboardCheck} />
      <Metric label="Fastest reachable facility" value={routes?.fastest?.minutes == null ? "Unavailable" : number(routes.fastest.minutes, 1) + " min"} detail={routes?.fastest?.facility.name ?? "Local planning estimate"} icon={Clock3} />
    </div>
    <Panel title="Local route planning" description="Dijkstra travel estimates on bundled road topology. Traffic, dispatch, ambulance availability and care delays are outside these estimates.">
      {error && <p className="notice notice-warn">{error}</p>}
      {extract?.metadata.kind === "schematic" && <p className="notice notice-warn">Schematic routing fixture. Facility and travel-time data are illustrative.</p>}
      <div className="filters no-print" style={{marginBottom: ".7rem"}}>
        <Field label="Estimated drive time"><select value={band} onChange={(event) => setBand(Number(event.target.value) as typeof band)}><option value={15}>15 minutes</option><option value={30}>30 minutes</option><option value={60}>60 minutes</option></select></Field>
        <Field label="Reachable road edges"><input type="checkbox" checked={displayEdges} onChange={(event) => setDisplayEdges(event.target.checked)} /></Field>
        <form className="row" style={{alignItems: "end"}} onSubmit={(event) => { event.preventDefault(); setSpeeds({ ...speeds, [roadClass]: classSpeed }); }}>
          <Field label="Road class"><select value={roadClass} onChange={(event) => { setRoadClass(event.target.value); setClassSpeed(speeds[event.target.value]); }}>{Object.keys(speeds).map((key) => <option key={key} value={key}>{title(key)}</option>)}</select></Field>
          <Field label="Assumed speed (km/h)"><input type="number" required min={5} max={120} value={classSpeed} onChange={(event) => setClassSpeed(Number(event.target.value))} /></Field><button className="btn">Recalculate route</button>
        </form>
      </div>
      <RoadMap extract={extract} points={points} lines={lines} center={site.point} zoom={14} />
      {routes && <>
        <p className="small muted">Reachable edge segments · 15 min {routes.reachable[15].length} · 30 min {routes.reachable[30].length} · 60 min {routes.reachable[60].length}. {routes.origin ? "Origin offset from routable network: " + number(routes.origin.distanceM, 1) + " m." : "No in-range routable origin."}</p>
        <Table headers={["Reachable facility", "Estimated road minutes", "Route status", "Location provenance"]} rows={routes.facilities.filter(({status}) => status === "reachable").map((row) => ({ key: row.facility.id, cells: [row.facility.name, number(row.minutes, 1), "Capability unknown", "OSM " + row.facility.osmType + " " + row.facility.osmId] }))} empty="No reachable facilities are available in the bundled extract." />
        <details><summary>Unreachable facilities ({routes.facilities.filter(({status}) => status !== "reachable").length})</summary>
          <Table headers={["Mapped facility", "Reason", "Location provenance"]} rows={routes.facilities.filter(({status}) => status !== "reachable").map((row) => ({ key: row.facility.id, cells: [row.facility.name, title(row.status) + " · capability unknown", "OSM " + row.facility.osmType + " " + row.facility.osmId] }))} empty="Every mapped facility is reachable from the selected site." />
        </details>
        <details><summary>Road speeds used in this estimate</summary><p className="small">{Object.entries(speeds).map(([road,speed]) => road + " " + speed + " km/h").join(" · ")}</p></details>
      </>}
    </Panel>
    <div className="split equal">
      <Panel title="Crash patterns" description="Road-user categories describe crash involvement and can overlap.">
        <PatternTable crashes={crashes} />
      </Panel>
      <Panel title="Speed and follow-up" description="Engineering review and repeat measurements are needed before drawing conclusions.">
        <Table headers={["Survey", "Valid n", "P85 (km/h)"]} rows={surveys.map((survey) => {
          const stats = summarizeSpeed(survey.measurements);
          return {key: survey.id, cells:[survey.label, stats.n + (stats.lowN ? " · Low n" : ""), number(stats.p85, 1)]};
        })} />
        <Link className="btn" style={{marginTop: ".6rem"}} href={base + "/speed/" + site.id}>Open speed survey</Link>
      </Panel>
    </div>
    <SiteAudit site={site} audits={audits} canEdit={canEdit} save={save} />
    <Panel title="Proposed actions and follow-up" description="Repeat observations, speed measurements and case review under comparable conditions after implementation."
      action={<Link className="btn" href={base + "/actions/" + site.id}>Review {actions.length} actions</Link>}>
      <Table headers={["Proposed remedy", "Lead and ownership", "Review date", "Status"]} rows={actions.slice(0, 5).map((action) => ({
        key: action.id, cells: [action.remedy, action.leadAgency + (action.ownershipVerified ? " (verified)" : " (proposed)"), action.reviewDate, title(action.status)],
      }))} empty="No actions have been recorded for this site." />
    </Panel>
    <CrashHistory crashes={crashes} />
  </div>;
}

function CrashHistory({ crashes }: { crashes: Crash[] }) {
  const [page, setPage] = useState(0);
  const pages = Math.max(1, Math.ceil(crashes.length / 12));
  const index = Math.min(page, pages - 1);
  return <Panel title="Included crash history" description={crashes.length + " selected events. Original coordinates and analysis matches are retained independently."}>
    <Table headers={["Event", "Date", "Class", "Collision", "Match"]} rows={crashes.slice(index * 12, (index + 1) * 12).map((crash) => ({key:crash.id,cells:[
      crash.sourceId, kolkataDate(crash.occurredAt), title(crash.severity), crash.collisionType || "Unavailable",
      crash.match ? title(crash.match.confidence) + " · " + number(crash.match.distanceM, 1) + " m offset" : "Unmatched",
    ]}))} />
    {pages > 1 && <div className="row small" style={{marginTop: ".4rem"}}><button className="btn" disabled={index === 0} onClick={() => setPage(index - 1)}>Previous events</button><span>Page {index + 1} of {pages}</span><button className="btn" disabled={index + 1 === pages} onClick={() => setPage(index + 1)}>Next events</button></div>}
  </Panel>;
}

export function PatternTable({ crashes }: { crashes: Crash[] }) {
  const {hours, roadUsers, collisions} = crashPatterns(crashes);
  const groups = [
    ["Peak hours · Asia/Kolkata", [...hours].sort((a,b) => b.value - a.value)],
    ["Road user · nonexclusive", roadUsers],
    ["Collision type", collisions],
  ] as const;
  return <Table headers={["Pattern", "Recorded events"]} rows={groups.map(([heading, values]) => ({
    key: heading, cells: [heading, values.slice(0,4).map(({label,value}) => title(label) + " " + value).join(" · ") || "Unavailable"],
  }))} />;
}
