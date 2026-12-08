"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { AS_OF, type Dataset, type SpeedMeasurement, type SpeedSurvey } from "@/lib/domain/model";
import { measureSpeed, summarizeSpeed } from "@/lib/domain/speed";
import { validateTrackerRun } from "@/lib/geo/tracker";
import type { Change } from "@/lib/repository/types";
import { Field, Heading, Panel, Table, number } from "./ui";

const simulation = "/speed-simulation.webm";
const vehicleClasses = ["car", "motorcycle", "bus", "truck", "other"];
const gatePosition = (value: number) => [value / 100, 0, value / 100, 1] as [number, number, number, number];
const calibrationSource = "Synthetic trajectory fixture, imposed 20 m path";
const trackerFiles = ["manifest.json", "tracks.json", "summary.json", "measurements.csv"] as const;

function parseTrackerExport(manifest: unknown, tracks: unknown, summary: unknown, measurementsCsv: string) {
  const run = validateTrackerRun(manifest, tracks, summary, measurementsCsv);
  const metadata = run.manifest;
  const geometry = metadata.calibration;
  function normalizedGate(gate: typeof geometry.gateA): [number, number, number, number] {
    return [
      gate[0][0] / geometry.imageWidth, gate[0][1] / geometry.imageHeight,
      gate[1][0] / geometry.imageWidth, gate[1][1] / geometry.imageHeight,
    ];
  }
  return {
    label: metadata.kind === "simulation" ? "Simulation · Precomputed replay" : "Precomputed inference · Provisional",
    calibration: { distanceM: geometry.distanceM, source: metadata.calibrationSource,
      gateA: normalizedGate(geometry.gateA), gateB: normalizedGate(geometry.gateB) },
    geometry,
    tracks: run.tracks,
    measurements: run.measurements.map((row) => ({
      id: row.id, vehicleClass: row.vehicleClass, gateASeconds: row.gateASeconds, gateBSeconds: row.gateBSeconds,
      speedKmh: row.speedKmh, excluded: !!row.exclusionReason || row.speedKmh == null, reason: row.exclusionReason ?? "",
    })),
    provenance: {
      status: "synthetic" as const, source: metadata.calibrationSource, coverageStart: null, coverageEnd: null,
      importedAt: new Date().toISOString(), mappingVersion: "speed-tracker-v" + metadata.schemaVersion,
      parameters: { kind: metadata.kind, model: metadata.model.name, modelVersion: metadata.model.version,
        modelHash: metadata.model.sha256 ?? "Unavailable", clipHash: metadata.clipSha256, timing: metadata.timingMethod,
        timingEvidence: metadata.timingEvidence ?? "Unavailable", tracker: metadata.tracker.name,
        trackerSettings: JSON.stringify(metadata.tracker.settings), calibrationGeometry: JSON.stringify(geometry) },
    },
  };
}

