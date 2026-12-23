CREATE UNIQUE INDEX "assets_item_serial_key"
  ON "assets" ("item_id", "serial")
  WHERE "serial" IS NOT NULL;
