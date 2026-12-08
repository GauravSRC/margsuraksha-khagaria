import { CARE_STAGES, type CareEpisode, type CareStage, type Within60Status } from "./model";
import { percentile } from "./statistics";

export const CARE_INTERVALS = {
  reporting: ["crash", "call"],
  dispatch: ["call", "dispatch"],
  travelToScene: ["dispatch", "sceneArrival"],
  ambulanceResponse: ["call", "sceneArrival"],
  onScene: ["sceneArrival", "sceneDeparture"],
  transport: ["sceneDeparture", "firstHospital"],
  onward: ["firstHospital", "definitiveCare"],
  referralWait: ["firstHospital", "referralDeparture"],
  referralTravel: ["referralDeparture", "definitiveCare"],
  total: ["crash", "definitiveCare"],
} as const satisfies Record<string, readonly [CareStage, CareStage]>;

export const CARE_LABELS: Record<keyof typeof CARE_INTERVALS, string> = {
  reporting: "Reporting", dispatch: "Dispatch delay", travelToScene: "Travel to scene",
  ambulanceResponse: "Call to scene arrival", onScene: "On-scene interval",
  transport: "Transport to first hospital", onward: "First hospital to definitive care",
  referralWait: "First hospital to referral departure", referralTravel: "Referral travel",
  total: "Crash to definitive care",
};

type IntervalKey = keyof typeof CARE_INTERVALS;
export type CareInterval = { status: "valid"; minutes: number } | { status: "missing" | "excluded"; minutes: null };

function time(episode: CareEpisode, stage: CareStage): number | null {
  const value = episode.times[stage];
  return value === null ? null : Date.parse(value);
}

function chronologyProblems(episode: CareEpisode): Map<CareStage, string> {
  const errors = new Map<CareStage, string>();
  let latest = -Infinity;
  for (const stage of CARE_STAGES) {
    const value = time(episode, stage);
    if (value === null) continue;
    if (!Number.isFinite(value)) errors.set(stage, `${stage} is not a valid timestamp`);
    else if (value < latest) errors.set(stage, `${stage} precedes an earlier stage`);
    else latest = value;
  }
  if (episode.outcome === "death_before_care" && episode.outcomeVerified
    && episode.definitiveCareVerified && episode.times.definitiveCare) {
    errors.set("definitiveCare", "Definitive-care timestamp conflicts with the verified death-before-care outcome");
  }
  return errors;
}

export function validateChronology(episode: CareEpisode): string[] {
  return [...chronologyProblems(episode).values()];
}

function intervalFromStages(episode: CareEpisode, from: CareStage, to: CareStage, chronology: Map<CareStage, string>): CareInterval {
  const start = time(episode, from);
  const end = time(episode, to);
  if (start === null || end === null || (to === "definitiveCare" && !episode.definitiveCareVerified)) {
    return { status: "missing", minutes: null };
  }
  if (chronology.has(from) || chronology.has(to) || end < start) {
    return { status: "excluded", minutes: null };
  }
  return { status: "valid", minutes: (end - start) / 60_000 };
}

export function careInterval(episode: CareEpisode, from: CareStage, to: CareStage): CareInterval {
  return intervalFromStages(episode, from, to, chronologyProblems(episode));
}

const intervalKeys = Object.keys(CARE_INTERVALS) as IntervalKey[];

export function careTimeline(episode: CareEpisode): Record<IntervalKey, CareInterval> {
  const chronology = chronologyProblems(episode);
  return Object.fromEntries(intervalKeys.map((key) => {
    const [from, to] = CARE_INTERVALS[key];
    return [key, intervalFromStages(episode, from, to, chronology)];
  })) as Record<IntervalKey, CareInterval>;
}

export function goldenHour(episode: CareEpisode): Within60Status {
  if (!episode.eligible) return "unknown";
  const total = careInterval(episode, "crash", "definitiveCare");
  if (episode.outcome === "death_before_care" && episode.outcomeVerified) {
    return episode.definitiveCareVerified && episode.times.definitiveCare ? "unknown" : "not_achieved";
  }
  if (total.status === "valid") return total.minutes <= 60 ? "achieved" : "not_achieved";
  if (total.status === "excluded" || !episode.outcomeVerified || !episode.within60Evidence.trim()) return "unknown";
  return episode.within60Status;
}

export function summarizeCare(episodes: CareEpisode[]) {
  const eligible = episodes.filter((episode) => episode.eligible);
  const timelines = eligible.map(careTimeline);
  const intervals = Object.fromEntries(intervalKeys.map((key) => {
    const values = timelines.map((timeline) => timeline[key]);
    const minutes = values.flatMap((interval) => interval.status === "valid" ? [interval.minutes] : []);
    return [key, {
      median: percentile(minutes, 0.5), p90: percentile(minutes, 0.9),
      n: minutes.length, N: eligible.length, values: minutes,
      missing: values.filter((interval) => interval.status === "missing").length,
      excluded: values.filter((interval) => interval.status === "excluded").length,
    }] as const;
  })) as Record<IntervalKey, {median: number | null; p90: number | null; n: number; N: number; values: number[]; missing: number; excluded: number}>;
  const outcomes = eligible.map(goldenHour);
  const achieved = outcomes.filter((status) => status === "achieved").length;
  const known = outcomes.filter((status) => status !== "unknown").length;
  return {
    intervals,
    goldenHour: {
      achieved, known, eligible: eligible.length, unknown: eligible.length - known,
      successRate: known ? achieved / known : null,
      coverage: eligible.length ? known / eligible.length : null,
    },
  };
}
