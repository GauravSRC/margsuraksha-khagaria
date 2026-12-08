import type { Action, Audit, Crash, Dataset, ImportBatch, SpeedSurvey } from "@/lib/domain/model";

export type Change =
  | { kind: "import"; batch: ImportBatch; crashes: Crash[] }
  | { kind: "audit"; value: Audit }
  | { kind: "survey"; value: SpeedSurvey }
  | { kind: "action"; value: Action }
  | { kind: "seed" }
  | { kind: "reset" };

export interface Repository {
  load(): Promise<Dataset>;
  commit(change: Change): Promise<Dataset>;
  storageStatus?(): "persistent" | "memory";
}
