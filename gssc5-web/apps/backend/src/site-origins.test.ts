import { expect, test } from "bun:test";

import { browserOrigins, loginCookieDomain } from "./site-origins";

// @relation(GSSC-BLLR-524, scope=range_start, role=Test)
test("GSSC-BLLR-524 credentialed browser origins", () => {
  const origins = browserOrigins({
    PUBLIC_ORIGIN: "http://public.internal:8080/",
    MEMBERS_ORIGIN: "http://members.internal:8081",
  });
  expect(origins).toContain("http://localhost:4200");
  expect(origins).toContain("http://localhost:4201");
  expect(origins).toContain("http://127.0.0.1:4200");
  expect(origins).toContain("http://127.0.0.1:4201");
  expect(origins).toContain("http://public.internal:8080");
  expect(origins).toContain("https://public.internal:8080");
  expect(origins).toContain("http://members.internal:8081");
  expect(origins).toContain("https://members.internal:8081");
  expect(origins).not.toContain("http://public.internal:8080/");
  expect(origins).not.toContain("https://localhost:4200");
  expect(origins).not.toContain("https://127.0.0.1:4201");

  const deployed = browserOrigins({
    PUBLIC_ORIGIN: "http://public-dev.stanislausgenealogy.org",
    MEMBERS_ORIGIN: "http://member-dev.stanislausgenealogy.org",
  });
  expect(deployed).toContain("http://public-dev.stanislausgenealogy.org");
  expect(deployed).toContain("https://public-dev.stanislausgenealogy.org");
  expect(deployed).toContain("https://member-dev.stanislausgenealogy.org");
});
// @relation(GSSC-BLLR-524, scope=range_end, role=Test)

// @relation(GSSC-BLLR-525, scope=range_start, role=Test)
test("GSSC-BLLR-525 login cookie stays on the host that set it", () => {
  expect(
    loginCookieDomain({
      PUBLIC_ORIGIN: "http://public.internal",
      MEMBERS_ORIGIN: "http://members.internal",
      BACKEND_ORIGIN: "http://backend.internal",
    }),
  ).toBeUndefined();
  expect(
    loginCookieDomain({
      PUBLIC_ORIGIN: "http://localhost:4200",
      MEMBERS_ORIGIN: "http://localhost:4201",
      BACKEND_ORIGIN: "http://localhost:3000",
    }),
  ).toBeUndefined();
  expect(
    loginCookieDomain({
      PUBLIC_ORIGIN: "not a url",
      MEMBERS_ORIGIN: "http://localhost:4201",
      BACKEND_ORIGIN: "http://localhost:3000",
    }),
  ).toBeUndefined();
});
// @relation(GSSC-BLLR-525, scope=range_end, role=Test)