export function Speed({ dataset, labelForSite, canEdit, save }: {
  dataset: Dataset; labelForSite: string; canEdit: boolean; save: (change: Change) => Promise<boolean>;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const [clip, setClip] = useState(simulation);
  const [siteId, setSiteId] = useState(labelForSite || dataset.sites[0]?.id || "");
  const [distance, setDistance] = useState("20");
  const [source, setSource] = useState(calibrationSource);
  const [gateA, setGateA] = useState(28.125);
  const [gateB, setGateB] = useState(59.375);
  const [a, setA] = useState("");
  const [b, setB] = useState("");
  const [vehicle, setVehicle] = useState("car");
  const [reason, setReason] = useState("");
  const [rows, setRows] = useState<SpeedMeasurement[]>([]);
  const [error, setError] = useState("");
  const [timing, setTiming] = useState(0);
  const [tracker, setTracker] = useState<Awaited<ReturnType<typeof parseTrackerExport>> | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => () => { if (clip.startsWith("blob:")) URL.revokeObjectURL(clip); }, [clip]);

  const stats = summarizeSpeed(rows);
  const calibration = { distanceM: Number(distance), source: source.trim(), gateA: gatePosition(gateA), gateB: gatePosition(gateB) };

  function add(event: FormEvent) {
    event.preventDefault();
    setError("");
    const duration = video.current?.duration;
    if (duration === undefined || !Number.isFinite(duration)) {
      setError("Open a playable clip before adding a traversal.");
      return;
    }
    if (!calibration.source || !Number.isFinite(calibration.distanceM) || calibration.distanceM <= 0 || gateA === gateB) {
      setError("Supply a measured path distance, calibration source and two distinct gates.");
      return;
    }
    const gateASeconds = a.trim() === "" ? null : Number(a);
    const gateBSeconds = b.trim() === "" ? null : Number(b);
    const speedKmh = gateASeconds === null || gateBSeconds === null ? null : measureSpeed(calibration.distanceM, gateASeconds, gateBSeconds);
    const outsideClip = [gateASeconds, gateBSeconds].some((value) => value !== null && (!Number.isFinite(value) || value < 0 || value > duration));
    const exclusion = reason.trim() || (outsideClip ? "Timestamp outside clip" : speedKmh == null ? "Missing or nonpositive crossing interval" : "");
    setRows((previous) => [...previous, {
      id: "traversal-" + crypto.randomUUID(), vehicleClass: vehicle, gateASeconds, gateBSeconds,
      speedKmh: exclusion ? null : speedKmh, excluded: !!exclusion, reason: exclusion,
    }]);
    setA(""); setB(""); setReason("");
  }
  async function saveSurvey() {
    if (!rows.length || !siteId || busy) return;
    setBusy(true);
    const value: SpeedSurvey = {
      id: crypto.randomUUID(), siteId,
      label: clip === simulation ? "Simulation · Manual crossing marks" : "Local clip · Manual crossing marks",
      collectedAt: AS_OF, calibration, measurements: rows,
      provenance: { status: "synthetic", source: calibration.source, coverageStart: AS_OF, coverageEnd: AS_OF, importedAt: new Date().toISOString(), mappingVersion: "speed-manual-v1", parameters: { mode: clip === simulation ? "simulation" : "local video", timing: "video.currentTime seconds" } },
    };
    if (await save({ kind: "survey", value })) setRows([]);
    setBusy(false);
  }
  async function loadTracker(files: FileList | null) {
    setTracker(null); setError("");
    if (!files?.length) return;
    try {
      const byName = new Map(Array.from(files, (file) => [file.name, file]));
      const input = await Promise.all(trackerFiles.map((name) => {
        const file = byName.get(name);
        if (!file || file.size > 10_000_000) throw new Error("Select all four supported files (up to 10 MB each).");
        return file.text();
      }));
      setTracker(await parseTrackerExport(JSON.parse(input[0]), JSON.parse(input[1]), JSON.parse(input[2]), input[3]));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "The tracker files are invalid.");
    }
  }
  async function openReplay() {
    setTracker(null); setError("");
    try {
      const input = await Promise.all(trackerFiles.map(async (name) => {
        const file = await fetch("/tracker-fixture/" + name);
        if (!file.ok) throw new Error("Bundled replay is unavailable.");
        return file.text();
      }));
      setTracker(parseTrackerExport(JSON.parse(input[0]), JSON.parse(input[1]), JSON.parse(input[2]), input[3]));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "The replay could not be loaded.");
    }
  }
  function replaceClip(next: string) {
    setClip(next); setA(""); setB(""); setRows([]); setTiming(0); setError("");
    setDistance(next === simulation ? "20" : ""); setSource(next === simulation ? calibrationSource : "");
    if (next === simulation) { setGateA(28.125); setGateB(59.375); }
  }
  function seek(delta: number) {
    if (!video.current || !Number.isFinite(video.current.duration)) return;
    video.current.pause();
    video.current.currentTime = Math.max(0, Math.min(video.current.duration, video.current.currentTime + delta));
    setTiming(video.current.currentTime);
  }
  function controlledGate(setter: (value: number) => void, value: string) {
    setter(Math.max(1, Math.min(99, Number(value) || 1)));
  }
  return <div className="stack">
    <Heading label="Field measurement" text="Speed survey" description="Mark timed crossings of two calibrated gates in a fixed-camera clip. Video stays in this browser." />
    <div className="split">
      <Panel title={clip === simulation ? "Playable simulation" : "Local clip"} description={clip === simulation ? "Synthetic car crosses gates A and B two seconds apart. The supplied illustrative distance is 20 m." : "Use a fixed camera and physically measured path distance. Upload only test clips in this showcase."}>
        <div className="video-wrap">
          <video key={clip} ref={video} src={clip} controls playsInline preload="metadata" aria-label={clip === simulation ? "Synthetic vehicle simulation" : "Local speed survey video"} onTimeUpdate={(event) => setTiming(event.currentTarget.currentTime)} onError={() => setError("The selected video could not be played. Try a browser-supported MP4 or WebM.")} />
          <div className="video-gate" style={{left: gateA + "%"}}><span>A</span></div>
          <div className="video-gate" style={{left: gateB + "%"}}><span>B</span></div>
        </div>
        <div className="row" style={{margin: ".65rem 0"}}>
          <button className="btn" onClick={() => seek(-.1)}>−0.1 s</button><button className="btn" onClick={() => seek(.1)}>+0.1 s</button>
          <output aria-label="Video time" className="numeric">{timing.toFixed(3)} s</output>
          {clip !== simulation && <button className="btn" onClick={() => replaceClip(simulation)}>Open simulation</button>}
        </div>
        <Field label="Open a local test video"><input type="file" accept="video/mp4,video/webm,video/*" onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) replaceClip(URL.createObjectURL(file));
          event.target.value = "";
        }} /></Field>
      </Panel>
      <Panel title="Calibration and crossings" description="Formula: speed (km/h) = 3.6 × distance in metres ÷ elapsed seconds. Lock calibration per set of traversals.">
        <form className="form-grid" onSubmit={add}>
          <Field label="Site" wide><select required value={siteId} onChange={(event) => setSiteId(event.target.value)}><option value="">Select site</option>{dataset.sites.map((site) => <option value={site.id} key={site.id}>{site.name}</option>)}</select></Field>
          <Field label="Gate A position (%)"><input type="number" min={1} max={99} step="any" value={gateA} disabled={!!rows.length} onChange={(event) => controlledGate(setGateA, event.target.value)} /></Field>
          <Field label="Gate B position (%)"><input type="number" min={1} max={99} step="any" value={gateB} disabled={!!rows.length} onChange={(event) => controlledGate(setGateB, event.target.value)} /></Field>
          <Field label="Measured distance (m)"><input type="number" min={.01} step="any" required value={distance} disabled={!!rows.length} onChange={(event) => setDistance(event.target.value)} /></Field>
          <Field label="Calibration source"><input required maxLength={240} value={source} disabled={!!rows.length} onChange={(event) => setSource(event.target.value)} /></Field>
          <Field label="Crossing A (seconds)"><input type="number" step="any" value={a} onChange={(event) => setA(event.target.value)} /></Field>
          <Field label="Crossing B (seconds)"><input type="number" step="any" value={b} onChange={(event) => setB(event.target.value)} /></Field>
          <div className="row wide">
            <button type="button" className="btn" onClick={() => setA(video.current?.currentTime.toFixed(3) ?? "")}>Mark A at video time</button>
            <button type="button" className="btn" onClick={() => setB(video.current?.currentTime.toFixed(3) ?? "")}>Mark B at video time</button>
          </div>
          <Field label="Vehicle class"><select value={vehicle} onChange={(event) => setVehicle(event.target.value)}>{vehicleClasses.map((item) => <option key={item}>{item}</option>)}</select></Field>
          <Field label="Exclude reason (optional)"><input value={reason} maxLength={240} onChange={(event) => setReason(event.target.value)} /></Field>
          <button className="btn btn-primary wide">Add traversal</button>
        </form>
      </Panel>
    </div>
    {error && <p className="notice notice-error" role="alert">{error}</p>}
    <Panel title="Traversal review" description={"P85 " + number(stats.p85, 1) + (stats.p85 == null ? "" : " km/h") + " · " + stats.n + " valid" + (stats.lowN ? " · Low sample (fewer than 20)" : "") + ". P85 uses interpolation at (n−1) × 0.85."}>
      <MeasurementTable rows={rows} />
      {rows.length > 0 && <div className="row" style={{marginTop: ".65rem"}}>
        {canEdit && <button className="btn btn-primary" onClick={() => void saveSurvey()} disabled={!siteId || busy}>Save speed survey</button>}
        <button className="btn" onClick={() => setRows([])}>Clear unsaved traversals</button>
      </div>}
    </Panel>
    <Panel title="Local tracker replay" description="Select the manifest, tracks, measurements and summary produced by the optional Python CLI. The replay retains its simulation or precomputed inference provenance."
      action={<button className="btn" onClick={() => void openReplay()}>Open simulation replay</button>}>
      <Field label="Tracker output files"><input type="file" multiple accept=".json,.csv" onChange={(event) => void loadTracker(event.target.files)} /></Field>
      {tracker && <TrackerReview tracker={tracker} siteId={siteId} canEdit={canEdit} save={save} />}
    </Panel>
    <Panel title="Saved surveys">
      <Table headers={["Survey", "Calibration", "Valid n", "P85 (km/h)", "Source"]} rows={dataset.surveys.filter((survey) => !siteId || survey.siteId === siteId).map((survey) => {
        const summary = summarizeSpeed(survey.measurements);
        return { key: survey.id, cells: [survey.label, survey.calibration.distanceM + " m", summary.n + (summary.lowN ? " · Low n" : ""), number(summary.p85, 1), survey.provenance.source] };
      })} />
    </Panel>
  </div>;
}

