import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, expect, test } from "bun:test";

import { ConfigError, loadConfig } from "./config";
import { temporaryEnv } from "./test-harness";

const temps: string[] = [];

afterEach(() => {
  for (const dir of temps.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function writeEnv(contents: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), "gssc-env-"));
  temps.push(dir);
  const file = path.join(dir, ".env");
  writeFileSync(file, contents);
  return file;
}

const missingEnvFile = path.join(tmpdir(), "gssc-missing-env", ".env");

test("defaults fill a missing or blank configuration", () => {
  const envFile = writeEnv(`
# comment
export PORT=
NODE_ENV=""
DATABASE_URL=''
`);
  expect(loadConfig({ envFile, processEnv: {} })).toEqual({
    PORT: 3000,
    NODE_ENV: "development",
    DATABASE_URL: "file:./data/dev.db",
    LOGIN_TOKEN_LIFETIME_DAYS: 7,
    ADMIN_USERNAME: "admin",
    ADMIN_PASSWORD: "1234",
    ADMIN_EMAIL: "",
    ADMIN_ENABLED: false,
    PASSWORD_HISTORY_COUNT: 3,
    PASSWORD_MIN_LENGTH: 8,
    PASSWORD_RECOVERY_LIFETIME_DAYS: 1,
    SMTP_HOST: "",
    SMTP_PORT: 587,
    SMTP_USER: "",
    SMTP_PASSWORD: "",
    SMTP_FROM: "",
    FILE_STORAGE_ROOT: "./data/files",
    PUBLIC_ORIGIN: "http://localhost:4200",
    MEMBERS_ORIGIN: "http://localhost:4201",
    BACKEND_ORIGIN: "http://localhost:3000",
    EDITOR_MUTEX_KEEPALIVE_MS: 30_000,
  });
  expect(loadConfig({ envFile: missingEnvFile, processEnv: {} })).toEqual({
    PORT: 3000,
    NODE_ENV: "development",
    DATABASE_URL: "file:./data/dev.db",
    LOGIN_TOKEN_LIFETIME_DAYS: 7,
    ADMIN_USERNAME: "admin",
    ADMIN_PASSWORD: "1234",
    ADMIN_EMAIL: "",
    ADMIN_ENABLED: false,
    PASSWORD_HISTORY_COUNT: 3,
    PASSWORD_MIN_LENGTH: 8,
    PASSWORD_RECOVERY_LIFETIME_DAYS: 1,
    SMTP_HOST: "",
    SMTP_PORT: 587,
    SMTP_USER: "",
    SMTP_PASSWORD: "",
    SMTP_FROM: "",
    FILE_STORAGE_ROOT: "./data/files",
    PUBLIC_ORIGIN: "http://localhost:4200",
    MEMBERS_ORIGIN: "http://localhost:4201",
    BACKEND_ORIGIN: "http://localhost:3000",
    EDITOR_MUTEX_KEEPALIVE_MS: 30_000,
  });
});

test("site origins default when blank and keep a named origin without a trailing slash", () => {
  const envFile = writeEnv(`
PUBLIC_ORIGIN=http://public.internal:8080/
MEMBERS_ORIGIN=
BACKEND_ORIGIN=
`);
  expect(loadConfig({ envFile, processEnv: { BACKEND_ORIGIN: "  " } })).toMatchObject({
    PUBLIC_ORIGIN: "http://public.internal:8080",
    MEMBERS_ORIGIN: "http://localhost:4201",
    BACKEND_ORIGIN: "http://localhost:3000",
  });
  expect(
    loadConfig({
      envFile: missingEnvFile,
      processEnv: { MEMBERS_ORIGIN: "http://members.internal:4201/" },
    }).MEMBERS_ORIGIN,
  ).toBe("http://members.internal:4201");
});

test("a shell value overrides the env file", () => {
  const envFile = writeEnv("PORT=1234\nDATABASE_URL=file:./data/from-file.db\n");
  const config = loadConfig({
    envFile,
    processEnv: { PORT: "4000" },
  });
  expect(config.PORT).toBe(4000);
  expect(config.DATABASE_URL).toBe("file:./data/from-file.db");
});

