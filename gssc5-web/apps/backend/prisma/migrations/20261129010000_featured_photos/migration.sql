-- Featured photos (GSSC5-75): image bytes, optional description, at most one designation.
CREATE TABLE "featured_photos" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "description" TEXT,
    "image" BLOB NOT NULL,
    "designated" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
