import { beforeAll, expect, test } from "bun:test";

import { loadConfig } from "../config";
import { getPrisma } from "../db";
import { bootInProcess, type BackendFetch } from "../test-harness";
import { saveFeaturedPhoto } from "./featured-photos";

let backend: BackendFetch;

beforeAll(async () => {
  backend = (await bootInProcess()).backend;
});

async function getList(): Promise<Response> {
  return backend(new Request("http://127.0.0.1/featured-photos"));
}

// @relation(GSSC-BLLR-523, scope=range_start, role=Test)
test("GSSC-BLLR-523 Featured Photo Storage", async () => {
  const first = await saveFeaturedPhoto({
    image: new TextEncoder().encode("one"),
    designated: true,
  });
  const second = await saveFeaturedPhoto({
    image: new TextEncoder().encode("two"),
    description: "North gate",
    designated: true,
  });
  const prisma = getPrisma(loadConfig().DATABASE_URL);
  const rows = await prisma.featuredPhoto.findMany({
    where: { id: { in: [first.id, second.id] } },
  });
  expect(rows).toHaveLength(2);
  const designated = rows.filter((row) => row.designated);
  expect(designated).toHaveLength(1);
  expect(designated[0]?.id).toBe(second.id);
  expect(rows.find((row) => row.id === first.id)?.description).toBeNull();
  expect(rows.find((row) => row.id === second.id)?.description).toBe("North gate");
  expect(new TextDecoder().decode(rows.find((row) => row.id === second.id)?.image)).toBe("two");
});
// @relation(GSSC-BLLR-523, scope=range_end, role=Test)

// @relation(GSSC-BLLR-522, scope=range_start, role=Test)
test("GSSC-BLLR-522 Public Featured Photos List", async () => {
  const plain = await saveFeaturedPhoto({
    image: new TextEncoder().encode("plain-bytes"),
  });
  const described = await saveFeaturedPhoto({
    image: new TextEncoder().encode("described-bytes"),
    description: "Clubhouse",
    designated: true,
  });

  const listed = await getList();
  expect(listed.status).toBe(200);
  const body = (await listed.json()) as Array<{
    id: string;
    description: string | null;
    featured: boolean;
    image: string;
  }>;
  const ours = body.filter((row) => row.id === plain.id || row.id === described.id);
  expect(ours).toHaveLength(2);
  expect(ours.filter((row) => row.featured)).toHaveLength(1);
  expect(ours.find((row) => row.featured)?.id).toBe(described.id);
  expect(ours.find((row) => row.id === plain.id)?.description).toBeNull();
  expect(ours.find((row) => row.id === described.id)?.description).toBe("Clubhouse");

  const image = await backend(
    new Request(`http://127.0.0.1${ours.find((row) => row.id === described.id)?.image}`),
  );
  expect(image.status).toBe(200);
  expect(await image.text()).toBe("described-bytes");

  expect(body.filter((row) => row.featured)).toHaveLength(1);
});
// @relation(GSSC-BLLR-522, scope=range_end, role=Test)
