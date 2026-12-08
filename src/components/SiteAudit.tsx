"use client";

import { Fragment, useState, type FormEvent } from "react";
import { AS_OF, AUDIT_ITEMS, type Audit, type Site } from "@/lib/domain/model";
import type { Change } from "@/lib/repository/types";
import { Field, Panel, Table, title } from "./ui";

const conditions = ["Not assessed", "Adequate", "Needs review", "Hazard observed"];
const emptyAudit = (siteId: string, period: Audit["period"]): Audit => ({
  id: crypto.randomUUID(), siteId, period, observedAt: AS_OF, status: "draft", observations: {}, notes: "",
  conflictCount: null, durationMinutes: null,
});

export function SiteAudit({ site, audits, canEdit, save }: {
  site: Site; audits: Audit[]; canEdit: boolean; save: (change: Change) => Promise<boolean>;
}) {
  const [audit, setAudit] = useState<Audit | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  function change<K extends keyof Audit>(key: K, value: Audit[K]) {
    setAudit((current) => current && { ...current, [key]: value });
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!audit || busy) return;
    if (audit.conflictCount !== null && (audit.durationMinutes === null || audit.durationMinutes <= 0)) {
      setError("Enter a positive observation duration when recording a conflict count.");
      return;
    }
    if (audit.notes.trim().length === 0 && Object.keys(audit.observations).length === 0) {
      setError("Record an observation or a note before saving.");
      return;
    }
    setBusy(true);
    if (await save({ kind: "audit", value: audit })) { setAudit(null); setError(""); }
    setBusy(false);
  }
  return <Panel title="Day and night audit" description="Original observation form. Seeded observations are illustrative and await field verification.">
    {canEdit && <div className="row" style={{marginBottom: ".65rem"}}>
      <button className="btn" onClick={() => { setAudit(emptyAudit(site.id, "day")); setError(""); }}>New day audit</button>
      <button className="btn" onClick={() => { setAudit(emptyAudit(site.id, "night")); setError(""); }}>New night audit</button>
    </div>}
    {audit && <form className="form-grid" onSubmit={submit} style={{marginBottom: "1rem"}}>
      <Field label="Observation period"><select value={audit.period} onChange={(event) => change("period", event.target.value as Audit["period"])}><option value="day">Day</option><option value="night">Night</option></select></Field>
      <Field label="Observation date"><input type="date" required value={audit.observedAt.slice(0, 10)} onChange={(event) => change("observedAt", event.target.value)} /></Field>
      {AUDIT_ITEMS.map((item) => <Field key={item} label={item}><select value={audit.observations[item] ?? conditions[0]} onChange={(event) => change("observations", { ...audit.observations, [item]: event.target.value })}>
        {[...new Set([...conditions, ...(audit.observations[item] ? [audit.observations[item]] : [])])].map((condition) => <option key={condition}>{condition}</option>)}
      </select></Field>)}
      <Field label="Notes and evidence reference" wide><textarea maxLength={1200} value={audit.notes} onChange={(event) => change("notes", event.target.value)} /></Field>
      <Field label="Observation duration (minutes)"><input type="number" min={1} max={720} value={audit.durationMinutes ?? ""} onChange={(event) => change("durationMinutes", event.target.value ? Number(event.target.value) : null)} /></Field>
      <Field label="Manual conflict count"><input type="number" min={0} max={10000} value={audit.conflictCount ?? ""} onChange={(event) => change("conflictCount", event.target.value ? Number(event.target.value) : null)} /></Field>
      <p className="muted small wide">Count an observed evasive braking, swerving or stopping event involving interacting road users. Record the duration and context in the notes.</p>
      <Field label="Review status"><select value={audit.status} onChange={(event) => change("status", event.target.value as Audit["status"])}><option value="draft">Draft</option><option value="needs-review">Needs review</option><option value="reviewed">Reviewed</option></select></Field>
      {error && <p className="notice notice-error wide" role="alert">{error}</p>}
      <div className="row wide"><button className="btn btn-primary" disabled={busy}>Save audit</button><button className="btn" type="button" onClick={() => setAudit(null)}>Cancel edit</button></div>
    </form>}
    <Table headers={["Period", "Observations", "Conflicts / observation", "Review"]} rows={audits.map((row) => ({
      key: row.id, cells: [
        <Fragment key="date">{title(row.period)}<br /><small>{row.observedAt.slice(0, 10)}</small></Fragment>,
        <details key="items"><summary>{Object.keys(row.observations).length} items</summary><dl>{Object.entries(row.observations).map(([key, value]) => <div key={key}><dt><strong>{key}</strong></dt><dd>{value}</dd></div>)}</dl><p>{row.notes}</p></details>,
        row.conflictCount == null ? "Unavailable" : row.conflictCount + " in " + (row.durationMinutes ?? "unknown") + " min",
        <Fragment key="status">{title(row.status)}{canEdit && <> <button className="btn" onClick={() => { setAudit(row); setError(""); }}>Edit {row.period}</button></>}</Fragment>,
      ],
    }))} />
  </Panel>;
}
