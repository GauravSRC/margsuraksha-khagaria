"use client";

import { Fragment, useState, type FormEvent } from "react";
import { ACTION_STATUSES, AS_OF, type Action, type ActionHistory, type ActionStatus, type Dataset } from "@/lib/domain/model";
import type { Change } from "@/lib/repository/types";
import { actionOverdue } from "@/lib/domain/analysis";
import { Field, Heading, Panel, Table, title } from "./ui";

const agencies = ["NHAI", "Bihar Road Construction Department", "District Transport Office", "District Police", "Municipal Council", "District Health Society", "Rural Works Department"];
const tiers = ["low", "medium", "high"] as const;
const closed = (status: ActionStatus) => status === "completed" || status === "verified";

function initialAction(siteId: string): Action {
  return {
    id: crypto.randomUUID(), siteId, issue: "", evidence: "", remedy: "", leadAgency: "",
    supportingAgencies: [], ownershipVerified: false, priority: "medium", costTier: "low",
    originalDueDate: "", dueDate: "", reviewDate: "", status: "proposed", completedAt: null,
    closureEvidence: "", closureReview: "", history: [],
  };
}

export function actionHistory(previous: Action | undefined, draft: Action, at: string): ActionHistory[] {
  const history = [...(previous?.history ?? [])];
  if (!previous) history.push({ at, kind: "created", detail: "Draft action created" });
  else history.push({ at, kind: "updated", detail: previous.status === draft.status ? "Action details updated" : title(previous.status) + " → " + title(draft.status) });
  if (previous && previous.dueDate !== draft.dueDate) history.push({ at, kind: "rescheduled", detail: previous.dueDate + " → " + draft.dueDate });
  if (closed(draft.status) && (!previous || !closed(previous.status) || previous.completedAt?.slice(0,10) !== draft.completedAt?.slice(0,10))) {
    history.push({ at: draft.completedAt ?? at, kind: "completed", detail: draft.closureEvidence });
  }
  if (previous && !closed(draft.status) && draft.status !== "cancelled" && (closed(previous.status) || previous.status === "cancelled")) {
    history.push({ at, kind: "reopened", detail: "Action reopened for monitoring" });
  }
  if (draft.status === "cancelled" && previous?.status !== "cancelled") history.push({ at, kind: "cancelled", detail: draft.closureReview || "Action cancelled" });
  return history;
}

