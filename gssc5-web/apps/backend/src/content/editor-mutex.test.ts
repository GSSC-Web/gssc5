import { afterEach, expect, test } from "bun:test";

import { loadConfig } from "../config";
import { getPrisma } from "../db";
import {
  bootInProcess,
  cookieHeaderForToken,
  establishedLogin,
  memberPassword,
  memberUsername,
  setEnv,
  type BackendFetch,
} from "../test-harness";
import { EDITOR_MUTEX_HEADER, resetEditorMutex, setEditorMutexClock } from "./editor-mutex";

let backend: BackendFetch;
let cookie = "";
let clock = 0;

afterEach(() => {
  resetEditorMutex();
  setEnv("EDITOR_MUTEX_KEEPALIVE_MS", undefined);
});

async function send(
  pathname: string,
  method: string,
  options?: { json?: unknown; headers?: Record<string, string>; form?: FormData },
): Promise<{ status: number; body: string }> {
  const headers: Record<string, string> = { ...(options?.headers ?? {}) };
  if (cookie) headers.cookie = cookie;
  let body: BodyInit | undefined;
  if (options?.form) {
    body = options.form;
  } else if (options?.json !== undefined) {
    headers["content-type"] = "application/json";
    body = JSON.stringify(options.json);
  }
  const response = await backend(
    new Request(`http://127.0.0.1${pathname}`, { method, headers, body }),
  );
  return { status: response.status, body: await response.text() };
}

