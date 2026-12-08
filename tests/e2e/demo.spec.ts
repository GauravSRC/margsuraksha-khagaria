import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";

const failures = new WeakMap<Page, string[]>();
test.beforeEach(({ page }) => {
  const messages: string[] = [];
  failures.set(page, messages);
  page.on("pageerror", (error) => messages.push(error.message));
  page.on("console", (entry) => {
    if (entry.type() === "error" && !entry.location().url.startsWith("https://tile.openstreetmap.org/")) {
      messages.push(entry.text());
    }
  });
});
test.afterEach(({ page }) => {
  expect(failures.get(page), "Unexpected browser runtime or console errors").toEqual([]);
});

async function interceptTiles(page: Page) {
  await page.route("https://tile.openstreetmap.org/**", (route) => route.abort());
}

test("no-key dashboard, zero-data filters, resilient maps, CSV and print", async ({ page }, testInfo) => {
  const databaseRequests: string[] = [];
  page.on("request", (request) => {
    if (/supabase|\/rest\/v1|\/auth\/v1/.test(request.url())) databaseRequests.push(request.url());
  });
  await interceptTiles(page);
  await page.goto("/demo");
  await expect(page.getByRole("heading", { name: "Road safety overview" })).toBeVisible();
  await expect(page.getByText("Synthetic demo", { exact: true })).toBeVisible();
  await expect(page.getByTestId("road-map")).toBeVisible();
  await expect(page.getByText("Basemap tiles unavailable. Bundled geometry is active.")).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("overview.png"), fullPage: true });
  await page.getByRole("button", { name: "2023–2025", exact: true }).click();
  const crashCard = page.locator(".metric").filter({ hasText: "Crash events" });
  await expect(crashCard.locator(".metric-value")).toHaveText("600");
  await page.getByLabel("Start date").fill("2027-01-01");
  await expect(crashCard.locator(".metric-value")).toHaveText("0");
  await page.getByRole("link", { name: "Hotspot explorer" }).click();
  await expect(page.getByRole("heading", { name: "National Highway candidate screening" })).toBeVisible();
  await expect(page.getByText("64 qualifying windows", { exact: true })).toBeVisible();
  await expect(page.getByText(/2 display groups/)).toBeVisible();
  const downloadWait = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export GeoJSON" }).click();
  const asset = await downloadWait;
  const data = JSON.parse(await readFile((await asset.path())!, "utf8"));
  expect(data.metadata.analysis.events).toBe(0);
  expect(data.features).toHaveLength(0);
  await page.getByRole("button", { name: "2023–2025", exact: true }).click();
  const csvWait = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export CSV", exact: true }).click();
  const csvAsset = await csvWait;
  const csv = await readFile((await csvAsset.path())!, "utf8");
  expect(csv.split(/\r?\n/).filter((line) => line.startsWith("crash,") || line.startsWith('"crash",'))).toHaveLength(600);

  await page.goto("/demo/reports/committee");
  await expect(page.getByRole("article", { name: "Printable committee scorecard" })).toBeVisible();
  await expect(page.getByText("Actions completed by original due date")).toBeVisible();
  await page.emulateMedia({ media: "print" });
  await expect(page.getByRole("navigation")).toBeHidden();
  await expect(page.getByRole("img", { name: /report geometry/i })).toBeVisible();
  const pdf = await page.pdf({ path: testInfo.outputPath("committee.pdf"), preferCSSPageSize: true, printBackground: true });
  expect(pdf.toString("latin1").match(/\/Type\s*\/Page\b/g)).toHaveLength(1);
  await page.screenshot({ path: testInfo.outputPath("committee-print.png"), fullPage: true });

  await page.goto("/demo/reports/dossier/site-1");
  await expect(page.getByRole("article", { name: "Printable site dossier" })).toBeVisible();
  await expect(page.getByRole("img", { name: /report geometry/i })).toBeVisible();
  const dossier = await page.pdf({ path: testInfo.outputPath("dossier.pdf"), preferCSSPageSize: true, printBackground: true });
  expect(dossier.toString("latin1").match(/\/Type\s*\/Page\b/g)).toHaveLength(2);
  expect(databaseRequests).toEqual([]);
});

