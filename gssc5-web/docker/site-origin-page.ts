export type SiteOriginEnv = {
  PUBLIC_ORIGIN?: string;
  MEMBERS_ORIGIN?: string;
  BACKEND_ORIGIN?: string;
};

export function pageOrigins(env: SiteOriginEnv): Record<string, string> {
  return {
    public: env.PUBLIC_ORIGIN ?? "",
    members: env.MEMBERS_ORIGIN ?? "",
    backend: env.BACKEND_ORIGIN ?? "",
  };
}

export function hasPageOrigin(origins: Record<string, string>): boolean {
  return Object.values(origins).some((value) => value.trim() !== "");
}

/** Publish the running container's origins before the app script reads them. */
export function injectSiteOrigins(html: string, origins: Record<string, string>): string {
  const defined: Record<string, string> = {};
  for (const [key, value] of Object.entries(origins)) {
    const trimmed = value.trim();
    if (trimmed !== "") defined[key] = trimmed;
  }
  if (Object.keys(defined).length === 0) return html;
  const payload = JSON.stringify(defined).replaceAll("<", "\\u003c");
  const tag = `<script>window.__GSSC_SITE_ORIGINS__=${payload}</script>`;
  const head = "<head>";
  if (html.includes(head)) return html.replace(head, `${head}${tag}`);
  return `${tag}${html}`;
}