// @relation(GSSC-BLLR-519, scope=range_start, role=Test)
test("GSSC-BLLR-519 Editor Modification Hold", async () => {
  expect(loadConfig({ envFile: "/missing-editor-mutex-env", processEnv: {} }).EDITOR_MUTEX_KEEPALIVE_MS).toBe(
    30_000,
  );
  setEnv("EDITOR_MUTEX_KEEPALIVE_MS", "1000");
  setEditorMutexClock(() => clock);
  clock = 1_000;

  backend = (await bootInProcess()).backend;
  const token = await establishedLogin(backend, {
    username: memberUsername,
    password: memberPassword,
  });
  expect(token).not.toBeNull();
  cookie = cookieHeaderForToken(token!);

  const anonymous = await backend(
    new Request("http://127.0.0.1/editor-mutex", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ resourceId: "section:one" }),
    }),
  );
  expect(anonymous.status).toBe(403);

  const first = await send("/editor-mutex", "POST", { json: { resourceId: "section:one" } });
  expect(first.status).toBe(200);
  const firstGrant = JSON.parse(first.body) as { secret: string; intervalMs: number };
  expect(firstGrant.intervalMs).toBe(1000);
  expect(firstGrant.secret.length).toBeGreaterThan(0);

  const sameHolder = await send("/editor-mutex", "POST", {
    json: { resourceId: "section:one", secret: firstGrant.secret },
  });
  expect(sameHolder.status).toBe(200);
  expect(JSON.parse(sameHolder.body)).toEqual({ secret: firstGrant.secret, intervalMs: 1000 });

  const otherHolder = await send("/editor-mutex", "POST", { json: { resourceId: "section:one" } });
  expect(otherHolder.status).toBe(409);
  expect(otherHolder.body).toBe("Contention");

  const otherResource = await send("/editor-mutex", "POST", {
    json: { resourceId: "publication:two" },
  });
  expect(otherResource.status).toBe(200);
  const publication = JSON.parse(otherResource.body) as { secret: string };

  const kept = await send("/editor-mutex/keepalive", "POST", {
    json: { resourceId: "section:one", secret: firstGrant.secret },
  });
  expect(kept.status).toBe(204);

  const seeded = await send("/kvs/mutex-probe", "POST", { json: { value: "one" } });
  expect(seeded.status).toBe(204);
  const kvsHold = await send("/editor-mutex", "POST", { json: { resourceId: "kvs:mutex-probe" } });
  expect(kvsHold.status).toBe(200);
  const kvsSecret = (JSON.parse(kvsHold.body) as { secret: string }).secret;
  const rejected = await send("/kvs/mutex-probe", "POST", { json: { value: "two" } });
  expect(rejected.status).toBe(409);
  const unchanged = await send("/kvs/mutex-probe", "GET");
  expect(unchanged.status).toBe(200);
  expect(JSON.parse(unchanged.body)).toMatchObject({ value: "one" });

  const written = await send("/kvs/mutex-probe", "POST", {
    json: { value: "two" },
    headers: { [EDITOR_MUTEX_HEADER]: kvsSecret },
  });
  expect(written.status).toBe(204);
  const changed = await send("/kvs/mutex-probe", "GET");
  expect(JSON.parse(changed.body)).toMatchObject({ value: "two" });

  const sectionBlocked = await send("/sections/one", "PATCH", {
    json: { body: "overwrite" },
  });
  expect(sectionBlocked.status).toBe(409);
  const sectionAllowed = await send("/sections/one", "PATCH", {
    json: { body: "overwrite" },
    headers: { [EDITOR_MUTEX_HEADER]: firstGrant.secret },
  });
  expect(sectionAllowed.status).not.toBe(409);

  const publicationWrite = await send("/publications/two", "PATCH", { json: { title: "x" } });
  expect(publicationWrite.status).toBe(409);
  const freeResource = await send("/announcements/other", "PATCH", { json: { body: "x" } });
  expect(freeResource.status).not.toBe(409);

  const form = new FormData();
  form.set("newsletterCuid", "issue-1");
  form.set("file", new File(["pdf"], "issue.pdf", { type: "application/pdf" }));
  const newsletterHold = await send("/editor-mutex", "POST", {
    json: { resourceId: "newsletter:issue-1" },
  });
  expect(newsletterHold.status).toBe(200);
  const upload = await send("/newsletter-files", "POST", { form });
  expect(upload.status).toBe(409);
  const uploadSecret = JSON.parse(newsletterHold.body) as { secret: string };
  const formAgain = new FormData();
  formAgain.set("newsletterCuid", "issue-1");
  formAgain.set("file", new File(["pdf"], "issue.pdf", { type: "application/pdf" }));
  const uploadHeld = await send("/newsletter-files", "POST", {
    form: formAgain,
    headers: { [EDITOR_MUTEX_HEADER]: uploadSecret.secret },
  });
  expect(uploadHeld.status).not.toBe(409);

  const stopped = await send("/editor-mutex/keepalive", "POST", {
    json: { resourceId: "publication:two", secret: "nope" },
  });
  expect(stopped.status).toBe(409);
  const keptPublication = await send("/editor-mutex/keepalive", "POST", {
    json: { resourceId: "publication:two", secret: publication.secret },
  });
  expect(keptPublication.status).toBe(204);

  clock = 1_500;
  const extended = await send("/editor-mutex/keepalive", "POST", {
    json: { resourceId: "section:one", secret: firstGrant.secret },
  });
  expect(extended.status).toBe(204);
  clock = 2_499;
  const stillHeld = await send("/editor-mutex", "POST", { json: { resourceId: "section:one" } });
  expect(stillHeld.status).toBe(409);
  clock = 2_500;
  const expired = await send("/editor-mutex", "POST", { json: { resourceId: "section:one" } });
  expect(expired.status).toBe(200);
  const nextHolder = JSON.parse(expired.body) as { secret: string };
  expect(nextHolder.secret).not.toBe(firstGrant.secret);
  const released = await send("/editor-mutex/release", "POST", {
    json: { resourceId: "section:one", secret: nextHolder.secret },
  });
  expect(released.status).toBe(204);
  const afterRelease = await send("/editor-mutex", "POST", { json: { resourceId: "section:one" } });
  expect(afterRelease.status).toBe(200);

  const prisma = getPrisma(loadConfig().DATABASE_URL);
  const modPassword = "mod-secret";
  const memberOnlyPassword = "member-only-secret";
  const editorPassword = "news-secret";
  await prisma.user.create({
    data: {
      username: "mutex-mod",
      primaryEmail: "mutex-mod@example.com",
      passwordHash: await Bun.password.hash(modPassword, "argon2id"),
      isAdmin: false,
      isUserMod: true,
    },
  });
  await prisma.user.create({
    data: {
      username: "mutex-member",
      primaryEmail: "mutex-member@example.com",
      passwordHash: await Bun.password.hash(memberOnlyPassword, "argon2id"),
      isAdmin: false,
      isUserMod: false,
    },
  });
  await prisma.user.create({
    data: {
      username: "mutex-news",
      primaryEmail: "mutex-news@example.com",
      passwordHash: await Bun.password.hash(editorPassword, "argon2id"),
      isAdmin: false,
      isNewsletterEditor: true,
    },
  });

  const memberOnly = await establishedLogin(backend, {
    username: "mutex-member",
    password: memberOnlyPassword,
  });
  expect(memberOnly).not.toBeNull();
  cookie = cookieHeaderForToken(memberOnly!);
  const refusedEvent = await send("/editor-mutex", "POST", {
    json: { resourceId: "event:parade" },
  });
  expect(refusedEvent.status).toBe(403);
  const refusedTree = await send("/editor-mutex", "POST", {
    json: { resourceId: "site-tree:public" },
  });
  expect(refusedTree.status).toBe(403);

  const mod = await establishedLogin(backend, { username: "mutex-mod", password: modPassword });
  expect(mod).not.toBeNull();
  cookie = cookieHeaderForToken(mod!);
  const refusedNews = await send("/editor-mutex", "POST", {
    json: { resourceId: "newsletter:issue-9" },
  });
  expect(refusedNews.status).toBe(403);
  const heldEvent = await send("/editor-mutex", "POST", { json: { resourceId: "event:parade" } });
  expect(heldEvent.status).toBe(200);

  const news = await establishedLogin(backend, {
    username: "mutex-news",
    password: editorPassword,
  });
  expect(news).not.toBeNull();
  cookie = cookieHeaderForToken(news!);
  const heldNews = await send("/editor-mutex", "POST", {
    json: { resourceId: "newsletter:issue-9" },
  });
  expect(heldNews.status).toBe(200);
  const newsBlockedEvent = await send("/editor-mutex", "POST", {
    json: { resourceId: "event:other-parade" },
  });
  expect(newsBlockedEvent.status).toBe(403);
});
// @relation(GSSC-BLLR-519, scope=range_end, role=Test)

