"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Activity, Building2, ClipboardCheck, FileBarChart2, Gauge, Hospital, LayoutDashboard, MapPinned, Navigation, Upload } from "lucide-react";
import { AS_OF, SEVERITIES, type Dataset, type Filters, type Weights } from "@/lib/domain/model";
import { DEFAULT_FILTERS, DEFAULT_WEIGHTS } from "@/lib/domain/analysis";
import { DEMO_ROADS } from "@/lib/domain/fixtures";
import { demoRepository } from "@/lib/repository/demo";
import type { Change, Repository } from "@/lib/repository/types";
import { Actions } from "./Actions";
import { Evidence } from "./Evidence";
import { Analysis } from "./Analysis";
import { Response } from "./Response";
import { Speed } from "./Speed";
import { Reports } from "./Reports";
import { Sites } from "./Sites";
import { Field, Heading, severityNames } from "./ui";

const items = [
  ["", "Overview", LayoutDashboard],
  ["imports", "Imports & quality", Upload],
  ["hotspots", "Hotspot explorer", MapPinned],
  ["sites", "Site audits", ClipboardCheck],
  ["response", "Post-crash response", Hospital],
  ["speed", "Speed survey", Gauge],
  ["actions", "Action register", Activity],
  ["reports", "Reports & methods", FileBarChart2],
] as const;
type Workspace = { id: string; role: "admin" | "analyst" | "viewer" };
// Client-side navigation remounts screens. Keep the tab's memory fallback across those mounts.
const demoStore = demoRepository();

function readSelection(base: string): { filters: Filters; weights: Weights } {
  const fallback = { filters: DEFAULT_FILTERS, weights: DEFAULT_WEIGHTS };
  try {
    const serialized = sessionStorage.getItem("observatory-selection:" + base);
    if (serialized) return JSON.parse(serialized);
  } catch { /* Session storage is optional. */ }
  return fallback;
}

