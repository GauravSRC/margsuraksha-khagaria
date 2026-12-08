import { snapPoint } from "../geo/spatial";
import type { Road } from "./model";
import { inspectCsv, validateImport, type FieldMapping, type ImportOptions, type InspectedCsv } from "./import";

type Request = { type: "inspect"; text: string } | {
  type: "validate";
  inspected: InspectedCsv;
  mapping: FieldMapping;
  options: Omit<ImportOptions, "snap">;
  roads?: Road[];
};

self.addEventListener("message", (event: MessageEvent<Request>) => {
  const data = event.data;
  try {
    if (data.type === "inspect") {
      self.postMessage({ type: data.type, value: inspectCsv(data.text) });
    } else {
      const roads = data.roads;
      const value = validateImport(data.inspected, data.mapping, {
        ...data.options,
        snap: roads ? (point) => snapPoint(point, roads) : undefined,
      });
      self.postMessage({ type: data.type, value });
    }
  } catch (error) {
    self.postMessage({ type: "error", message: error instanceof Error ? error.message : "The CSV could not be processed." });
  }
});
