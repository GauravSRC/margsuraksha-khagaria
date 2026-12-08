import { WorkspaceEntry } from "../../components/WorkspaceEntry";
import { setPassword } from "../../lib/workspace/auth-actions";
import { workspaceServerClient } from "../../lib/workspace/server";

export const dynamic = "force-dynamic";

export default async function SetPasswordPage({ searchParams }: { searchParams: Promise<{ message?: string }> }) {
  const { message } = await searchParams;
  const supabase = await workspaceServerClient();
  if (!supabase) return <WorkspaceEntry title="Set workspace password"><p>The optional workspace is unavailable.</p></WorkspaceEntry>;
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) {
    return (
      <WorkspaceEntry title="Set workspace password">
        <p role="alert">
          {error && error.name !== "AuthSessionMissingError" && error.status !== 401
            ? "The workspace could not verify your invitation session. Try again when Supabase is reachable."
            : "Open your invitation email to establish a valid session."}
        </p>
      </WorkspaceEntry>
    );
  }

  return (
    <WorkspaceEntry title="Set workspace password">
      {message && <p role="alert">
        {message === "password"
          ? "Enter matching passwords of at least 12 characters."
          : "Your password could not be saved. Please try again or request a fresh invitation."}
      </p>}
      <form action={setPassword} className="grid gap-4">
        <label className="grid gap-1 text-sm font-medium">New password
          <input className="rounded-md border border-slate-300 p-2" type="password" name="password" minLength={12} required autoComplete="new-password" />
        </label>
        <label className="grid gap-1 text-sm font-medium">Confirm password
          <input className="rounded-md border border-slate-300 p-2" type="password" name="confirm" minLength={12} required autoComplete="new-password" />
        </label>
        <button type="submit" className="rounded-md bg-teal-800 px-4 py-2 font-semibold text-white">Save password</button>
      </form>
    </WorkspaceEntry>
  );
}