// @relation(GSSC-BLLR-521, scope=range_start, role=Test)
test("GSSC-BLLR-521 Site Tree Change Without Another Holder", async () => {
  resetEditorMutex();
  backend = (await bootInProcess()).backend;
  const token = await establishedLogin(backend, {
    username: memberUsername,
    password: memberPassword,
  });
  expect(token).not.toBeNull();
  cookie = cookieHeaderForToken(token!);

  const tree = await send("/site-trees/public", "GET");
  expect(tree.status).toBe(200);
  const body = JSON.parse(tree.body) as { root: { cuid: string; label: string } };
  const saved = await send(`/site-trees/public/nodes/${body.root.cuid}`, "PATCH", {
    json: { label: body.root.label },
  });
  expect(saved.status).toBe(200);

  const created = await send("/site-trees/public", "POST", {
    json: { label: "Extra", path: "/extra", sortOrder: 9, parentId: body.root.cuid },
  });
  expect(created.status).toBe(201);
  const createdBody = JSON.parse(created.body) as { cuid: string };
  const removed = await send(`/site-trees/public/nodes/${createdBody.cuid}`, "DELETE");
  expect(removed.status).not.toBe(409);

  const hold = await send("/editor-mutex", "POST", { json: { resourceId: "site-tree:public" } });
  expect(hold.status).toBe(200);
  const blocked = await send(`/site-trees/public/nodes/${body.root.cuid}`, "PATCH", {
    json: { label: `${body.root.label} held` },
  });
  expect(blocked.status).toBe(409);
  expect(blocked.body).toBe("Contention");
  const reread = await send("/site-trees/public", "GET");
  const after = JSON.parse(reread.body) as { root: { label: string } };
  expect(after.root.label).toBe(body.root.label);
});
// @relation(GSSC-BLLR-521, scope=range_end, role=Test)
