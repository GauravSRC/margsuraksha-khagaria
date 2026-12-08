import { createServerClient } from "@supabase/ssr";
import { type NextRequest, NextResponse } from "next/server";
import { workspaceConfig } from "./lib/workspace/config";

export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });
  const config = workspaceConfig();
  const cacheHeaders = new Headers();

  if (config.state === "ready") {
    const supabase = createServerClient(config.url, config.key, {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll(items, headers) {
          for (const { name, value } of items) request.cookies.set(name, value);
          const written = response.cookies.getAll();
          response = NextResponse.next({ request });
          for (const cookie of written) response.cookies.set(cookie);
          for (const { name, value, options } of items) response.cookies.set(name, value, options);
          for (const [name, value] of Object.entries(headers)) cacheHeaders.set(name, value);
        },
      },
    });

    try {
      await supabase.auth.getClaims();
    } catch {
      // The protected page verifies identity again and displays its connection state.
    }
  }

  response.headers.set("Cache-Control", "private, no-store");
  cacheHeaders.forEach((value, name) => response.headers.set(name, value));
  return response;
}

export const config = {
  matcher: ["/workspace/:path*", "/set-password"],
};
