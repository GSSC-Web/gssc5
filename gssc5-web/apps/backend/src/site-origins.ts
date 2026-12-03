export type SiteOrigins = {
  PUBLIC_ORIGIN: string;
  MEMBERS_ORIGIN: string;
  BACKEND_ORIGIN: string;
};

const LOOPBACK_BROWSER_ORIGINS = [
  "http://localhost:4200",
  "http://localhost:4201",
  "http://127.0.0.1:4200",
  "http://127.0.0.1:4201",
] as const;

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1"]);

// @relation(GSSC-BLLR-524, scope=range_start, role=Implementation)
/**
 * Credentialed browser calls are allowed from the named frontends and from local loopback.
 * An HTTPS page sends an HTTPS Origin, so a non-loopback HTTP origin also allows that HTTPS host.
 */
export function browserOrigins(
  origins: Pick<SiteOrigins, "PUBLIC_ORIGIN" | "MEMBERS_ORIGIN">,
): string[] {
  const configured = [origins.PUBLIC_ORIGIN, origins.MEMBERS_ORIGIN].flatMap(configuredBrowserOrigins);
  return [...new Set<string>([...LOOPBACK_BROWSER_ORIGINS, ...configured])];
}

function configuredBrowserOrigins(value: string): string[] {
  const trimmed = value.trim().replace(/\/+$/, "");
  if (trimmed === "") return [];
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return [trimmed];
  }
  if ((url.protocol !== "http:" && url.protocol !== "https:") || LOOPBACK_HOSTS.has(url.hostname)) {
    return [trimmed];
  }
  if (url.protocol !== "http:") return [trimmed];
  const secure = new URL(trimmed);
  secure.protocol = "https:";
  if (secure.port === "80") secure.port = "";
  return [...new Set([trimmed, secure.origin])];
}
// @relation(GSSC-BLLR-524, scope=range_end, role=Implementation)

// @relation(GSSC-BLLR-525, scope=range_start, role=Implementation)
/**
 * Login Token cookie domain. The cookie is set by the backend host and sent
 * back to that host, including when the public and members pages are elsewhere.
 * These three origins do not name a different host for the cookie, so it stays
 * host-only.
 */
export function loginCookieDomain(origins: SiteOrigins): string | undefined {
  const backendHost = originHost(origins.BACKEND_ORIGIN);
  const publicHost = originHost(origins.PUBLIC_ORIGIN);
  const membersHost = originHost(origins.MEMBERS_ORIGIN);
  if (backendHost == null || publicHost == null || membersHost == null) return undefined;
  // Named origins still share a host-only cookie: it is set and sent on the backend host.
  return undefined;
}
// @relation(GSSC-BLLR-525, scope=range_end, role=Implementation)

function originHost(origin: string): string | undefined {
  try {
    const url = new URL(origin);
    if (url.protocol !== "http:" && url.protocol !== "https:") return undefined;
    return url.host;
  } catch {
    return undefined;
  }
}
