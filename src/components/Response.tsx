"use client";

import { useState } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Activity, Clock3, HeartPulse, ListChecks } from "lucide-react";
import { CARE_LABELS, careTimeline, goldenHour, summarizeCare, validateChronology } from "@/lib/domain/care";
import { selectCrashes } from "@/lib/domain/analysis";
import { CARE_STAGES, formatTime, type Dataset, type Filters } from "@/lib/domain/model";
import { Field, Heading, Metric, Panel, Table, number, percent, title } from "./ui";

const stageLabel = {
  crash: "Crash / injury", call: "First call", dispatch: "Dispatch", sceneArrival: "Scene arrival",
  sceneDeparture: "Scene departure", firstHospital: "First hospital", referralDeparture: "Referral departure", definitiveCare: "Definitive care",
};

export function Response({ dataset, filters }: { dataset: Dataset; filters: Filters }) {
  const selected = selectCrashes(dataset.crashes, filters);
  const selectedIds = new Set(selected.map(({ id }) => id));
  const episodes = dataset.episodes.filter((episode) => selectedIds.has(episode.crashId));
  const summary = summarizeCare(episodes);
  const outcome = summary.goldenHour;
  const response = summary.intervals.ambulanceResponse;
  const [episodeId, setEpisodeId] = useState("");
  const [stage, setStage] = useState<keyof typeof CARE_LABELS>("ambulanceResponse");
  const episode = episodes.find(({ id }) => id === episodeId) ?? episodes[0];
  const values = summary.intervals[stage].values;
  const buckets = [15, 30, 60, 120, Infinity].map((end, index, ends) => {
    const start = index === 0 ? -1 : ends[index - 1];
    return { name: end === Infinity ? ">120" : index === 0 ? "0–15" : ">" + start + "–" + end, episodes: values.filter((value) => value > start && value <= end).length };
  });
  return <div className="stack">
    <Heading label="Emergency care" text="Post-crash response" description="Follow seriously injured people from crash and call through verified definitive care. All episodes shown are synthetic." />
    <div className="metrics">
      <Metric label="Eligible care episodes" value={outcome.eligible} detail={episodes.length + " linked episodes in view"} icon={ListChecks} />
      <Metric label="Median call to scene" value={response.median == null ? "Unavailable" : number(response.median, 1) + " min"} detail={response.n + " valid of " + response.N + " eligible"} icon={Clock3} />
      <Metric label="Golden-hour access" value={percent(outcome.successRate)} detail={outcome.achieved + " achieved of " + outcome.known + " known"} icon={HeartPulse} />
      <Metric label="Outcome coverage" value={percent(outcome.coverage)} detail={outcome.known + " known of " + outcome.eligible + " eligible"} icon={Activity} />
    </div>
    <Panel title="Recorded delay stages" description="Valid person-level intervals in minutes. The onward interval includes referral wait and travel, which are shown separately for review.">
      <Table headers={["Interval", "Median", "P90", "Valid n / eligible N", "Missing", "Excluded"]} rows={Object.entries(summary.intervals).map(([key, row]) => ({
        key, cells: [CARE_LABELS[key as keyof typeof CARE_LABELS], number(row.median, 1), number(row.p90, 1), row.n + " / " + row.N, row.missing, row.excluded],
      }))} />
    </Panel>
    <div className="split equal">
      <Panel title="Delay distribution" description="Count of eligible episodes with a usable measurement in each minute band.">
        <Field label="Delay stage"><select value={stage} onChange={(event) => setStage(event.target.value as typeof stage)}>
          {Object.entries(CARE_LABELS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select></Field>
        {values.length ? <><div className="chart" aria-label="Delay distribution chart">
          <ResponsiveContainer width="100%" height="100%" minWidth={1}><BarChart data={buckets}><CartesianGrid strokeDasharray="3 3" vertical={false} /><XAxis dataKey="name" /><YAxis allowDecimals={false} width={35} /><Tooltip /><Bar dataKey="episodes" fill="#3a8062" radius={[4,4,0,0]} /></BarChart></ResponsiveContainer>
        </div><details><summary>Delay distribution values</summary><Table headers={["Minutes","Episodes"]} rows={buckets.map(({name,episodes}) => ({key:name,cells:[name,episodes]}))} /></details></> : <p className="empty">No usable intervals in this selection.</p>}
      </Panel>
      <Panel title="Golden-hour definition">
        <p>Measured from crash or injury time to verified definitive care within 60 minutes. A verified death before care is a known failure. A death after timely definitive care retains achieved access.</p>
        <p className="muted small">A missing definitive-care timestamp alone leaves the outcome unknown. First-hospital arrival remains its own stage. Route estimates on a site dossier model travel alone.</p>
      </Panel>
    </div>
    <Panel title="Case timeline" description="Times displayed in Asia/Kolkata.">
      {episode ? <>
        <Field label="Pseudonymous episode"><select value={episode.id} onChange={(event) => setEpisodeId(event.target.value)}>
          {episodes.map((row) => <option key={row.id} value={row.id}>{row.id} · {row.crashId}</option>)}
        </select></Field>
        <ol className="timeline">{CARE_STAGES.map((key) => <li key={key}><strong>{stageLabel[key]}</strong><small>{formatTime(episode.times[key])}</small></li>)}</ol>
        <p className="small muted">{episode.source} · {title(episode.confidence)} linkage confidence · {episode.outcomeVerified ? title(episode.outcome) : "Outcome unverified"} · Within 60 minutes {title(goldenHour(episode))}. {episode.within60Evidence}</p>
        {validateChronology(episode).map((issue) => <p className="notice notice-warn" key={issue}>{issue}</p>)}
        <Table headers={["Stage", "Minutes", "Validity"]} rows={Object.entries(careTimeline(episode)).map(([key, value]) => ({ key, cells: [CARE_LABELS[key as keyof typeof CARE_LABELS], number(value.minutes, 1), title(value.status)] }))} />
      </> : <p className="empty">No care episodes are linked to the current crash selection.</p>}
    </Panel>
  </div>;
}