export function Observatory({ base = "/demo", workspace, children }: { base?: "/demo" | "/workspace"; workspace?: Workspace; children?: React.ReactNode }) {
  const pathname = usePathname();
  const [screen = "", entity = ""] = pathname.slice(base.length).split("/").filter(Boolean);
  const [dataset, setDataset] = useState<Dataset | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [memory, setMemory] = useState(false);
  const [selection, setSelection] = useState({ filters: DEFAULT_FILTERS, weights: DEFAULT_WEIGHTS });
  const [reset, setReset] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [loading, setLoading] = useState(true);
  const repository = useRef<Repository | null>(null);
  const canEdit = workspace?.role !== "viewer";
  const repositoryId = workspace?.id;
  const stateKey = base + (repositoryId ?? "");

  const load = useCallback(async (active: () => boolean = () => true) => {
    try {
      const store = base === "/demo" ? demoStore : repositoryId
        ? (await import("@/lib/workspace/repository")).connectedRepository(repositoryId)
        : null;
      if (!store) throw new Error("Choose an authorized workspace to continue.");
      const value = await store.load();
      if (!active()) return;
      repository.current = store;
      setDataset(value);
      setMemory(store.storageStatus?.() === "memory");
      setError("");
    } catch (failure) {
      if (active()) setError(failure instanceof Error ? failure.message : "The dataset could not be loaded.");
    } finally {
      if (active()) setLoading(false);
    }
  }, [base, repositoryId]);

  useEffect(() => {
    let mounted = true;
    queueMicrotask(() => {
      if (!mounted) return;
      setSelection(readSelection(stateKey));
      void load(() => mounted);
    });
    return () => { mounted = false; };
  }, [load, stateKey]);

  function choose(filters: Filters, weights = selection.weights) {
    const value = { filters, weights };
    setSelection(value);
    try { sessionStorage.setItem("observatory-selection:" + stateKey, JSON.stringify(value)); } catch { /* Selection remains available in this page. */ }
  }

  async function save(change: Change) {
    if (!canEdit || !repository.current) return false;
    setNotice("");
    setError("");
    try {
      const store = repository.current;
      const updated = await store.commit(change);
      setDataset(updated);
      setMemory(store.storageStatus?.() === "memory");
      setNotice(change.kind === "reset" ? "This browser’s demonstration data was reset." : change.kind === "seed"
        ? `Workspace totals after seeding · ${updated.crashes.length} crashes, ${updated.episodes.length} care episodes, ${updated.sites.length} sites, ${updated.audits.length} audits, ${updated.surveys.length} speed surveys, ${updated.actions.length} actions and ${updated.batches.length} import batches.`
        : "Changes saved.");
      return true;
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Changes could not be saved.");
      return false;
    }
  }

  async function seedWorkspace() {
    setSeeding(true);
    try { await save({ kind: "seed" }); } finally { setSeeding(false); }
  }

  const { filters, weights } = selection;
  const shared = dataset ? { dataset, base, filters, weights } : null;
  const needsCrashData = workspace && dataset?.crashes.length === 0;
  const seedButton = workspace?.role === "admin" && <button className="btn" disabled={seeding} onClick={() => void seedWorkspace()}>
    {seeding ? "Loading synthetic records…" : "Seed synthetic workspace"}
  </button>;
  return <div className="app-shell">
    <a className="sr-only-focus" href="#main-content">Skip to main content</a>
    <aside className="sidebar no-print" aria-label="Application sidebar">
      <Link href={base} className="brand"><span className="brand-icon"><Navigation size={21} aria-hidden /></span><span><strong>MargSuraksha</strong><small>Road Safety Observatory</small></span></Link>
      <nav aria-label="Main navigation" className="nav-links">
        {items.map(([path, name, Icon]) => <Link href={path ? base + "/" + path : base} key={path} aria-current={path === screen ? "page" : undefined}><Icon size={17} aria-hidden />{name}</Link>)}
      </nav>
      <div className="sidebar-footer">
        <strong>Khagaria · Bihar</strong><br />Track 1 interview pilot
        <div style={{marginTop: ".65rem"}}><Link prefetch={false} href={base === "/demo" ? "/workspace" : "/demo"}>{base === "/demo" ? "Connected workspace" : "Open public demo"}</Link>{children}</div>
      </div>
    </aside>
    <div className="main-column">
      <div className="utility no-print">
        <div className="utility-label"><Building2 size={16} aria-hidden /> Khagaria District <span className="small">/ Road Safety</span></div>
        <div className="row"><span className="tag tag-warm">{base === "/demo" ? "Synthetic demo" : "Synthetic workspace"}</span>
          {workspace ? <span className="tag tag-gray">{workspace.role}</span> : <span className="small muted">As of 08 Dec 2026</span>}
        </div>
      </div>
      <main id="main-content" className="content" tabIndex={-1}>
        <div className="stack">
          {memory && <p className="notice notice-warn no-print" role="status">Browser storage is unavailable. Changes are held in memory and will be lost when this page is closed or reloaded.</p>}
          {error && <div className="notice notice-error no-print" role="alert">{error}{!dataset && <div className="row" style={{marginTop: ".4rem"}}><button className="btn" onClick={() => { setLoading(true); void load(); }}>Retry connection</button><Link href="/demo">Open synthetic demo</Link></div>}</div>}
          {notice && <p className="notice no-print" role="status">{notice}</p>}
          {loading && <p className="empty" role="status">Loading {base === "/demo" ? "synthetic records" : "workspace records"}…</p>}
          {shared && <>
            {screen === "" && needsCrashData && <section className="notice no-print" aria-label="Workspace data setup">
              <h2>This workspace has no crash events</h2>
              <p>The public demo has its own browser data. {workspace.role === "admin"
                ? "Load the demonstration records here to populate this workspace. Existing records and edits are preserved."
                : "A workspace administrator can load the demonstration records here."}</p>
              {seedButton}
            </section>}
            {["sites", "response", "reports"].includes(screen) && !["committee", "dossier"].includes(entity) && <FilterPanel {...shared} choose={choose} />}
            {screen === "" && <Analysis {...shared} mode="overview" filterBar={<FilterPanel {...shared} choose={choose} />} />}
            {screen === "hotspots" && <Analysis {...shared} mode="hotspots" filterBar={<FilterPanel {...shared} choose={choose} />} />}
            {screen === "imports" && <Evidence dataset={shared.dataset} canEdit={canEdit} save={save} />}
            {screen === "sites" && <Sites {...shared} siteId={entity} canEdit={canEdit} save={save} />}
            {screen === "response" && <Response {...shared} />}
            {screen === "speed" && <Speed dataset={shared.dataset} labelForSite={entity} canEdit={canEdit} save={save} />}
            {screen === "actions" && <Actions key={entity} dataset={shared.dataset} canEdit={canEdit} save={save} initialSite={entity || undefined} />}
            {screen === "reports" && <Reports {...shared} report={entity} siteId={pathname.split("/").slice(4).join("/")} />}
            {!items.some(([path]) => path === screen) && <Heading label="Navigation" text="Screen unavailable" description="Choose an observatory screen from the navigation." />}
            {screen === "" && <div className="no-print row small muted">
              <span>{base === "/demo" ? "Local browser data" : "Access-controlled workspace"} · Fixed demo reference date {AS_OF}</span>
              {base === "/demo" && (!reset ? <button className="btn btn-quiet" onClick={() => setReset(true)}>Reset demo</button> :
                <><button className="btn" onClick={async () => { if (await save({ kind: "reset" })) { choose(DEFAULT_FILTERS, DEFAULT_WEIGHTS); setReset(false); } }}>Confirm reset</button><button className="btn btn-quiet" onClick={() => setReset(false)}>Keep local edits</button></>)}
              {!needsCrashData && seedButton}
              <Link prefetch={false} href={base === "/demo" ? "/workspace" : "/demo"}>{base === "/demo" ? "Connected workspace" : "Open public demo"}</Link>
            </div>}
          </>}
        </div>
      </main>
    </div>
  </div>;
}

