"use server";

import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { workspaceServerClient } from "./server";

function formText(form: FormData, key: string) {
  const value = form.get(key);
  return typeof value === "string" ? value : "";
}

export async function login(form: FormData) {
  const supabase = await workspaceServerClient();
  if (!supabase) redirect("/workspace");
  const email = formText(form, "email").trim();
  const password = formText(form, "password");
  if (!email || !password) redirect("/workspace?message=credentials");

  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) redirect(error.status && error.status < 500 ? "/workspace?message=credentials" : "/workspace?message=connection");
  redirect("/workspace");
}

export async function logout() {
  const supabase = await workspaceServerClient();
  if (!supabase) redirect("/workspace");
  const { error } = await supabase.auth.signOut({ scope: "local" });
  if (error && error.name !== "AuthSessionMissingError") redirect("/workspace?message=logout");
  redirect("/workspace");
}

export async function setPassword(form: FormData) {
  const supabase = await workspaceServerClient();
  if (!supabase) redirect("/workspace");
  const password = formText(form, "password");
  if (password.length < 12 || password !== formText(form, "confirm")) redirect("/set-password?message=password");
  const { data, error: identityError } = await supabase.auth.getUser();
  if (identityError || !data.user) redirect("/set-password?message=session");
  const { error } = await supabase.auth.updateUser({ password });
  if (error) redirect("/set-password?message=update");
  redirect("/workspace");
}

export async function chooseWorkspace(form: FormData) {
  const candidate = formText(form, "workspace");
  const supabase = await workspaceServerClient();
  if (!supabase || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(candidate)) redirect("/workspace?message=workspace");

  const identity = await supabase.auth.getUser();
  if (identity.error || !identity.data.user) redirect("/workspace?message=workspace");
  const { data, error } = await supabase.from("workspace_memberships")
    .select("workspace_id").eq("workspace_id", candidate).eq("user_id", identity.data.user.id).maybeSingle();
  if (error || !data) redirect("/workspace?message=workspace");

  (await cookies()).set("margsuraksha_workspace", candidate, { httpOnly: true, sameSite: "lax", path: "/" });
  redirect("/workspace");
}
