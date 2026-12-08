type WorkspaceConfig =
  | { state: "unconfigured" }
  | { state: "invalid" }
  | { state: "ready"; url: string; key: string; siteUrl?: string };

function webOrigin(value: string) {
  try {
    const target = new URL(value);
    const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(target.hostname);
    if (
      (target.protocol === "https:" || (target.protocol === "http:" && loopback)) &&
      !target.username &&
      !target.password &&
      target.pathname === "/" &&
      !target.search &&
      !target.hash
    ) return target.origin;
  } catch {
    return undefined;
  }
}

export function workspaceConfig(): WorkspaceConfig {
  const projectUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();
  const configuredSite = process.env.NEXT_PUBLIC_SITE_URL?.trim();

  if (!projectUrl && !key) return { state: "unconfigured" };
  if (!projectUrl || !key || !/^sb_publishable_[A-Za-z0-9_-]+$/.test(key)) return { state: "invalid" };
  const url = webOrigin(projectUrl);
  const siteUrl = configuredSite ? webOrigin(configuredSite) : undefined;
  return url && (!configuredSite || siteUrl) ? { state: "ready", url, key, siteUrl } : { state: "invalid" };
}
