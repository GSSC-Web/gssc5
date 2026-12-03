import { treaty } from "@elysiajs/eden";
import type { App } from "@gssc/backend";

import { buildSlot, namedOrigin, securePageOrigin } from "./site-origins";

/** Fallback when `location` is unavailable (SSR / non-browser harness). */
const DEFAULT_BACKEND_ORIGIN = "http://localhost:3000";

/**
 * Unified Backend origin for Eden Treaty and browser file hrefs.
 * A named deployment origin wins. An HTTPS page uses HTTPS for that host
 * unless it is localhost or 127.0.0.1. Otherwise a loopback page uses that
 * hostname on port 3000 so the Login Token cookie stays on one host.
 */
// @relation(GSSC-PLLR-404, scope=range_start, role=Implementation)
export function resolveBackendOrigin(
  locationLike: { protocol: string; hostname: string } | undefined = globalThis.location,
  configured: string | undefined = buildSlot("backend"),
): string {
  const named = namedOrigin(configured);
  if (named) return securePageOrigin(named, locationLike);
  if (!locationLike?.hostname) return DEFAULT_BACKEND_ORIGIN;
  if (locationLike.hostname === "localhost" || locationLike.hostname === "127.0.0.1") {
    return `${locationLike.protocol}//${locationLike.hostname}:3000`;
  }
  return DEFAULT_BACKEND_ORIGIN;
}
// @relation(GSSC-PLLR-404, scope=range_end, role=Implementation)

/** Single origin shared by Treaty and href builders in this app. */
export const BACKEND_ORIGIN = resolveBackendOrigin();

/** JSON / text responses stay on Treaty's default parsers. */
function isTreatyJsonLikeContentType(contentType: string | null): boolean {
  const ct = contentType?.split(";")[0]?.trim().toLowerCase() ?? "";
  if (ct === "") return true;
  return (
    ct === "application/json" ||
    ct === "text/event-stream" ||
    ct === "multipart/form-data" ||
    ct.startsWith("text/")
  );
}

export const backend = treaty<App>(BACKEND_ORIGIN, {
  // Public pages stay public-only. Omitting credentials keeps a Login Token
  // cookie from widening announcement, event, and section lists. The members
  // app still sends that cookie.
  fetch: { credentials: "omit" },
  // Stored-file GET returns binary bodies; hand the Response through so callers
  // can .blob() (default Treaty parsing would text-decode non-JSON MIME types).
  onResponse: (response) => {
    if (isTreatyJsonLikeContentType(response.headers.get("content-type"))) {
      return;
    }
    return response;
  },
});