export function Actions({ dataset, canEdit, save, initialSite }: { dataset: Dataset; canEdit: boolean; save: (change: Change) => Promise<boolean>; initialSite?: string }) {
  const [status, setStatus] = useState("");
  const [site, setSite] = useState(initialSite ?? "");
  const [agency, setAgency] = useState("");
  const [overdue, setOverdue] = useState(false);
  const [draft, setDraft] = useState<Action | null>(null);
  const [details, setDetails] = useState("");
  const [saving, setSaving] = useState(false);
  const rows = dataset.actions.filter((action) => (!status || action.status === status) && (!site || action.siteId === site) && (!agency || action.leadAgency === agency) && (!overdue || actionOverdue(action)));
  const agencyOptions = [...new Set([...agencies, ...dataset.actions.flatMap((action) => [action.leadAgency, ...action.supportingAgencies])])].sort();
  function change<K extends keyof Action>(key: K, value: Action[K]) {
    setDraft((current) => current && { ...current, [key]: value });
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft || saving) return;
    const previous = dataset.actions.find(({ id }) => id === draft.id);
    const value: Action = {
      ...draft,
      issue: draft.issue.trim(), evidence: draft.evidence.trim(), remedy: draft.remedy.trim(),
      closureEvidence: draft.closureEvidence.trim(), closureReview: draft.closureReview.trim(),
      originalDueDate: previous?.originalDueDate || draft.dueDate,
      completedAt: closed(draft.status) ? draft.completedAt : null,
      history: actionHistory(previous, draft, AS_OF),
    };
    if (!value.issue || !value.evidence || !value.remedy || value.supportingAgencies.includes(value.leadAgency)
        || (closed(value.status) && (!value.closureEvidence || !value.completedAt)) || (value.status === "verified" && !value.closureReview)) {
      setDetails("Enter issue, evidence and remedy. Use distinct agencies and provide closure evidence or review for completed or verified work.");
      return;
    }
    setSaving(true);
    if (await save({ kind: "action", value })) { setDraft(null); setDetails(""); }
    setSaving(false);
  }
  return <div className="stack">
    <Heading label="Agency workflow" text="Action register" description="Assign a proposed owner, track deadlines and record evidence through closure.">
      {canEdit && <button className="btn btn-primary" onClick={() => { setDraft(initialAction(site || dataset.sites[0]?.id || "")); setDetails(""); }}>Create action</button>}
    </Heading>
    {draft && <Panel title={draft.history.length ? "Edit action" : "New action"} description="Suggested remedies require engineering and departmental review. Ownership starts as proposed.">
      <form className="form-grid" onSubmit={submit}>
        <Field label="Site"><select required value={draft.siteId} onChange={(event) => change("siteId", event.target.value)}>
          <option value="">Select site</option>{dataset.sites.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
        </select></Field>
        <Field label="Issue"><input required maxLength={140} value={draft.issue} onChange={(event) => change("issue", event.target.value)} /></Field>
        <Field label="Supporting evidence" wide><textarea required maxLength={1200} value={draft.evidence} onChange={(event) => change("evidence", event.target.value)} /></Field>
        <Field label="Proposed remedy" wide><textarea required maxLength={1200} value={draft.remedy} onChange={(event) => change("remedy", event.target.value)} /></Field>
        <Field label="Lead agency"><select required value={draft.leadAgency} onChange={(event) => change("leadAgency", event.target.value)}>
          <option value="">Select one lead</option>{agencyOptions.map((item) => <option key={item}>{item}</option>)}
        </select></Field>
        <Field label="Supporting agencies (optional, multiple selection)"><select multiple size={3} value={draft.supportingAgencies} onChange={(event) => change("supportingAgencies", Array.from(event.target.selectedOptions, ({ value }) => value))}>
          {agencyOptions.filter((item) => item !== draft.leadAgency).map((item) => <option key={item}>{item}</option>)}
        </select></Field>
        <Field label="Priority"><select value={draft.priority} onChange={(event) => change("priority", event.target.value as Action["priority"])}>{tiers.map((item) => <option value={item} key={item}>{title(item)}</option>)}</select></Field>
        <Field label="Cost tier"><select value={draft.costTier} onChange={(event) => change("costTier", event.target.value as Action["costTier"])}>{tiers.map((item) => <option value={item} key={item}>{title(item)}</option>)}</select></Field>
        <Field label="Target date"><input type="date" required value={draft.dueDate} onChange={(event) => change("dueDate", event.target.value)} /></Field>
        <Field label="Review date"><input type="date" required value={draft.reviewDate} onChange={(event) => change("reviewDate", event.target.value)} /></Field>
        <Field label="Status"><select value={draft.status} onChange={(event) => change("status", event.target.value as ActionStatus)}>{ACTION_STATUSES.map((item) => <option value={item} key={item}>{title(item)}</option>)}</select></Field>
        <Field label="Ownership verified"><input type="checkbox" checked={draft.ownershipVerified} onChange={(event) => change("ownershipVerified", event.target.checked)} /></Field>
        <Field label="Completion date"><input type="date" required={closed(draft.status)} value={draft.completedAt ?? ""} onChange={(event) => change("completedAt", event.target.value || null)} /></Field>
        <Field label="Closure review"><input required={draft.status === "verified"} maxLength={400} value={draft.closureReview} onChange={(event) => change("closureReview", event.target.value)} /></Field>
        <Field label="Closure evidence" wide><textarea required={closed(draft.status)} maxLength={1000} value={draft.closureEvidence} onChange={(event) => change("closureEvidence", event.target.value)} /></Field>
        {details && <p className="notice notice-error wide" role="alert">{details}</p>}
        <div className="row wide"><button className="btn btn-primary" disabled={saving}>Save action</button><button type="button" className="btn" onClick={() => setDraft(null)}>Cancel edit</button></div>
      </form>
    </Panel>}
    <Panel title="Actions" description={"Operational overdue status is evaluated on the demo as-of date, " + AS_OF + "."}>
      <div className="filters" style={{marginBottom: ".8rem"}}>
        <Field label="Filter by site"><select value={site} onChange={(event) => setSite(event.target.value)}><option value="">All sites</option>{dataset.sites.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}</select></Field>
        <Field label="Filter by status"><select value={status} onChange={(event) => setStatus(event.target.value)}><option value="">All statuses</option>{ACTION_STATUSES.map((item) => <option value={item} key={item}>{title(item)}</option>)}</select></Field>
        <Field label="Filter by lead"><select value={agency} onChange={(event) => setAgency(event.target.value)}><option value="">All agencies</option>{agencyOptions.map((item) => <option key={item}>{item}</option>)}</select></Field>
        <Field label="Overdue only"><input type="checkbox" checked={overdue} onChange={(event) => setOverdue(event.target.checked)} /></Field>
      </div>
      <Table headers={["Issue and site", "Accountable lead", "Target / review", "Status", "History"]} rows={rows.map((action) => ({
        key: action.id, cells: [
          <Fragment key="issue"><strong>{action.issue}</strong><br /><small>{dataset.sites.find((row) => row.id === action.siteId)?.name} · {title(action.priority)}</small></Fragment>,
          <Fragment key="lead">{action.leadAgency}<br /><small>{action.ownershipVerified ? "Ownership verified" : "Ownership proposed"}</small></Fragment>,
          <Fragment key="dates">{action.dueDate}{actionOverdue(action) && <> <span className="tag tag-warm">Overdue</span></>}<br /><small>Review {action.reviewDate}</small></Fragment>,
          <span key="status" className="tag">{title(action.status)}</span>,
          <div key="history" className="stack">{canEdit && <button className="btn" onClick={() => { setDraft({...action, completedAt: action.completedAt?.slice(0,10) ?? null}); setDetails(""); window.scrollTo({ top: 0, behavior: "smooth" }); }}>Edit <span className="sr-only">{action.issue}</span></button>}
            <details><summary>History ({action.history.length})</summary><small>Original target {action.originalDueDate}</small><ul>{action.history.map((entry, index) => <li key={index}>{entry.at} · {title(entry.kind)} · {entry.detail}</li>)}</ul></details>
          </div>,
        ],
      }))} />
    </Panel>
  </div>;
}
