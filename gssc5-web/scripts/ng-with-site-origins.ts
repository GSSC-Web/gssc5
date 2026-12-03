import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const appDir = process.cwd();
const webRoot = path.resolve(appDir, "../..");
const fileEnv = {
  ...readEnvFile(path.join(webRoot, ".env")),
  ...readEnvFile(path.join(appDir, ".env")),
};

const ngArgs = process.argv.slice(2);
const defines =
  ngArgs[0] === "test"
    ? []
    : (["PUBLIC", "MEMBERS", "BACKEND"] as const).map((slot) => {
        const value = pickedOrigin(`${slot}_ORIGIN`);
        return `--define=GSSC_${slot}_ORIGIN=${JSON.stringify(value)}`;
      });

const nodeBin = process.env.GSSC_NODE_BIN?.trim();
const child = nodeBin
  ? spawnSync(
      nodeBin,
      [createRequire(path.join(appDir, "package.json")).resolve("@angular/cli/bin/ng.js"), ...ngArgs, ...defines],
      { cwd: appDir, stdio: "inherit", env: process.env },
    )
  : spawnSync("bunx", ["ng", ...ngArgs, ...defines], {
      cwd: appDir,
      stdio: "inherit",
      env: process.env,
    });
process.exit(child.status ?? 1);

function pickedOrigin(name: string): string {
  const fromShell = process.env[name];
  const raw = fromShell !== undefined && fromShell.trim() !== "" ? fromShell : fileEnv[name];
  return (raw ?? "").trim().replace(/\/+$/, "");
}

function readEnvFile(file: string): Record<string, string> {
  if (!existsSync(file)) return {};
  const values: Record<string, string> = {};
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed === "" || trimmed.startsWith("#")) continue;
    const body = trimmed.startsWith("export ") ? trimmed.slice("export ".length).trim() : trimmed;
    const separator = body.indexOf("=");
    if (separator === -1) continue;
    const key = body.slice(0, separator).trim();
    let value = body.slice(separator + 1).trim();
    if (
      value.length >= 2 &&
      ((value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'")))
    ) {
      value = value.slice(1, -1);
    }
    values[key] = value;
  }
  return values;
}
