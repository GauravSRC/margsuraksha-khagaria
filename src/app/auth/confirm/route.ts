import { type NextRequest, NextResponse } from "next/server";
import { workspaceConfig } from "../../../lib/workspace/config";
import { workspaceServerClient } from "../../../lib/workspace/server";

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const token = params.get("token_hash");
  const next = params.get("next") ?? "/set-password";
  const config = workspaceConfig();
  const origin = config.state === "ready" && config.siteUrl ? config.siteUrl : request.nextUrl.origin;
  const headers = new Headers({ "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" });
  const supabase = await workspaceServerClient((authHeaders) => {
    for (const [name, value] of Object.entries(authHeaders)) headers.set(name, value);
  });

  if (!supabase || !token || params.get("type") !== "invite" || next !== "/set-password") {
    return NextResponse.redirect(new URL("/workspace?message=invite", origin), { headers });
  }

  const { error } = await supabase.auth.verifyOtp({ token_hash: token, type: "invite" });
  return NextResponse.redirect(new URL(error ? "/workspace?message=invite" : next, origin), { headers });
}
