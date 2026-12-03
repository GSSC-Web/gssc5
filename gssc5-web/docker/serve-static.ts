import path from "node:path";
import { hasPageOrigin, injectSiteOrigins, pageOrigins } from "./site-origin-page";

const root = path.resolve(process.env.STATIC_ROOT ?? "/srv/site");
const port = Number(process.env.PORT ?? "80");
const origins = pageOrigins(process.env);

Bun.serve({
  hostname: "0.0.0.0",
  port,
  async fetch(request) {
    const url = new URL(request.url);
    let relative = decodeURIComponent(url.pathname);
    if (relative.endsWith("/")) relative += "index.html";
    const filePath = safePath(relative);
    if (filePath != null) {
      const file = Bun.file(filePath);
      if (await file.exists()) return await serveFile(filePath, file);
    }
    const indexPath = path.join(root, "index.html");
    return await serveFile(indexPath, Bun.file(indexPath));
  },
});

async function serveFile(filePath: string, file: ReturnType<typeof Bun.file>): Promise<Response> {
  const publish = filePath.endsWith(`${path.sep}index.html`) && hasPageOrigin(origins);
  if (!publish || !(await file.exists())) return new Response(file);
  return new Response(injectSiteOrigins(await file.text(), origins), {
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

function safePath(pathname: string): string | null {
  const relative = pathname.replace(/^\/+/, "");
  if (relative.split("/").includes("..")) return null;
  const resolved = path.resolve(root, relative);
  if (resolved !== root && !resolved.startsWith(root + path.sep)) return null;
  return resolved;
}
