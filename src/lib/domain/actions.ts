import { AS_OF, kolkataDate, type Action, type ActionHistory, type ActionStatus } from "./model";

export function actionDate(value: string | null | undefined): string {
  if (!value) return "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return kolkataDate(value);
  const parsed = new Date(value + "T00:00:00Z");
  return Number.isFinite(+parsed) && parsed.toISOString().slice(0, 10) === value ? value : "";
}

export function isClosedAction(status: ActionStatus) {
  return status === "completed" || status === "verified";
}

export function changeLead(action: Action, leadAgency: string): Action {
  if (action.leadAgency === leadAgency) return action;
  return {
    ...action, leadAgency, ownershipVerified: false,
    supportingAgencies: action.supportingAgencies.filter((agency) => agency !== leadAgency),
  };
}

function statusLabel(status: ActionStatus) {
  return status.charAt(0).toUpperCase() + status.slice(1).replaceAll("_", " ");
}

export function recordActionUpdate(previous: Action | undefined, draft: Action, at: string): Action {
  const history = [...(previous?.history ?? [])];
  const completed = isClosedAction(draft.status);
  const completionDate = completed ? actionDate(draft.completedAt) : "";
  const priorCompletion = actionDate(previous?.completedAt);
  const preservedTimestamp = completionDate === priorCompletion ? previous?.completedAt : null;
  const append = (kind: ActionHistory["kind"], detail: string, date?: string) => {
    history.push({ at, kind, detail, ...(date ? { completionDate: date } : {}) });
  };
  if (!previous) append("created", "Draft action created");
  else {
    append("updated", previous.status === draft.status
      ? "Action details updated"
      : statusLabel(previous.status) + " → " + statusLabel(draft.status));
    if (previous.dueDate !== draft.dueDate) append("rescheduled", previous.dueDate + " → " + draft.dueDate);
    if (previous.leadAgency !== draft.leadAgency) append("updated", "Lead agency: " + previous.leadAgency + " → " + draft.leadAgency);
    if ((isClosedAction(previous.status) && !completed && draft.status !== "cancelled")
      || (previous.status === "cancelled" && draft.status !== "cancelled")) {
      append("reopened", "Action reopened for monitoring");
    }
  }
  if (completed && completionDate) {
    if (!previous || !isClosedAction(previous.status)) append("completed", draft.closureEvidence.trim(), completionDate);
    else if (priorCompletion !== completionDate) {
      append("completion-corrected", "Completion date " + priorCompletion + " → " + completionDate, completionDate);
    }
  }
  if (draft.status === "cancelled" && previous?.status !== "cancelled") append("cancelled", draft.closureReview.trim() || "Action cancelled");
  return {
    ...draft,
    issue: draft.issue.trim(), evidence: draft.evidence.trim(), remedy: draft.remedy.trim(),
    closureEvidence: draft.closureEvidence.trim(), closureReview: draft.closureReview.trim(),
    originalDueDate: previous?.originalDueDate || draft.dueDate,
    completedAt: completed ? preservedTimestamp ?? (completionDate || null) : null,
    history,
  };
}

function recordedCompletionDates(action: Action): string[] {
  const dates: string[] = [];
  let activeIndex = -1;
  const setCompletion = (date: string) => {
    if (!date) return;
    if (activeIndex === -1) activeIndex = dates.push(date) - 1;
    else dates[activeIndex] = date;
  };
  for (const entry of action.history) {
    if (entry.kind === "completed" || entry.kind === "completion-corrected") {
      // Earlier demo records stored the actual completion date in the history timestamp.
      setCompletion(actionDate(entry.completionDate ?? entry.at));
    }
    if (entry.kind === "reopened" || entry.kind === "cancelled") activeIndex = -1;
  }
  if (isClosedAction(action.status)) setCompletion(actionDate(action.completedAt));
  return dates;
}

export function actionOverdue(action: Action, asOf = AS_OF): boolean {
  return !!action.dueDate && action.dueDate < asOf && !isClosedAction(action.status) && action.status !== "cancelled";
}

export function onTimeActions(actions: Action[], asOf = AS_OF) {
  const due = actions.filter((action) => action.status !== "cancelled" && action.originalDueDate && action.originalDueDate <= asOf);
  const numerator = due.filter((action) => recordedCompletionDates(action).some((date) => date <= action.originalDueDate)).length;
  return { numerator, denominator: due.length, rate: due.length ? numerator / due.length : null };
}
