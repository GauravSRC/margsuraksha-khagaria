import { cloneElement, useId, type ReactElement, type ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import type { Severity } from "@/lib/domain/model";

export const severityNames: Record<Severity, string> = {
  fatal: "Fatal", grievous: "Grievous", minor: "Minor injury", no_injury: "No injury", unknown: "Unknown",
};

export const severityColors: Record<Severity, string> = {
  fatal: "#a84539", grievous: "#bc7945", minor: "#4c8a6f", no_injury: "#6c858c", unknown: "#737a72",
};

export function number(value: number | null | undefined, digits = 0) {
  return value == null ? "Unavailable" : new Intl.NumberFormat("en-IN", { maximumFractionDigits: digits }).format(value);
}

export function percent(value: number | null | undefined) {
  return value == null ? "Unavailable" : new Intl.NumberFormat("en-IN", { style: "percent", maximumFractionDigits: 1 }).format(value);
}

export function title(value: string) {
  const text = value.replaceAll("_", " ");
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : "";
}

export function Heading({ label, text, description, children }: { label: string; text: string; description: string; children?: ReactNode }) {
  return <header className="page-heading">
    <div><span className="section-label">{label}</span><h1>{text}</h1><p className="muted">{description}</p></div>
    {children && <div className="row no-print">{children}</div>}
  </header>;
}

export function Panel({ title: heading, description, action, children, className = "" }: {
  title: string; description?: string; action?: ReactNode; children: ReactNode; className?: string;
}) {
  return <section className={"panel " + className}>
    <div className="panel-heading"><div><h2>{heading}</h2>{description && <p className="muted small">{description}</p>}</div>{action}</div>
    {children}
  </section>;
}

export function Metric({ label, value, detail, icon: Icon }: { label: string; value: ReactNode; detail: ReactNode; icon: LucideIcon }) {
  return <div className="metric"><Icon size={17} aria-hidden /><span className="metric-label">{label}</span>
    <strong className="metric-value numeric">{value}</strong><span className="metric-detail">{detail}</span>
  </div>;
}

export function Table({ headers, rows, empty = "No records match this selection." }: { headers: string[]; rows: Array<{ key: string; cells: ReactNode[] }>; empty?: string }) {
  return rows.length ? <div className="table-wrap" tabIndex={0}><table className="data-table">
    <thead><tr>{headers.map((heading) => <th scope="col" key={heading}>{heading}</th>)}</tr></thead>
    <tbody>{rows.map((row) => <tr key={row.key}>{row.cells.map((cell, index) => <td key={headers[index]}>{cell}</td>)}</tr>)}</tbody>
  </table></div> : <p className="empty">{empty}</p>;
}

export function Field({ label, children, wide = false }: { label: string; children: ReactElement<{id?: string}>; wide?: boolean }) {
  const generated = useId();
  const id = children.props.id ?? generated;
  return <div className={wide ? "field wide" : "field"}><label htmlFor={id}>{label}</label>{cloneElement(children, {id})}</div>;
}

export function download(filename: string, contents: string, type = "text/csv;charset=utf-8") {
  const url = URL.createObjectURL(new Blob([contents], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 5000);
}
