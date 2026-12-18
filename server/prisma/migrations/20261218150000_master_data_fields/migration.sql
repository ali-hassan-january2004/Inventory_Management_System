ALTER TABLE "categories"
  ADD COLUMN "is_active" BOOLEAN NOT NULL DEFAULT TRUE;

ALTER TABLE "items"
  ADD COLUMN "photo_public_id" VARCHAR(255),
  ADD COLUMN "photo_format" VARCHAR(16);
