// Account photo store checks. Each assertion is limited to that requirement's statement.

import { access } from "node:fs/promises";
import path from "node:path";

import { beforeAll, expect, test } from "bun:test";

import { loadConfig } from "../config";
import { getPrisma } from "../db";
import {
  bootInProcess,
  cookieHeaderForToken,
  establishedLogin,
  memberPassword,
  memberUsername,
  type BackendFetch,
  type InProcessApp,
} from "../test-harness";
import { writeStoredBytes } from "../files/storage";
import {
  ACCOUNT_PHOTOS_DIR,
  ensureAccountPhotosFolder,
  resetAccountPhotosInitForTests,
} from "./account-photos";

let app: InProcessApp;
let backend: BackendFetch;
let memberTok = "";
let memberId = "";

beforeAll(async () => {
  resetAccountPhotosInitForTests();
  app = await bootInProcess();
  backend = app.backend;
  const prisma = getPrisma(loadConfig().DATABASE_URL);
  const member = await prisma.user.findUnique({
    where: { username: memberUsername },
    select: { id: true },
  });
  memberId = member?.id ?? "";
  memberTok =
    (await establishedLogin(backend, {
      username: memberUsername,
      password: memberPassword,
    })) ?? "";
});

async function uploadPhoto(
  token: string,
  bytes = "photo-bytes",
  userCuid?: string,
): Promise<Response> {
  const form = new FormData();
  form.append("file", new File([bytes], "face.png", { type: "image/png" }));
  if (userCuid !== undefined) form.append("userCuid", userCuid);
  return backend(
    new Request("http://127.0.0.1/account-photos", {
      method: "POST",
      headers: { cookie: cookieHeaderForToken(token) },
      body: form,
    }),
  );
}

async function getPhoto(cuid: string, token?: string): Promise<Response> {
  const headers: Record<string, string> = {};
  if (token) headers.cookie = cookieHeaderForToken(token);
  return backend(
    new Request(`http://127.0.0.1/account-photos/${cuid}`, {
      method: "GET",
      headers,
    }),
  );
}

// @relation(GSSC-BLLR-453, scope=range_start, role=Test)
test("GSSC-BLLR-453 account-photos directory exists on init", async () => {
  const folderId = await ensureAccountPhotosFolder();
  expect(folderId.length).toBeGreaterThan(0);
  const root = path.resolve(loadConfig().FILE_STORAGE_ROOT, ACCOUNT_PHOTOS_DIR);
  await access(root);
  const prisma = getPrisma(loadConfig().DATABASE_URL);
  const row = await prisma.storedFileEntry.findUnique({ where: { id: folderId } });
  expect(row?.name).toBe(ACCOUNT_PHOTOS_DIR);
  expect(row?.kind).toBe("folder");
});
// @relation(GSSC-BLLR-453, scope=range_end, role=Test)

// @relation(GSSC-BLLR-456, scope=range_start, role=Test)
test("GSSC-BLLR-456 authenticated upload stores by user cuid and returns that cuid", async () => {
  const response = await uploadPhoto(memberTok, "named-photo", memberId);
  expect(response.status).toBe(200);
  const body = (await response.json()) as { cuid: string; path: string };
  expect(body.cuid).toBe(memberId);
  expect(body.path).toBe(`${ACCOUNT_PHOTOS_DIR}/${memberId}`);
  await access(path.resolve(loadConfig().FILE_STORAGE_ROOT, body.path));
});
// @relation(GSSC-BLLR-456, scope=range_end, role=Test)

// @relation(GSSC-BLLR-458, scope=range_start, role=Test)
test("GSSC-BLLR-458 replacement for the same user cuid overwrites the photo and deletes the prior Account Photo entry", async () => {
  const first = await uploadPhoto(memberTok, "first-bytes", memberId);
  expect(first.status).toBe(200);
  const second = await uploadPhoto(memberTok, "second-bytes", memberId);
  expect(second.status).toBe(200);
  const overwritten = (await second.json()) as { cuid: string; path: string };
  expect(overwritten.cuid).toBe(memberId);
  const prisma = getPrisma(loadConfig().DATABASE_URL);
  const folderId = await ensureAccountPhotosFolder();
  const rows = await prisma.storedFileEntry.findMany({
    where: { name: memberId, parentId: folderId, kind: "file", deletedAt: null },
  });
  expect(rows.length).toBe(1);
  const overwrittenPhoto = await getPhoto(memberId, memberTok);
  expect(overwrittenPhoto.status).toBe(200);
  expect(await overwrittenPhoto.text()).toBe("second-bytes");

  const legacy = await prisma.storedFileEntry.create({
    data: {
      name: "legacy-face.png",
      kind: "file",
      parentId: folderId,
      storageKey: "pending",
      mimeType: "image/png",
      sizeBytes: 11,
      isPublic: false,
      readRoles: JSON.stringify(["member"]),
      writeRoles: JSON.stringify(["member"]),
    },
  });
  const legacyKey = legacy.id;
  await prisma.storedFileEntry.update({
    where: { id: legacy.id },
    data: { storageKey: legacyKey },
  });
  await writeStoredBytes(legacyKey, new TextEncoder().encode("legacy-bytes"));
  await prisma.user.update({
    where: { id: memberId },
    data: { accountPhoto: legacy.id, position: null },
  });

  const replacement = await uploadPhoto(memberTok, "replacement-bytes", memberId);
  expect(replacement.status).toBe(200);
  const stored = (await replacement.json()) as { cuid: string };
  expect(stored.cuid).toBe(memberId);

  const retired = await prisma.storedFileEntry.findUnique({ where: { id: legacy.id } });
  expect(retired?.deletedAt).not.toBeNull();
  const legacyPath = path.resolve(loadConfig().FILE_STORAGE_ROOT, legacyKey);
  expect(await Bun.file(legacyPath).exists()).toBe(false);

  const active = await prisma.storedFileEntry.findMany({
    where: { name: memberId, parentId: folderId, kind: "file", deletedAt: null },
  });
  expect(active.length).toBe(1);

  const userAfter = await prisma.user.findUnique({
    where: { id: memberId },
    select: { accountPhoto: true },
  });
  expect(userAfter?.accountPhoto).toBe(memberId);

  const got = await getPhoto(memberId, memberTok);
  expect(got.status).toBe(200);
  expect(await got.text()).toBe("replacement-bytes");
  expect((await getPhoto(legacy.id, memberTok)).status).toBe(404);
});
// @relation(GSSC-BLLR-458, scope=range_end, role=Test)