function MeasurementTable({ rows }: { rows: SpeedMeasurement[] }) {
  return <Table headers={["Class", "Gate A (s)", "Gate B (s)", "Speed (km/h)", "Review"]} rows={rows.map((row) => ({
    key: row.id, cells: [row.vehicleClass, number(row.gateASeconds, 3), number(row.gateBSeconds, 3), number(row.speedKmh, 1), row.excluded ? row.reason : "Included"],
  }))} />;
}

function TrackerReview({ tracker, siteId, canEdit, save }: { tracker: Awaited<ReturnType<typeof parseTrackerExport>>; siteId: string; canEdit: boolean; save: (change: Change) => Promise<boolean> }) {
  const [confirmed, setConfirmed] = useState(false);
  const [saved, setSaved] = useState(false);
  const summary = summarizeSpeed(tracker.measurements);
  return <div className="stack" style={{marginTop: ".7rem"}}>
    <p className="notice">{tracker.label} · {tracker.calibration.source} · {summary.n} usable measurements · P85 {summary.p85 == null ? "Unavailable" : number(summary.p85, 1) + " km/h"}</p>
    <ReplayGeometry tracker={tracker} />
    <MeasurementTable rows={tracker.measurements} />
    {canEdit && <div className="row">
      <Field label="I reviewed the replay and confirmed this is test output"><input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} /></Field>
      <button className="btn" disabled={!siteId || !confirmed || saved} onClick={async () => {
        if (await save({ kind: "survey", value: {
          id: crypto.randomUUID(), siteId, label: tracker.label, collectedAt: AS_OF,
          calibration: tracker.calibration, measurements: tracker.measurements, provenance: tracker.provenance,
        } })) setSaved(true);
      }}>Save reviewed replay</button>
    </div>}
  </div>;
}