test("dirty evidence, explicit approval, duplicate reimport, durable reload and local reset", async ({ page }) => {
  await interceptTiles(page);
  await page.goto("/demo/imports");
  const upload = page.getByLabel("Select crash CSV");
  await upload.setInputFiles("public/samples/crashes-dirty.csv");
  await page.getByLabel("Source label").fill("Synthetic dirty acceptance sample");
  await page.getByRole("button", { name: "Validate staged rows" }).click();
  await expect(page.getByRole("heading", { name: "Validation preview" })).toBeVisible();
  await expect(page.getByText(/Personal-identifier columns excluded/)).toBeVisible();
  const confirm = page.getByRole("button", { name: "Confirm import" });
  await expect(confirm).toBeDisabled();
  await page.getByLabel(/Approve \d+ selected events/).check();
  await confirm.click();
  await expect(page.getByRole("cell", { name: "Synthetic dirty acceptance sample", exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("cell", { name: "Synthetic dirty acceptance sample", exact: true })).toBeVisible();
  await upload.setInputFiles("public/samples/crashes-dirty.csv");
  await page.getByLabel("Source label").fill("Synthetic dirty acceptance sample");
  await page.getByRole("button", { name: "Validate staged rows" }).click();
  await page.getByLabel(/Approve \d+ selected events/).check();
  await confirm.click();
  await expect(page.getByText(/already imported/)).toBeVisible();
  await page.goto("/demo");
  await page.getByRole("button", { name: "Reset demo" }).click();
  await page.getByRole("button", { name: "Confirm reset" }).click();
  await expect(page.getByText(/demonstration data was reset/)).toBeVisible();
  await page.goto("/demo/imports");
  await expect(page.getByRole("cell", { name: "Synthetic dirty acceptance sample", exact: true })).toHaveCount(0);
});

test("mobile dossier deep link, audit and action edits, response and speed replay", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 840 });
  await interceptTiles(page);
  await page.goto("/demo/sites/site-1");
  await expect(page.getByRole("heading", { name: "West approach" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Local route planning" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Day and night audit" })).toBeVisible();
  expect(await page.locator("body").evaluate((body) => body.scrollWidth)).toBeLessThanOrEqual(390);
  await page.screenshot({ path: testInfo.outputPath("mobile-dossier.png"), fullPage: true });
  await page.getByRole("button", { name: "New night audit" }).click();
  await page.getByRole("combobox", { name: "Lighting", exact: true }).selectOption("Needs review");
  await page.getByLabel("Notes and evidence reference").fill("Interview test night audit.");
  await page.getByRole("button", { name: "Save audit" }).click();
  await expect(page.getByText("Changes saved.", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: /Review \d+ actions/ }).click();
  await page.getByRole("button", { name: "Create action" }).click();
  await page.getByLabel("Issue", { exact: true }).fill("Inspect approach sight line");
  await page.getByLabel("Supporting evidence").fill("Synthetic audit observation");
  await page.getByLabel("Proposed remedy").fill("Measure sight distance in each direction");
  await page.getByLabel("Lead agency", { exact: true }).selectOption("NHAI");
  await page.getByLabel("Target date").fill("2026-12-05");
  await page.getByLabel("Review date").fill("2026-12-12");
  await page.getByRole("button", { name: "Save action" }).click();
  const created = page.getByRole("row").filter({ hasText: "Inspect approach sight line" });
  await expect(created).toContainText("Overdue");
  await page.reload();
  await expect(created).toBeVisible();
  await page.getByRole("link", { name: "Post-crash response" }).click();
  await expect(page.getByRole("heading", { name: "Case timeline" })).toBeVisible();
  await page.getByRole("link", { name: "Speed survey", exact: true }).click();
  const video = page.getByLabel("Synthetic vehicle simulation");
  await expect.poll(() => video.evaluate((element: HTMLVideoElement) => Number.isFinite(element.duration))).toBe(true);
  await page.getByLabel("Crossing A (seconds)").fill("1");
  await page.getByLabel("Crossing B (seconds)").fill("3");
  await page.getByRole("button", { name: "Add traversal" }).click();
  await expect(page.getByText(/P85 36 km\/h · 1 valid/)).toBeVisible();
  await page.getByRole("button", { name: "Open simulation replay" }).click();
  await expect(page.getByText(/Simulation · Precomputed replay.*34\.9/)).toBeVisible();
  await page.getByLabel("Tracker output files").setInputFiles(
    ["manifest.json", "tracks.json", "measurements.csv", "summary.json"].map((name) => "public/tracker-fixture/" + name),
  );
  await page.getByLabel("I reviewed the replay and confirmed this is test output").check();
  await page.getByRole("button", { name: "Save reviewed replay" }).click();
  await expect(page.getByText("Changes saved.", { exact: true })).toBeVisible();
  await page.reload();
  const survey = page.getByRole("row").filter({ hasText: "Simulation · Precomputed replay" });
  await expect(survey).toContainText("34.9");
  await expect(survey).toContainText("Low n");
});

test("workspace gives setup guidance when configuration is absent", async ({ page }) => {
  await page.goto("/workspace");
  await expect(page.getByRole("link", { name: /demo/i }).first()).toBeVisible();
  await expect(page.getByText(/Supabase/i).first()).toBeVisible();
});

test("local storage failures leave the demo usable in memory", async ({ page }) => {
  await interceptTiles(page);
  await page.addInitScript(() => {
    Object.defineProperty(window, "indexedDB", { configurable: true, get() { throw new DOMException("Storage unavailable", "SecurityError"); } });
  });
  await page.goto("/demo");
  await expect(page.getByRole("heading", { name: "Road safety overview" })).toBeVisible();
  await expect(page.getByText(/Browser storage is unavailable/)).toBeVisible();
  await page.getByRole("button", { name: "Reset demo" }).click();
  await page.getByRole("button", { name: "Confirm reset" }).click();
  await expect(page.getByText(/demonstration data was reset/)).toBeVisible();
  await page.getByRole("link", { name: "Site audits", exact: true }).click();
  const dossier = page.getByRole("link").filter({ hasText: "West approach" });
  await dossier.click();
  await page.getByRole("button", { name: "New night audit" }).click();
  await page.getByLabel("Notes and evidence reference").fill("Memory-only night audit");
  await page.getByRole("button", { name: "Save audit" }).click();
  await expect(page.getByText("Changes saved.", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Site audits", exact: true }).click();
  await dossier.click();
  await expect(page.getByText("Memory-only night audit", { exact: true })).toHaveCount(1);
  await page.reload();
  await expect(page.getByRole("button", { name: "New night audit" })).toBeVisible();
  await expect(page.getByText("Memory-only night audit", { exact: true })).toHaveCount(0);
});
