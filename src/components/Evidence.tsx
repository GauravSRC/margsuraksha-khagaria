"use client";

import { Fragment, useState, type FormEvent } from "react";
import { ArrowDownToLine } from "lucide-react";
import { CANONICAL_FIELDS, CSV_TEMPLATE, commitImport, qualityCsv, type FieldMapping, type InspectedCsv } from "@/lib/domain/import";
import { DEMO_ROADS } from "@/lib/domain/fixtures";
import type { Dataset, ImportBatch } from "@/lib/domain/model";
import type { Change } from "@/lib/repository/types";
import { download, Field, Heading, Panel, Table, title } from "./ui";

type Options = { timezone: "Asia/Kolkata" | "UTC"; source: string; existingCrashes: Dataset["crashes"]; importedAt?: string };
type Request = { type: "inspect"; text: string } | { type: "validate"; inspected: InspectedCsv; mapping: FieldMapping; options: Options; roads: typeof DEMO_ROADS };

function workerCall<T>(request: Request) {
  return new Promise<T>((resolve, reject) => {
    const worker = new Worker(new URL("../lib/domain/import.worker.ts", import.meta.url));
    worker.onmessage = (event) => {
      worker.terminate();
      if (event.data.type === "error") reject(new Error(event.data.message));
      else resolve(event.data.value as T);
    };
    worker.onerror = () => { worker.terminate(); reject(new Error("The import worker stopped. Select the file again to retry.")); };
    worker.postMessage(request);
  });
}

const pageSize = 15;

