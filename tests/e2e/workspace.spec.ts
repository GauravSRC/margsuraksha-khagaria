import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import Papa from "papaparse";

const enabled = process.env.MARGSURAKSHA_CONNECTED_E2E === "1";

function localOrigin(value: string | undefined) {
  const origin = new URL(value ?? "");
  if (
    !["localhost", "127.0.0.1", "[::1]"].includes(origin.hostname) ||
    !["http:", "https:"].includes(origin.protocol) ||
    origin.username ||
    origin.password
  ) {
    throw new Error("The connected browser test requires loopback Supabase and Next.js endpoints.");
  }
  return origin.origin;
}

function withLocalDatabase(sql: string) {
  const container = process.env.MARGSURAKSHA_TEST_DOCKER_DB ?? "supabase_db_margsuraksha-khagaria";
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]+$/.test(container)) throw new Error("Invalid local Docker container name.");
  execFileSync("docker", ["exec", "-i", container, "psql", "-Xq", "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1"], {
    input: sql,
    encoding: "utf8",
    timeout: 15_000,
  });
}

test.describe("local Supabase workspace", () => {
  test.skip(!enabled, "Set MARGSURAKSHA_CONNECTED_E2E=1 with a configured local Supabase stack.");
  test.describe.configure({ timeout: 120_000 });

  test("accepts a local invitation, preserves edits and imports across a second seed, and keeps demo requests local", async ({ page, baseURL }) => {
    const supabaseOrigin = localOrigin(process.env.MARGSURAKSHA_TEST_SUPABASE_URL);
    const appOrigin = localOrigin(baseURL);
    const key = process.env.MARGSURAKSHA_TEST_SUPABASE_SECRET_KEY;
    if (!key) throw new Error("Provide the local-only Supabase admin key to the test runner.");
    const admin = createClient(supabaseOrigin, key, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const workspaceId = randomUUID();
    const email = "workspace-" + workspaceId + "@example.com";
    const password = "Local-Workspace-1!" + randomUUID();
    const { data: invitation, error: inviteError } = await admin.auth.admin.generateLink({ type: "invite", email });
    if (inviteError || !invitation.user || !invitation.properties?.hashed_token) {
      throw new Error("The local Supabase admin API could not generate the test invitation: " + inviteError?.message);
    }
    const userId = invitation.user.id;
    if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(userId)) throw new Error("The test invitation returned an invalid user ID.");

    async function seedWorkspace() {
      const seedButton = page.getByRole("button", { name: "Seed synthetic workspace" });
      await expect(seedButton).toBeVisible();
      const pending = page.waitForResponse((response) => new URL(response.url()).pathname.endsWith("/rpc/workspace_seed_synthetic"));
      await seedButton.click();
      const response = await pending;
      expect(response.ok()).toBe(true);
      const inserted: number = await response.json();
      return inserted;
    }

    let createdWorkspace = false;
    try {
      withLocalDatabase(`
        begin;
        insert into public.workspaces(id, name, provenance)
        values ('${workspaceId}', 'Browser integration fixture', '{
          "status":"synthetic",
          "source":"Local browser integration",
          "coverageStart":"2023-01-01",
          "coverageEnd":"2026-12-07",
          "importedAt":"2026-12-08T00:00:00.000Z",
          "mappingVersion":"crash-canonical-v1",
          "parameters":{"seed":305,"coverageComplete":false}
        }'::jsonb);
        insert into public.workspace_memberships(workspace_id, user_id, role)
        values ('${workspaceId}', '${userId}', 'admin');
        commit;
      `);
      createdWorkspace = true;

      await page.goto("/workspace");
      await expect(page.getByRole("heading", { name: "Sign in to the workspace" })).toBeVisible();

      const link = new URL("/auth/confirm", appOrigin);
      link.searchParams.set("token_hash", invitation.properties.hashed_token);
      link.searchParams.set("type", "invite");
      link.searchParams.set("next", "https://example.com/");
      await page.goto(link.toString());
      await expect(page).toHaveURL(/\/workspace\?message=invite$/);

      link.searchParams.set("next", "/set-password");
      await page.goto(link.toString());
      await expect(page.getByRole("heading", { name: "Set workspace password" })).toBeVisible();
      await page.getByLabel("New password", { exact: true }).fill(password);
      await page.getByLabel("Confirm password", { exact: true }).fill(password);
      await page.getByRole("button", { name: "Save password" }).click();
      await expect(page.getByText("Role: admin", { exact: true })).toBeVisible();

      await page.getByRole("button", { name: "Log out" }).click();
      await expect(page.getByRole("heading", { name: "Sign in to the workspace" })).toBeVisible();
      await page.getByLabel("Email", { exact: true }).fill(email);
      await page.getByLabel("Password", { exact: true }).fill(password);
      await page.getByRole("button", { name: "Sign in" }).click();

      expect(await seedWorkspace()).toBe(733);
      await expect(page.getByRole("status").filter({ hasText: "Workspace totals after seeding" })).toHaveText(
        "Workspace totals after seeding · 648 crashes, 32 care episodes, 8 sites, 16 audits, 8 speed surveys, 20 actions and 1 import batches.",
      );

      await page.goto("/workspace/actions");
      const editedIssue = "Edited seeded action " + workspaceId;
      await page.getByRole("button", { name: /^Edit / }).first().click();
      await page.getByLabel("Issue", { exact: true }).fill(editedIssue);
      await page.getByRole("button", { name: "Save action" }).click();
      await expect(page.getByRole("row").filter({ hasText: editedIssue })).toBeVisible();

      await page.getByRole("button", { name: "Create action" }).click();
      const issue = "Fresh local action " + workspaceId;
      await page.getByLabel("Issue", { exact: true }).fill(issue);
      await page.getByLabel("Supporting evidence").fill("Synthetic integration-test observation.");
      await page.getByLabel("Proposed remedy").fill("Review the demonstration reference.");
      await page.getByLabel("Lead agency", { exact: true }).selectOption("District Police");
      await page.getByLabel("Target date").fill("2027-01-15");
      await page.getByLabel("Review date").fill("2027-01-22");
      await page.getByRole("button", { name: "Save action" }).click();
      const savedAction = page.getByRole("row").filter({ hasText: issue });
      await expect(savedAction).toBeVisible();

      const source = "Connected persistence sample";
      await page.goto("/workspace/imports");
      await page.getByLabel("Select crash CSV").setInputFiles("public/samples/crashes-clean.csv");
      await page.getByLabel("Source label").fill(source);
      await page.getByRole("button", { name: "Validate staged rows" }).click();
      await page.getByLabel(/Approve 3 selected events/).check();
      await page.getByRole("button", { name: "Confirm import" }).click();
      const importedBatch = page.getByRole("cell", { name: source, exact: true });
      await expect(importedBatch).toBeVisible();

      await page.goto("/workspace");
      expect(await seedWorkspace()).toBe(0);
      await expect(page.getByRole("status").filter({ hasText: "Workspace totals after seeding" })).toHaveText(
        "Workspace totals after seeding · 651 crashes, 32 care episodes, 8 sites, 16 audits, 8 speed surveys, 21 actions and 2 import batches.",
      );

      await page.goto("/workspace/actions");
      await page.reload();
      await expect(page.getByRole("row").filter({ hasText: editedIssue })).toBeVisible();
      await expect(savedAction).toBeVisible();

      await page.goto("/workspace/imports");
      await expect(importedBatch).toHaveCount(1);
      await page.goto("/workspace/hotspots");
      const download = page.waitForEvent("download");
      await page.getByRole("button", { name: "Export CSV", exact: true }).click();
      const exportPath = await (await download).path();
      if (!exportPath) throw new Error("The connected CSV export was not saved.");
      const exported = Papa.parse<{ record_type: string; status: string; source_id: string }>(await readFile(exportPath, "utf8"), {
        header: true,
        skipEmptyLines: true,
      });
      expect(exported.errors).toEqual([]);
      const crashRows = exported.data.filter(({ record_type }) => record_type === "crash");
      expect(crashRows).toHaveLength(651);
      expect(new Set(crashRows.map(({ source_id }) => source_id)).size).toBe(651);
      for (const id of ["TEST-701", "TEST-702", "TEST-703"]) {
        expect(crashRows.find(({ source_id }) => source_id === id)?.status).toBe("synthetic");
      }

      const supabaseRequests: string[] = [];
      const workspacePrefetches: string[] = [];
      await page.route("https://tile.openstreetmap.org/**", (route) => route.abort());
      page.on("request", (request) => {
        const url = new URL(request.url());
        if (url.origin === supabaseOrigin) supabaseRequests.push(url.pathname);
        if (url.origin === appOrigin && url.pathname.startsWith("/workspace")) workspacePrefetches.push(url.pathname);
      });

      await page.goto("/demo");
      await expect(page.getByRole("button", { name: "Reset demo" })).toBeVisible();
      await page.waitForLoadState("networkidle");
      await page.getByRole("link", { name: "Action register", exact: true }).click();
      await expect(page.getByRole("heading", { name: "Action register" })).toBeVisible();
      await expect(page.getByText(issue, { exact: true })).toHaveCount(0);
      expect(supabaseRequests).toEqual([]);
      expect(workspacePrefetches).toEqual([]);
    } finally {
      try {
        if (createdWorkspace) withLocalDatabase("delete from public.workspaces where id = '" + workspaceId + "';");
      } finally {
        const { error } = await admin.auth.admin.deleteUser(userId);
        if (error) throw new Error("The local test user could not be cleaned up: " + error.message);
      }
    }
  });
});
