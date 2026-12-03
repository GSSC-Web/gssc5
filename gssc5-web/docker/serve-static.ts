import path from "node:path";

const root = path.resolve(process.env.STATIC_ROOT ?? "/srv/site");
const port = Number(process.env.PORT ?? "80");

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
      if (await file.exists()) return new Response(file);
    }
    return new Response(Bun.file(path.join(root, "index.html")));
  },
});

function safePath(pathname: string): string | null {
  const relative = pathname.replace(/^\/+/, "");
  if (relative.split("/").includes("..")) return null;
  const resolved = path.resolve(root, relative);
  if (resolved !== root && !resolved.startsWith(root + path.sep)) return null;
  return resolved;
}