function FilterPanel({ dataset, filters, weights, choose }: { dataset: Dataset; filters: Filters; weights: Weights; choose: (filters: Filters, weights?: Weights) => void }) {
  function update<K extends keyof Filters>(key: K, value: Filters[K]) { choose({ ...filters, [key]: value }); }
  const roads = [...new Set(dataset.crashes.flatMap((crash) => crash.match ? [crash.match.roadId] : []))].sort();
  const stations = [...new Set(dataset.crashes.map(({ policeStation }) => policeStation))].filter(Boolean).sort();
  const users = [...new Set(dataset.crashes.flatMap(({ roadUsers }) => roadUsers))].sort();
  return <section className="panel no-print" aria-label="Evidence filters">
    <div className="row" style={{justifyContent: "space-between", marginBottom: ".5rem"}}>
      <h2 style={{fontSize: ".92rem", margin: 0}}>Evidence filters</h2>
      <div className="row">
        <button className="btn btn-quiet" onClick={() => choose({ ...filters, start: "2023-01-01", end: "2025-12-31" })}>2023–2025</button>
        <button className="btn btn-quiet" onClick={() => choose({ ...filters, start: "2026-01-01", end: "2026-12-07" })}>2026 YTD</button>
        <button className="btn btn-quiet" onClick={() => choose({ start: "", end: "", road: "", policeStation: "", severity: "", roadUser: "" })}>Clear filters</button>
        <button className="btn btn-quiet" onClick={() => choose(DEFAULT_FILTERS, DEFAULT_WEIGHTS)}>Reset filters</button>
      </div>
    </div>
    <div className="filters">
      <Field label="Start date"><input type="date" value={filters.start} onChange={(event) => update("start", event.target.value)} /></Field>
      <Field label="End date"><input type="date" value={filters.end} onChange={(event) => update("end", event.target.value)} /></Field>
      <Field label="Road"><select value={filters.road} onChange={(event) => update("road", event.target.value)}><option value="">All roads</option>{roads.map((road) => <option key={road} value={road}>{DEMO_ROADS.find(({id}) => id === road)?.name ?? road}</option>)}</select></Field>
      <Field label="Police station"><select value={filters.policeStation} onChange={(event) => update("policeStation", event.target.value)}><option value="">All stations</option>{stations.map((station) => <option key={station}>{station}</option>)}</select></Field>
      <Field label="Severity"><select value={filters.severity} onChange={(event) => update("severity", event.target.value as Filters["severity"])}><option value="">All severities</option>{SEVERITIES.map((severity) => <option value={severity} key={severity}>{severityNames[severity]}</option>)}</select></Field>
      <Field label="Road-user involvement"><select value={filters.roadUser} onChange={(event) => update("roadUser", event.target.value)}><option value="">All road users</option>{users.map((user) => <option key={user}>{user}</option>)}</select></Field>
    </div>
    {filters.start && filters.end && filters.start > filters.end && <p className="notice notice-warn">The end date precedes the start date.</p>}
    <details style={{marginTop: ".5rem"}}><summary>Illustrative priority weights</summary><div className="filters">
      {(["fatal", "grievous", "minor"] as const).map((severity) => <Field key={severity} label={severityNames[severity] + " weight"}>
        <input type="number" min={0} max={100} value={weights[severity]} onChange={(event) => choose(filters, { ...weights, [severity]: Math.max(0, Math.min(100, Number(event.target.value) || 0)) })} />
      </Field>)}
    </div></details>
  </section>;
}