export function Evidence({ dataset, canEdit, save }: { dataset: Dataset; canEdit: boolean; save: (change: Change) => Promise<boolean> }) {
  const [checked, setChecked] = useState(false);
  const [inspected, setInspected] = useState<InspectedCsv | null>(null);
  const [mapping, setMapping] = useState<FieldMapping>({});
  const [timezone, setTimezone] = useState<Options["timezone"]>("Asia/Kolkata");
  const [source, setSource] = useState("");
  const [batch, setBatch] = useState<ImportBatch | null>(null);
  const [decisions, setDecisions] = useState<Record<number, "include" | "exclude">>({});
  const [corrections, setCorrections] = useState<Record<number, string[]>>({});
  const [page, setPage] = useState(0);
  const [mode, setMode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [archive, setArchive] = useState("");
  const [archivePage, setArchivePage] = useState(0);
  const [editRow, setEditRow] = useState<number | null>(null);
  const [editField, setEditField] = useState("");
  const [editValue, setEditValue] = useState("");
  const archived = dataset.batches.find(({id}) => id === archive);
  const visible = batch?.rows.filter((row) => !mode || row.disposition === mode) ?? [];
  const approved = batch?.rows.filter((row) => (row.disposition === "accepted" && decisions[row.sourceRow] !== "exclude") || (row.disposition === "review" && decisions[row.sourceRow] === "include")).length ?? 0;

  async function openFile(file?: File) {
    setError(""); setBatch(null); setInspected(null); setChecked(false); setDecisions({}); setCorrections({}); setPage(0); setMode(""); setEditRow(null);
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) { setError("The file exceeds the 5 MB import limit."); return; }
    setBusy(true);
    try {
      const decoder = new TextDecoder("utf-8", { fatal: true });
      const data = await workerCall<InspectedCsv>({ type: "inspect", text: decoder.decode(await file.arrayBuffer()) });
      setInspected(data); setMapping(data.defaultMapping);
      if (data.errors.length) setError(data.errors.join(" "));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "The file could not be read.");
    } finally { setBusy(false); }
  }

  async function validate(event: FormEvent) {
    event.preventDefault();
    if (!inspected || busy || editRow !== null) return;
    setBusy(true); setError(""); setChecked(false); setPage(0); setMode(""); setDecisions({});
    try {
      const value = await workerCall<ImportBatch>({
        type: "validate", inspected, mapping, options: { timezone, source, existingCrashes: dataset.crashes }, roads: DEMO_ROADS,
      });
      setBatch({ ...value, rows: value.rows.map((row) => corrections[row.sourceRow]?.length ? { ...row, decision: "Corrected before validation: " + corrections[row.sourceRow].join(", ") } : row) });
    } catch (failure) { setError(failure instanceof Error ? failure.message : "Validation failed."); }
    finally { setBusy(false); }
  }

  async function confirm() {
    if (!batch || !checked || busy) return;
    setBusy(true); setError("");
    try {
      const updated = commitImport(dataset, batch, decisions);
      const record = updated.batches.find(({id}) => id === batch.id);
      if (record && !dataset.batches.some(({id}) => id === record.id)) {
        const ids = new Set(dataset.crashes.map(({id}) => id));
        if (await save({ kind: "import", batch: record, crashes: updated.crashes.filter(({id}) => !ids.has(id)) })) {
          setArchive(record.id); setArchivePage(0); setBatch(null); setInspected(null); setChecked(false);
        }
      } else setError("This file and mapping were already imported. No events were added.");
    } catch (failure) { setError(failure instanceof Error ? failure.message : "The import could not be committed."); }
    finally { setBusy(false); }
  }

  function correct(event: FormEvent) {
    event.preventDefault();
    if (!inspected || editRow === null || !editField || busy) return;
    const index = inspected.headers.indexOf(editField);
    if (index < 0) return;
    setInspected({ ...inspected, rows: inspected.rows.map((row) => row.sourceRow === editRow ? {
      ...row, cells: row.cells.map((cell, column) => column === index ? editValue : cell),
    } : row) });
    const canonical = CANONICAL_FIELDS.find((field) => mapping[field] === editField) ?? editField;
    setCorrections({ ...corrections, [editRow]: [...new Set([...(corrections[editRow] ?? []), canonical])] });
    setBatch(null); setEditRow(null); setChecked(false);
  }

  return <div className="stack">
    <Heading label="Evidence intake" text="Imports & quality" description="Map a test CSV, inspect validation decisions and approve an atomic import.">
      <button className="btn" onClick={() => download("margsuraksha-canonical-template.csv", CSV_TEMPLATE)}><ArrowDownToLine size={15} aria-hidden />Download CSV template</button>
      <a className="btn" href="/samples/crashes-dirty.csv" download>Download dirty sample</a>
      <a className="btn" href="/samples/crashes-clean.csv" download>Download clean sample</a>
    </Heading>
    <p className="notice notice-warn">This showcase accepts synthetic test data only. Unmapped columns and recognized personal identifiers are discarded. Column filtering cannot prove a file is fully anonymized. The canonical fields belong to this application.</p>
    {error && <p className="notice notice-error" role="alert">{error}</p>}
    {canEdit ? <Panel title="Map source fields" description="UTF-8 CSV · 5 MB · 10,000 records. A worker handles parsing and validation.">
      <div className="stack">
        <Field label="Select crash CSV"><input type="file" accept=".csv,text/csv" disabled={busy} onChange={(event) => void openFile(event.target.files?.[0])} /></Field>
        {inspected && <form className="form-grid" onSubmit={validate}>
          <Field label="Source label"><input disabled={busy || editRow !== null} required maxLength={120} placeholder="Synthetic interview sample" value={source} onChange={(event) => { setSource(event.target.value); setBatch(null); }} /></Field>
          <Field label="Source timezone"><select disabled={busy || editRow !== null} value={timezone} onChange={(event) => { setTimezone(event.target.value as Options["timezone"]); setBatch(null); }}><option>Asia/Kolkata</option><option>UTC</option></select></Field>
          {CANONICAL_FIELDS.map((field) => <Field label={field} key={field}><select disabled={busy || editRow !== null} value={mapping[field] ?? ""} onChange={(event) => {
            setMapping({ ...mapping, [field]: event.target.value || undefined }); setBatch(null);
          }}>
            <option value="">Unmapped</option>{inspected.headers.filter((header) => !inspected.discardedColumns.includes(header)).map((header) => <option key={header}>{header}</option>)}
          </select></Field>)}
          {inspected.discardedColumns.length > 0 && <p className="notice notice-warn wide">Personal-identifier columns excluded: {inspected.discardedColumns.join(", ")}.</p>}
          <button className="btn btn-primary wide" disabled={busy || editRow !== null || inspected.errors.length > 0}>Validate staged rows</button>
        </form>}
        {busy && <p role="status" className="muted">Processing staged evidence…</p>}
      </div>
    </Panel> : <p className="notice">Viewers can review past quality decisions and download reports.</p>}
    {editRow !== null && inspected && <Panel title={"Correct source row " + editRow}>
      <form className="form-grid" onSubmit={correct}>
        <Field label="Mapped column"><select required value={editField} onChange={(event) => {
          const header = event.target.value; setEditField(header);
          const row = inspected.rows.find(({sourceRow}) => sourceRow === editRow);
          setEditValue(row?.cells[inspected.headers.indexOf(header)] ?? "");
        }}><option value="">Choose a mapped field</option>{[...new Set(Object.values(mapping).filter((entry): entry is string => !!entry))].map((header) => <option key={header}>{header}</option>)}</select></Field>
        <Field label="Corrected test value"><input value={editValue} maxLength={240} onChange={(event) => setEditValue(event.target.value)} /></Field>
        <div className="row wide"><button className="btn btn-primary">Apply correction</button><button className="btn" type="button" onClick={() => setEditRow(null)}>Cancel correction</button></div>
      </form>
    </Panel>}
    {batch && <Panel title="Validation preview" description={"Synthetic · " + batch.accepted + " accepted · " + batch.quarantined + " quarantined · " + batch.duplicates + " duplicate · " + batch.rows.filter(({disposition}) => disposition === "review").length + " require review."}
      action={<button className="btn" onClick={() => download("margsuraksha-quality-preview.csv", qualityCsv(batch))}>Download quality report</button>}>
      <p className="small muted">Completeness, validity, contradictions and location confidence are tracked independently. Missing location keeps an otherwise valid event out of spatial analysis.</p>
      <Field label="Validation disposition"><select value={mode} onChange={(event) => { setMode(event.target.value); setPage(0); }}><option value="">All rows</option>{["accepted","quarantined","duplicate","review","excluded"].map((value) => <option key={value} value={value}>{title(value)}</option>)}</select></Field>
      <Table headers={["Source row", "Disposition", "Errors and warnings", "Decision"]} rows={visible.slice(page * pageSize, (page + 1) * pageSize).map((row) => ({
        key: String(row.sourceRow), cells: [
          row.sourceRow, title(row.disposition),
          <Fragment key="quality">{row.errors.concat(row.warnings).map((issue, index) => <div key={index}><strong>{title(issue.kind)}</strong> · {issue.field} · {issue.message}</div>)}{row.decision && <small>{row.decision}</small>}</Fragment>,
          <div key="decision" className="stack">
            {(row.disposition === "accepted" || row.disposition === "review") && <Field label={"Import row " + row.sourceRow}><input type="checkbox" disabled={busy || editRow !== null} checked={decisions[row.sourceRow] === "include" || (row.disposition === "accepted" && decisions[row.sourceRow] !== "exclude")} onChange={(event) => {
              setChecked(false);
              setDecisions({ ...decisions, [row.sourceRow]: event.target.checked ? "include" : "exclude" });
            }} /></Field>}
            <button className="btn" disabled={busy || editRow !== null} onClick={() => { setEditRow(row.sourceRow); setEditField(""); setEditValue(""); window.scrollTo({top:0,behavior:"smooth"}); }}>Correct row {row.sourceRow}</button>
          </div>,
        ],
      }))} />
      {visible.length > pageSize && <div className="row"><button className="btn" disabled={page <= 0} onClick={() => setPage(page - 1)}>Previous rows</button><span>Page {page + 1} of {Math.ceil(visible.length / pageSize)}</span><button className="btn" disabled={(page + 1) * pageSize >= visible.length} onClick={() => setPage(page + 1)}>Next rows</button></div>}
      <div className="row" style={{marginTop: ".75rem"}}>
        <Field label={"Approve " + approved + " selected events and retain validation history"}><input type="checkbox" disabled={busy || editRow !== null} checked={checked} onChange={(event) => setChecked(event.target.checked)} /></Field>
        <button className="btn btn-primary" disabled={!checked || busy || editRow !== null} onClick={() => void confirm()}>Confirm import</button>
      </div>
    </Panel>}
    <Panel title="Import history" description="Committed batches keep redacted row provenance and review decisions.">
      <Table headers={["Source", "Coverage", "Accepted", "Quarantined", "Duplicates", "Quality"]} rows={dataset.batches.map((record) => ({
        key: record.id, cells: [
          record.provenance.source, (record.provenance.coverageStart ?? "Unknown") + " to " + (record.provenance.coverageEnd ?? "Unknown"),
          record.accepted, record.quarantined, record.duplicates,
          <div key="quality" className="row"><button className="btn" onClick={() => { setArchive(record.id); setArchivePage(0); }}>View rows</button><button className="btn" onClick={() => download("margsuraksha-quality-" + record.id + ".csv", qualityCsv(record))}>Download</button></div>,
        ],
      }))} />
      {archived && <details open style={{marginTop: ".7rem"}}><summary>{archived.provenance.source} · {archived.rows.length} stored decisions</summary>
        <Table headers={["Row", "Disposition", "Review"]} rows={archived.rows.slice(archivePage * pageSize, (archivePage + 1) * pageSize).map((row) => ({key:String(row.sourceRow),cells:[row.sourceRow,title(row.disposition),[row.decision,...row.errors.concat(row.warnings).map((issue)=>issue.message)].filter(Boolean).join(" · ")]}))} />
        {archived.rows.length > pageSize && <div className="row"><button className="btn" disabled={archivePage === 0} onClick={() => setArchivePage(archivePage - 1)}>Previous batch rows</button><button className="btn" disabled={(archivePage + 1) * pageSize >= archived.rows.length} onClick={() => setArchivePage(archivePage + 1)}>Next batch rows</button></div>}
      </details>}
    </Panel>
  </div>;
}