function ReplayGeometry({ tracker }: { tracker: ReturnType<typeof parseTrackerExport> }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const context = canvas.current?.getContext("2d");
    if (!context) return;
    const { imageWidth, imageHeight, gateA, gateB, roi } = tracker.geometry;
    const scaleX = 640 / imageWidth;
    const scaleY = 260 / imageHeight;
    context.fillStyle = "#eaf0e8";
    context.fillRect(0, 0, 640, 260);
    context.fillStyle = "#d7e5d8";
    context.fillRect(roi[0] * scaleX, roi[1] * scaleY, (roi[2] - roi[0]) * scaleX, (roi[3] - roi[1]) * scaleY);
    const colors = ["#397a60", "#5165a3", "#b75545", "#8b633a"];
    for (const [index, track] of tracker.tracks.slice(0, 50).entries()) {
      const skip = Math.max(1, Math.ceil(track.points.length / 600));
      context.beginPath();
      context.moveTo(track.points[0].x * scaleX, track.points[0].y * scaleY);
      for (let point = skip; point < track.points.length; point += skip) {
        context.lineTo(track.points[point].x * scaleX, track.points[point].y * scaleY);
      }
      const last = track.points[track.points.length - 1];
      context.lineTo(last.x * scaleX, last.y * scaleY);
      context.strokeStyle = colors[index % colors.length];
      context.lineWidth = 2;
      context.stroke();
    }
    for (const [label, gate] of [["A", gateA], ["B", gateB]] as const) {
      context.beginPath();
      context.moveTo(gate[0][0] * scaleX, gate[0][1] * scaleY);
      context.lineTo(gate[1][0] * scaleX, gate[1][1] * scaleY);
      context.strokeStyle = "#7e461f";
      context.lineWidth = 3;
      context.stroke();
      context.fillStyle = "#57331c";
      context.font = "bold 15px Arial";
      context.fillText(label, gate[0][0] * scaleX + 5, gate[0][1] * scaleY + 15);
    }
  }, [tracker]);
  return <figure>
    <canvas ref={canvas} width={640} height={260} className="report-map" role="img" aria-label="Tracker trajectories and two finite crossing gates" />
    <figcaption className="muted small">Clip geometry with gates A and B and up to 50 timestamped tracks. Measurements use the calibrated distance of {tracker.calibration.distanceM} m.</figcaption>
  </figure>;
}
