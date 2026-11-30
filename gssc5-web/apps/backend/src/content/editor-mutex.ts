import { Elysia, t } from "elysia";

import { loadConfig } from "../config";
import { getPrisma } from "../db";
import { hasPerm, openSession, type SessionUser } from "./helpers";
import { loginTokenCookie, type CookieJar } from "../user/login-session";

/** Header a holder sends on a later modification of the resource it holds. */
export const EDITOR_MUTEX_HEADER = "x-editor-mutex-secret";

/**
 * URL collection → editor resource prefix. The members editor uses the same
 * prefixes (`section:`, `publication:`, …), so every editor instance that can
 * collide shares one hold.
 */
const RESOURCE_PREFIX: Record<string, string> = {
  sections: "section",
  publications: "publication",
  "research-tools": "research-tool",
  announcements: "announcement",
  events: "event",
  templates: "template",
  newsletters: "newsletter",
  kvs: "kvs",
  "site-trees": "site-tree",
};

const WRITE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

type Hold = { secret: string; expiresAt: number };

const holds = new Map<string, Hold>();

let nowMs = (): number => Date.now();

/** Test hook. Production uses the wall clock. */
export function setEditorMutexClock(clock: () => number): void {
  nowMs = clock;
}

/** Drop every hold and restore the wall clock. */
export function resetEditorMutex(): void {
  holds.clear();
  nowMs = () => Date.now();
}

function sweep(now: number): void {
  for (const [resourceId, hold] of holds) {
    if (hold.expiresAt <= now) holds.delete(resourceId);
  }
}

function intervalMs(): number {
  return loadConfig().EDITOR_MUTEX_KEEPALIVE_MS;
}

/** Editor resource id for a modification URL, or null when the URL is not an overwrite of one resource. */
export function resourceIdFromPath(pathname: string): string | null {
  const parts = pathname.split("/").filter((part) => part.length > 0);
  if (parts.length < 2) return null;
  const prefix = RESOURCE_PREFIX[parts[0] ?? ""];
  const id = parts[1];
  if (!prefix || id == null || id.length === 0) return null;
  return `${prefix}:${decodeURIComponent(id)}`;
}

function remember(resourceId: string, secret: string, interval: number, now: number): void {
  holds.set(resourceId, { secret, expiresAt: now + interval });
}

function grant(
  resourceId: string,
  presented: string | undefined,
): { secret: string; intervalMs: number } | "conflict" {
  const now = nowMs();
  const interval = intervalMs();
  sweep(now);
  const current = holds.get(resourceId);
  if (current) {
    if (presented != null && presented.length > 0 && presented === current.secret) {
      remember(resourceId, current.secret, interval, now);
      return { secret: current.secret, intervalMs: interval };
    }
    return "conflict";
  }
  const secret = presented != null && presented.length > 0 ? presented : crypto.randomUUID();
  remember(resourceId, secret, interval, now);
  return { secret, intervalMs: interval };
}

function keep(resourceId: string, secret: string): boolean {
  const now = nowMs();
  sweep(now);
  const current = holds.get(resourceId);
  if (!current || current.secret !== secret) return false;
  remember(resourceId, secret, intervalMs(), now);
  return true;
}

function release(resourceId: string, secret: string): void {
  const current = holds.get(resourceId);
  if (current && current.secret === secret) holds.delete(resourceId);
}

/** True when a different holder currently has the modification hold. */
export function editorMutexBlocks(resourceId: string, secret: string | null): boolean {
  const now = nowMs();
  sweep(now);
  const current = holds.get(resourceId);
  if (!current) return false;
  return secret == null || secret !== current.secret;
}

function contention(): Response {
  return new Response("Contention", {
    status: 409,
    headers: { "content-type": "text/plain; charset=utf-8" },
  });
}

function newsletterResourceId(pathname: string, body: unknown): string | null {
  if (!pathname.endsWith("/newsletter-files") && !pathname.endsWith("/newsletter-files/")) {
    return null;
  }
  if (typeof FormData !== "undefined" && body instanceof FormData) {
    const value = body.get("newsletterCuid");
    return typeof value === "string" && value.trim().length > 0 ? `newsletter:${value.trim()}` : null;
  }
  if (body != null && typeof body === "object" && "newsletterCuid" in body) {
    const value = (body as { newsletterCuid?: unknown }).newsletterCuid;
    return typeof value === "string" && value.trim().length > 0 ? `newsletter:${value.trim()}` : null;
  }
  return null;
}

