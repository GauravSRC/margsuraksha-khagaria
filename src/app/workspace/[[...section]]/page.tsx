import { cookies } from "next/headers";
import { Observatory } from "@/components/Observatory";
import { WorkspaceEntry } from "@/components/WorkspaceEntry";
import { chooseWorkspace, login, logout } from "@/lib/workspace/auth-actions";
import { workspaceConfig } from "@/lib/workspace/config";
import { workspaceServerClient } from "@/lib/workspace/server";

export const dynamic = "force-dynamic";

type Membership = {
  workspace_id: string;
  role: "admin" | "analyst" | "viewer";
  workspaces: { name: string } | null;
};

const errors: Record<string, string> = {
  credentials: "Sign-in failed. Check your email and password or request an invitation.",
  connection: "Supabase could not complete the request. Try again when the workspace is reachable.",
  invite: "This invitation is invalid, expired or already used. Ask the workspace owner for a fresh invitation.",
  logout: "The sign-out request could not be completed. Try again when Supabase is reachable.",
  workspace: "You do not have verified membership for that workspace.",
};

export default async function WorkspacePage({ searchParams }: { searchParams: Promise<{ message?: string }> }) {
  const { message } = await searchParams;
  const configuration = workspaceConfig();
  if (configuration.state !== "ready") {
    return (
      <WorkspaceEntry title={configuration.state === "invalid" ? "Check workspace configuration" : "Set up the optional workspace"}>
        <p>Set the HTTPS Supabase project URL and the public publishable key in the deployment environment.</p>
        <p>Apply the SQL setup and invite a workspace member. The interview demo is ready to use without credentials.</p>
      </WorkspaceEntry>
    );
  }

  const supabase = await workspaceServerClient();
  if (!supabase) return <WorkspaceEntry title="Workspace connection unavailable"><p>Check the Supabase configuration.</p></WorkspaceEntry>;
  const { data, error } = await supabase.auth.getUser();
  if (!data.user) {
    if (error && error.name !== "AuthSessionMissingError" && error.status !== 401 && error.status !== 403) {
      return <WorkspaceEntry title="Workspace connection unavailable"><p role="alert">Supabase could not verify your workspace session.</p></WorkspaceEntry>;
    }
    if (!await reachable(configuration.url, configuration.key)) {
      return <WorkspaceEntry title="Workspace connection unavailable"><p role="alert">The configured Supabase authentication service could not be reached.</p></WorkspaceEntry>;
    }
    return (
      <WorkspaceEntry title="Sign in to the workspace">
        <p className="text-sm text-slate-700">Invitation-only access for the synthetic showcase.</p>
        {message && errors[message] && <p role="alert">{errors[message]}</p>}
        <form action={login} className="grid gap-4">
          <label className="grid gap-1 text-sm font-medium">Email
            <input className="rounded-md border border-slate-300 p-2" type="email" name="email" required autoComplete="username" />
          </label>
          <label className="grid gap-1 text-sm font-medium">Password
            <input className="rounded-md border border-slate-300 p-2" type="password" name="password" required autoComplete="current-password" />
          </label>
          <button className="rounded-md bg-teal-800 px-4 py-2 font-semibold text-white" type="submit">Sign in</button>
        </form>
      </WorkspaceEntry>
    );
  }

  const { data: rows, error: membershipError } = await supabase
    .from("workspace_memberships")
    .select("workspace_id,role,workspaces(name)")
    .eq("user_id", data.user.id)
    .order("workspace_id");
  if (membershipError) {
    return <WorkspaceEntry title="Workspace connection unavailable" signedIn><p role="alert">Membership could not be loaded. Check the database setup and connection.</p></WorkspaceEntry>;
  }

  const memberships = (rows ?? []) as unknown as Membership[];
  if (memberships.length === 0) {
    return <WorkspaceEntry title="Workspace access pending" signedIn><p>Ask the workspace administrator to add your signed-in account to a workspace.</p></WorkspaceEntry>;
  }

  const selected = (await cookies()).get("margsuraksha_workspace")?.value;
  const membership = memberships.find(({ workspace_id }) => workspace_id === selected) ?? memberships[0];
  return (
    <>
      <div className="flex flex-wrap items-center justify-end gap-3 border-b border-slate-200 bg-white px-4 py-2 text-sm text-slate-800 print:hidden">
        {message && errors[message] && <p role="alert">{errors[message]}</p>}
        {memberships.length > 1 ? (
          <form action={chooseWorkspace} className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-2">Workspace
              <select className="rounded border border-slate-300 px-2 py-1" name="workspace" defaultValue={membership.workspace_id}>
                {memberships.map((option) => <option value={option.workspace_id} key={option.workspace_id}>{option.workspaces?.name ?? option.workspace_id}</option>)}
              </select>
            </label>
            <button className="underline" type="submit">Switch</button>
          </form>
        ) : <span>{membership.workspaces?.name ?? "Synthetic workspace"}</span>}
        <span>Role: {membership.role}</span>
        <form action={logout}><button className="underline" type="submit">Log out</button></form>
      </div>
      <Observatory key={membership.workspace_id} base="/workspace" workspace={{ id: membership.workspace_id, role: membership.role }} />
    </>
  );
}

async function reachable(url: string, key: string) {
  try {
    const response = await fetch(new URL("/auth/v1/health", url), {
      cache: "no-store",
      headers: { apikey: key },
      signal: AbortSignal.timeout(3000),
    });
    return response.ok;
  } catch {
    return false;
  }
}
