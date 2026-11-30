import { Elysia, t } from "elysia";

import { loadConfig } from "../config";
import { getPrisma } from "../db";

const FeaturedPhotoListItem = t.Object({
  id: t.String(),
  description: t.Union([t.String(), t.Null()]),
  featured: t.Boolean(),
  image: t.String(),
});

function runtimePrisma() {
  return getPrisma(loadConfig().DATABASE_URL);
}

/** Prisma and Response both want a Uint8Array backed by a fresh ArrayBuffer. */
function imageBytes(input: Uint8Array): Uint8Array<ArrayBuffer> {
  const copy = new Uint8Array(input.byteLength);
  copy.set(input);
  return copy;
}

// @relation(GSSC-BLLR-523, scope=range_start, role=Implementation)
/** Store image bytes and an optional description. At most one photo stays designated. */
export async function saveFeaturedPhoto(input: {
  image: Uint8Array;
  description?: string | null;
  designated?: boolean;
}): Promise<{ id: string }> {
  const prisma = runtimePrisma();
  const designated = input.designated === true;
  const description =
    input.description === undefined || input.description === null ? null : input.description;
  return prisma.$transaction(async (tx) => {
    if (designated) {
      await tx.featuredPhoto.updateMany({
        where: { designated: true },
        data: { designated: false },
      });
    }
    const row = await tx.featuredPhoto.create({
      data: {
        image: imageBytes(input.image),
        description,
        designated,
      },
      select: { id: true },
    });
    return { id: row.id };
  });
}
// @relation(GSSC-BLLR-523, scope=range_end, role=Implementation)

// @relation(GSSC-BLLR-522, scope=range_start, role=Implementation)
/** Public list. When any photo is stored, exactly one entry is the featured photo. */
export async function listFeaturedPhotos(): Promise<
  Array<{ id: string; description: string | null; featured: boolean; image: string }>
> {
  const rows = await runtimePrisma().featuredPhoto.findMany({
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
  const designated = rows.find((row) => row.designated) ?? rows[0];
  return rows.map((row) => ({
    id: row.id,
    description: row.description,
    featured: designated !== undefined && row.id === designated.id,
    image: `/featured-photos/${row.id}`,
  }));
}

/** Image bytes for a listed photo, or null when that photo is not stored. */
export async function readFeaturedPhotoImage(id: string): Promise<Uint8Array | null> {
  const row = await runtimePrisma().featuredPhoto.findUnique({
    where: { id },
    select: { image: true },
  });
  if (row === null) return null;
  return row.image;
}
// @relation(GSSC-BLLR-522, scope=range_end, role=Implementation)

export const featuredPhotos = new Elysia({ prefix: "/featured-photos" })
  .get(
    "/",
    async () => listFeaturedPhotos(),
    {
      response: {
        200: t.Array(FeaturedPhotoListItem),
      },
    },
  )
  .get("/:id", async ({ params, status }) => {
    const image = await readFeaturedPhotoImage(params.id);
    if (image === null) return status(404, "Not Found" as const);
    return new Response(imageBytes(image), {
      headers: { "content-type": "application/octet-stream" },
    });
  });