function blockedModification(request: Request, body: unknown): boolean {
  if (!WRITE_METHODS.has(request.method)) return false;
  const url = new URL(request.url);
  if (url.pathname === "/editor-mutex" || url.pathname.startsWith("/editor-mutex/")) return false;
  const resourceId = resourceIdFromPath(url.pathname) ?? newsletterResourceId(url.pathname, body);
  if (!resourceId) return false;
  return editorMutexBlocks(resourceId, request.headers.get(EDITOR_MUTEX_HEADER));
}

async function requireMember(cookie: CookieJar): Promise<boolean> {
  const session = await openSession(cookie);
  return "user" in session;
}

// @relation(GSSC-BLLR-519, GSSC-BLLR-521, scope=range_start, role=Implementation)
/** Permission already required to modify that resource. Admin may modify any of them. */
async function callerMayHold(user: SessionUser, resourceId: string): Promise<boolean> {
  if (user.isAdmin) return true;
  const colon = resourceId.indexOf(":");
  const prefix = colon === -1 ? resourceId : resourceId.slice(0, colon);
  const id = colon === -1 ? "" : resourceId.slice(colon + 1);
  if (prefix === "event") return user.isUserMod;
  if (prefix === "newsletter") return user.isNewsletterEditor;
  if (prefix === "site-tree") return false;
  if (prefix === "publication") return user.isPublicationEditor;
  if (prefix === "research-tool") return user.isToolEditor;
  if (prefix === "kvs" || prefix === "template") return false;
  if (prefix === "section" || prefix === "announcement") {
    if (id.length === 0 || id.startsWith("new")) return true;
    const row = await getPrisma(loadConfig().DATABASE_URL).pageDataEntry.findUnique({
      where: { id },
      select: { modifyPerm: true },
    });
    if (row === null) return true;
    return hasPerm(user, row.modifyPerm);
  }
  return true;
}

const ResourceBody = t.Object({
  resourceId: t.String({ minLength: 1 }),
  secret: t.Optional(t.String({ minLength: 1 })),
});

const HeldBody = t.Object({
  resourceId: t.String({ minLength: 1 }),
  secret: t.String({ minLength: 1 }),
});

const GrantBody = t.Object({
  secret: t.String(),
  intervalMs: t.Integer(),
});

/**
 * One modification hold per editor resource. The holder passes its secret on
 * later writes. Keepalive extends the hold; silence or release ends it.
 * A write from anyone else is rejected. A caller who may not modify the
 * resource is not granted a hold. A site-tree change is rejected only while
 * a different holder has that tree.
 */
export const editorMutex = new Elysia({ name: "editor-mutex" })
  .onBeforeHandle({ as: "global" }, ({ request, body }) => {
    if (blockedModification(request, body)) return contention();
  })
  .post(
    "/editor-mutex",
    async ({ body, cookie, status }) => {
      const session = await openSession(cookie);
      if ("failure" in session || !(await callerMayHold(session.user, body.resourceId))) {
        return status(403, "Forbidden" as const);
      }
      const granted = grant(body.resourceId, body.secret);
      if (granted === "conflict") return status(409, "Contention" as const);
      return granted;
    },
    {
      body: ResourceBody,
      cookie: loginTokenCookie,
      response: {
        200: GrantBody,
        403: t.Literal("Forbidden"),
        409: t.Literal("Contention"),
      },
    },
  )
  .post(
    "/editor-mutex/keepalive",
    async ({ body, cookie, status }) => {
      if (!(await requireMember(cookie))) return status(403, "Forbidden" as const);
      if (!keep(body.resourceId, body.secret)) return status(409, "Contention" as const);
      return status(204, undefined);
    },
    {
      body: HeldBody,
      cookie: loginTokenCookie,
      response: {
        204: t.Void(),
        403: t.Literal("Forbidden"),
        409: t.Literal("Contention"),
      },
    },
  )
  .post(
    "/editor-mutex/release",
    async ({ body, cookie, status }) => {
      if (!(await requireMember(cookie))) return status(403, "Forbidden" as const);
      release(body.resourceId, body.secret);
      return status(204, undefined);
    },
    {
      body: HeldBody,
      cookie: loginTokenCookie,
      response: {
        204: t.Void(),
        403: t.Literal("Forbidden"),
      },
    },
  );
// @relation(GSSC-BLLR-519, GSSC-BLLR-521, scope=range_end, role=Implementation)
