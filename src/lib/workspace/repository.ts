import { createBrowserClient } from "@supabase/ssr";
import type { Dataset } from "@/lib/domain/model";
import { createDemoDataset } from "@/lib/domain/fixtures";
import type { Repository } from "@/lib/repository/types";
import { workspaceConfig } from "./config";

const kinds = ["sites", "batches", "crashes", "episodes", "audits", "surveys", "actions"] as const;
type Kind = typeof kinds[number];
type RecordEnvelope = { kind: Kind; data: Dataset[Kind][number] };
type Snapshot = { provenance: Dataset["provenance"]; records: RecordEnvelope[] };

function unpack(snapshot: Snapshot): Dataset {
  const dataset: Dataset = {
    provenance: snapshot.provenance,
    sites: [],
    batches: [],
    crashes: [],
    episodes: [],
    audits: [],
    surveys: [],
    actions: [],
  };

  for (const { kind, data } of snapshot.records) {
    if (!kinds.includes(kind) || !data || typeof data.id !== "string") {
      throw new Error("The workspace contains a malformed record.");
    }
    // Each envelope is associated with its specific collection by the database kind.
    (dataset[kind] as Array<Dataset[Kind][number]>).push(data);
  }

  return dataset;
}

function errorMessage(error: { code?: string }) {
  if (error.code === "23505") return "A duplicate record prevented the save. Refresh and review the selection.";
  if (error.code === "23503") return "A linked site, crash or import batch is missing. Refresh the workspace.";
  if (error.code === "23514") return "The record did not pass workspace validation. Review the linked data and synthetic provenance.";
  if (error.code === "40001") return "This record changed after you opened it. Refresh before editing.";
  if (error.code === "42501") return "Your workspace role does not allow this operation.";
  return "The workspace could not save the change. Check the connection and try again.";
}

export function connectedRepository(workspaceId: string): Repository {
  const config = workspaceConfig();
  if (config.state !== "ready") throw new Error("Supabase is not configured for this workspace.");
  const client = createBrowserClient(config.url, config.key, {
    global: {
      fetch: (input, init) => fetch(input, { ...init, cache: "no-store" }),
    },
  });
  let current: Dataset | null = null;

  async function load(): Promise<Dataset> {
    const { data, error } = await client.rpc("workspace_snapshot", { p_workspace: workspaceId });
    if (error || !data?.provenance || !Array.isArray(data.records)) {
      throw new Error("Workspace data is unavailable. Check the Supabase connection, setup and membership.");
    }
    current = unpack(data as Snapshot);
    return current;
  }

  return {
    load,
    async commit(change) {
      if (change.kind === "reset") throw new Error("Reset is available in the browser-local demo.");
      if (change.kind === "seed") {
        const seed = createDemoDataset();
        const records = kinds.flatMap((kind): RecordEnvelope[] => seed[kind].map((data) => ({ kind, data })));
        const { error } = await client.rpc("workspace_seed_synthetic", { p_workspace: workspaceId, p_records: records });
        if (error) throw new Error(errorMessage(error));
        return load();
      }
      if (change.kind === "import") {
        const { error } = await client.rpc("workspace_import", {
          p_workspace: workspaceId,
          p_batch: change.batch,
          p_crashes: change.crashes,
        });
        if (error) throw new Error(errorMessage(error));
        return load();
      }

      const kind = change.kind === "action" ? "actions" : change.kind === "audit" ? "audits" : "surveys";
      const initial = current ?? await load();
      const previous = initial[kind].find((record) => record.id === change.value.id) ?? null;
      const { error } = await client.rpc("workspace_save", {
        p_workspace: workspaceId,
        p_kind: kind,
        p_data: change.value,
        p_before: previous,
      });
      if (error) throw new Error(errorMessage(error));
      return load();
    },
  };
}
