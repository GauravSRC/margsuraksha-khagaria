import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { workspaceConfig } from "./config";

export async function workspaceServerClient(onHeaders?: (headers: Record<string, string>) => void) {
  const config = workspaceConfig();
  if (config.state !== "ready") return null;

  const cookieStore = await cookies();
  return createServerClient(config.url, config.key, {
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll(items, headers) {
        try {
          for (const { name, value, options } of items) cookieStore.set(name, value, options);
          onHeaders?.(headers);
        } catch {
          // Server Components cannot write cookies. The proxy refreshes protected routes.
        }
      },
    },
  });
}
