import { openDB } from "idb";
import type { DBSchema, IDBPDatabase } from "idb";
import { createDemoDataset } from "@/lib/domain/fixtures";
import type { Dataset } from "@/lib/domain/model";
import type { Change, Repository } from "./types";

interface DemoDB extends DBSchema {
  observatory: { key: string; value: Dataset };
}

function upsert<T extends { id: string }>(rows: T[], row: T) {
  return rows.some(({ id }) => id === row.id) ? rows.map((old) => old.id === row.id ? row : old) : [...rows, row];
}

export function applyChange(current: Dataset, change: Change): Dataset {
  switch (change.kind) {
    case "seed":
      throw new Error("Seeding is available in connected workspaces.");
    case "reset":
      return createDemoDataset();
    case "audit":
      return { ...current, audits: upsert(current.audits, change.value) };
    case "survey":
      return { ...current, surveys: upsert(current.surveys, change.value) };
    case "action": {
      const previous = current.actions.find(({ id }) => id === change.value.id);
      if (previous && JSON.stringify(previous) !== JSON.stringify(change.value)) {
        const history = change.value.history.slice(0, previous.history.length);
        if (change.value.history.length <= history.length || JSON.stringify(history) !== JSON.stringify(previous.history)) {
          throw new Error("This action changed in another tab. Reload before editing it.");
        }
      }
      return { ...current, actions: upsert(current.actions, change.value) };
    }
    case "import": {
      if (current.batches.some(({ id }) => id === change.batch.id)) return current;
      const existing = new Set(current.crashes.map(({ sourceId }) => sourceId));
      for (const { sourceId } of change.crashes) {
        if (existing.has(sourceId)) {
          throw new Error("The source IDs changed since validation. Revalidate this file and try again.");
        }
        existing.add(sourceId);
      }
      return { ...current, batches: [...current.batches, change.batch], crashes: [...current.crashes, ...change.crashes] };
    }
  }
}

export function demoRepository(): Repository {
  let snapshot: Dataset | undefined;
  let connection: Promise<IDBPDatabase<DemoDB>> | undefined;
  let storage: "persistent" | "memory" = "persistent";
  function database() {
    connection ??= openDB<DemoDB>("margsuraksha", 1, {
      upgrade(db) { db.createObjectStore("observatory"); },
    });
    return connection;
  }

  return {
    storageStatus: () => storage,
    async load() {
      if (storage === "memory") return snapshot ??= createDemoDataset();
      try {
        return snapshot = (await (await database()).get("observatory", "demo")) ?? createDemoDataset();
      } catch {
        storage = "memory";
        return snapshot ??= createDemoDataset();
      }
    },
    async commit(change) {
      if (storage === "memory") return snapshot = applyChange(snapshot ?? createDemoDataset(), change);
      let transaction;
      let current: Dataset;
      try {
        const db = await database();
        transaction = db.transaction("observatory", "readwrite");
        current = (await transaction.store.get("demo")) ?? createDemoDataset();
      } catch {
        await transaction?.done.catch(() => undefined);
        storage = "memory";
        return snapshot = applyChange(snapshot ?? createDemoDataset(), change);
      }
      const updated = applyChange(current, change);
      try {
        await transaction.store.put(updated, "demo");
        await transaction.done;
      } catch {
        await transaction.done.catch(() => undefined);
        storage = "memory";
      }
      return snapshot = updated;
    },
  };
}