test("admin email defaults to empty and keeps a non-email value", () => {
  const blank = loadConfig({
    envFile: missingEnvFile,
    processEnv: { ADMIN_EMAIL: "   " },
  });
  expect(blank.ADMIN_EMAIL).toBe("");
  const provided = loadConfig({
    envFile: missingEnvFile,
    processEnv: { ADMIN_EMAIL: " not-an-email " },
  });
  expect(provided.ADMIN_EMAIL).toBe("not-an-email");
});

test("an empty admin username is rejected", () => {
  expect(() =>
    loadConfig({
      envFile: missingEnvFile,
      processEnv: { ADMIN_USERNAME: "   " },
    }),
  ).toThrow(ConfigError);
});

test("a non-numeric PORT names that field", () => {
  expect(() =>
    loadConfig({
      envFile: missingEnvFile,
      processEnv: { PORT: "nope" },
    }),
  ).toThrow(ConfigError);
  try {
    loadConfig({
      envFile: missingEnvFile,
      processEnv: { PORT: "nope" },
    });
  } catch (error) {
    expect(error).toBeInstanceOf(ConfigError);
    expect((error as Error).message).toContain("PORT");
  }
});

// @relation(GSSC-BLLR-20, scope=range_start, role=Test)
test("GSSC-BLLR-20 Admin Username", async () => {
  const configured = await temporaryEnv("ADMIN_USERNAME=file-admin\n");
  try {
    expect(loadConfig({ envFile: configured.file, processEnv: {} }).ADMIN_USERNAME).toBe("file-admin");
  } finally {
    await configured.remove();
  }

  const omitted = await temporaryEnv("");
  try {
    expect(loadConfig({ envFile: omitted.file, processEnv: {} }).ADMIN_USERNAME).toBe("admin");
  } finally {
    await omitted.remove();
  }
});
// @relation(GSSC-BLLR-20, scope=range_end, role=Test)

// @relation(GSSC-BLLR-21, scope=range_start, role=Test)
test("GSSC-BLLR-21 Admin Password", async () => {
  const configured = await temporaryEnv("ADMIN_PASSWORD=file-secret\n");
  try {
    expect(loadConfig({ envFile: configured.file, processEnv: {} }).ADMIN_PASSWORD).toBe("file-secret");
  } finally {
    await configured.remove();
  }

  const omitted = await temporaryEnv("");
  try {
    expect(loadConfig({ envFile: omitted.file, processEnv: {} }).ADMIN_PASSWORD).toBe("1234");
  } finally {
    await omitted.remove();
  }
});
// @relation(GSSC-BLLR-21, scope=range_end, role=Test)

// @relation(GSSC-BLLR-22, scope=range_start, role=Test)
test("GSSC-BLLR-22 Admin Account Enabled", async () => {
  const enabled = await temporaryEnv("ADMIN_ENABLED=true\n");
  try {
    expect(loadConfig({ envFile: enabled.file, processEnv: {} }).ADMIN_ENABLED).toBe(true);
  } finally {
    await enabled.remove();
  }

  const disabled = await temporaryEnv("ADMIN_ENABLED=false\n");
  try {
    expect(loadConfig({ envFile: disabled.file, processEnv: {} }).ADMIN_ENABLED).toBe(false);
  } finally {
    await disabled.remove();
  }

  const omitted = await temporaryEnv("");
  try {
    expect(loadConfig({ envFile: omitted.file, processEnv: {} }).ADMIN_ENABLED).toBe(false);
  } finally {
    await omitted.remove();
  }
});
// @relation(GSSC-BLLR-22, scope=range_end, role=Test)

// @relation(GSSC-BLLR-365, scope=range_start, role=Test)
test("GSSC-BLLR-365 File Storage Root Configuration", async () => {
  expect(
    loadConfig({ envFile: missingEnvFile, processEnv: {} }).FILE_STORAGE_ROOT,
  ).toBe("./data/files");
  const configured = await temporaryEnv("FILE_STORAGE_ROOT=/tmp/gssc-files\n");
  try {
    expect(loadConfig({ envFile: configured.file, processEnv: {} }).FILE_STORAGE_ROOT).toBe(
      "/tmp/gssc-files",
    );
  } finally {
    await configured.remove();
  }
});
// @relation(GSSC-BLLR-365, scope=range_end, role=Test)