// @relation(GSSC-BLLR-454, scope=range_start, role=Test)
test("GSSC-BLLR-454 GET account photo with valid token succeeds", async () => {
  const prisma = getPrisma(loadConfig().DATABASE_URL);
  await prisma.user.update({
    where: { id: memberId },
    data: { position: null },
  });
  const uploaded = await uploadPhoto(memberTok, "token-photo", memberId);
  expect(uploaded.status).toBe(200);
  const response = await getPhoto(memberId, memberTok);
  expect(response.status).toBe(200);
  expect(await response.text()).toBe("token-photo");
});
// @relation(GSSC-BLLR-454, scope=range_end, role=Test)

// @relation(GSSC-BLLR-455, scope=range_start, role=Test)
test("GSSC-BLLR-455 GET account photo without token depends on owner position", async () => {
  await uploadPhoto(memberTok, "leader-photo", memberId);
  const prisma = getPrisma(loadConfig().DATABASE_URL);
  await prisma.user.update({
    where: { id: memberId },
    data: { accountPhoto: memberId, position: "President" },
  });
  const leaderGet = await getPhoto(memberId);
  expect(leaderGet.status).toBe(200);
  expect(await leaderGet.text()).toBe("leader-photo");

  await prisma.user.update({
    where: { id: memberId },
    data: { deletedAt: new Date() },
  });
  expect((await getPhoto(memberId)).status).toBe(403);

  await prisma.user.update({
    where: { id: memberId },
    data: { deletedAt: null },
  });
  expect((await getPhoto(memberId)).status).toBe(200);

  await prisma.user.update({
    where: { id: memberId },
    data: { position: null },
  });
  expect((await getPhoto(memberId)).status).toBe(403);
});
// @relation(GSSC-BLLR-455, scope=range_end, role=Test)

// @relation(GSSC-BLLR-457, scope=range_start, role=Test)
test("GSSC-BLLR-457 users API projects and persists accountPhoto", async () => {
  await uploadPhoto(memberTok, "saved-photo", memberId);
  const post = await backend(
    new Request(`http://127.0.0.1/users/${memberId}`, {
      method: "POST",
      headers: {
        cookie: cookieHeaderForToken(memberTok),
        "content-type": "application/json",
      },
      body: JSON.stringify({ accountPhoto: memberId }),
    }),
  );
  expect(post.status).toBe(204);
  const get = await backend(
    new Request(`http://127.0.0.1/users/${memberId}`, {
      method: "GET",
      headers: { cookie: cookieHeaderForToken(memberTok) },
    }),
  );
  expect(get.status).toBe(200);
  const body = (await get.json()) as { accountPhoto?: string | null };
  expect(body.accountPhoto).toBe(memberId);
});
// @relation(GSSC-BLLR-457, scope=range_end, role=Test)

// @relation(GSSC-BLLR-520, scope=range_start, role=Test)
test("GSSC-BLLR-520 Account Photo Upload Soft-Deleted User", async () => {
  const prisma = getPrisma(loadConfig().DATABASE_URL);
  const stamp = `photo-soft-${Date.now()}`;
  const password = "soft-photo-secret";
  const target = await prisma.user.create({
    data: {
      username: `${stamp}-target`,
      primaryEmail: `${stamp}-target@example.com`,
      passwordHash: await Bun.password.hash(password, "argon2id"),
      accountPhoto: "kept-photo",
      deletedAt: new Date(),
    },
  });
  const moderator = await prisma.user.create({
    data: {
      username: `${stamp}-mod`,
      primaryEmail: `${stamp}-mod@example.com`,
      passwordHash: await Bun.password.hash(password, "argon2id"),
      isAdmin: false,
      isUserMod: true,
    },
  });
  const modTok = await establishedLogin(backend, {
    username: moderator.username,
    password,
  });
  expect(modTok).not.toBeNull();

  const refused = await uploadPhoto(modTok!, "replacement", target.id);
  expect(refused.status).toBe(404);
  const afterRefuse = await prisma.user.findUnique({
    where: { id: target.id },
    select: { accountPhoto: true },
  });
  expect(afterRefuse?.accountPhoto).toBe("kept-photo");
  const folderId = await ensureAccountPhotosFolder();
  const stored = await prisma.storedFileEntry.findFirst({
    where: { name: target.id, parentId: folderId, kind: "file", deletedAt: null },
  });
  expect(stored).toBeNull();

  const allowed = await uploadPhoto(memberTok, "admin-bytes", target.id);
  expect(allowed.status).toBe(200);
  const afterAdmin = await prisma.user.findUnique({
    where: { id: target.id },
    select: { accountPhoto: true },
  });
  expect(afterAdmin?.accountPhoto).toBe(target.id);
});
// @relation(GSSC-BLLR-520, scope=range_end, role=Test)
