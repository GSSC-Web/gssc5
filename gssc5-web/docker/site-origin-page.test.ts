import { expect, test } from "bun:test";
import { hasPageOrigin, injectSiteOrigins, pageOrigins } from "./site-origin-page";

const page = "<!doctype html><html><head><title>Public</title></head><body><gssc-root></gssc-root></body></html>";

test("leaves the page unchanged when no origin is configured", () => {
  const origins = pageOrigins({});
  expect(hasPageOrigin(origins)).toBe(false);
  expect(injectSiteOrigins(page, origins)).toBe(page);
});

test("publishes the running container backend origin on the page", () => {
  const origins = pageOrigins({
    BACKEND_ORIGIN: " http://backend.dev.stanislausgenealogy.org/ ",
  });
  expect(hasPageOrigin(origins)).toBe(true);
  const html = injectSiteOrigins(page, origins);
  expect(html).toContain("<title>Public</title>");
  expect(html).toContain("<gssc-root>");
  expect(html).toContain(
    '<script>window.__GSSC_SITE_ORIGINS__={"backend":"http://backend.dev.stanislausgenealogy.org/"}</script>',
  );
  expect(html.indexOf("__GSSC_SITE_ORIGINS__")).toBeLessThan(html.indexOf("<title>"));
});
