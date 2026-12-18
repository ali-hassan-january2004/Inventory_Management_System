-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "PersonType" AS ENUM ('EMPLOYEE', 'INTERN', 'CONTRACTOR', 'SUPPORT');

-- CreateEnum
CREATE TYPE "PersonStatus" AS ENUM ('ACTIVE', 'INACTIVE');

-- CreateEnum
CREATE TYPE "UserStatus" AS ENUM ('ACTIVE', 'DISABLED');

-- CreateEnum
CREATE TYPE "LocationType" AS ENUM ('FLOOR', 'ROOM', 'STORE');

-- CreateEnum
CREATE TYPE "TrackingType" AS ENUM ('ASSET', 'QUANTITY');

-- CreateEnum
CREATE TYPE "AssetStatus" AS ENUM ('IN_STOCK', 'ASSIGNED', 'UNDER_REPAIR', 'LOST', 'RETIRED', 'DISPOSED');

-- CreateEnum
CREATE TYPE "StockMovementType" AS ENUM ('OPENING', 'RECEIPT', 'ISSUE', 'RETURN', 'ADJUSTMENT', 'WRITE_OFF');

-- CreateTable
CREATE TABLE "roles" (
    "id" UUID NOT NULL,
    "code" VARCHAR(8) NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "description" VARCHAR(500),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "roles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_roles" (
    "user_id" UUID NOT NULL,
    "role_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_roles_pkey" PRIMARY KEY ("user_id","role_id")
);

-- CreateTable
CREATE TABLE "departments" (
    "id" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "head_person_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "departments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "people" (
    "id" UUID NOT NULL,
    "employee_code" VARCHAR(64) NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "department_id" UUID,
    "designation" VARCHAR(120),
    "type" "PersonType" NOT NULL DEFAULT 'EMPLOYEE',
    "status" "PersonStatus" NOT NULL DEFAULT 'ACTIVE',
    "join_date" DATE,
    "end_date" DATE,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "people_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "person_id" UUID NOT NULL,
    "email" VARCHAR(320) NOT NULL,
    "password_hash" VARCHAR(255) NOT NULL,
    "status" "UserStatus" NOT NULL DEFAULT 'ACTIVE',
    "must_change_password" BOOLEAN NOT NULL DEFAULT true,
    "failed_attempts" INTEGER NOT NULL DEFAULT 0,
    "locked_until" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "locations" (
    "id" UUID NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "type" "LocationType" NOT NULL,
    "parent_id" UUID,
    "department_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "locations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "categories" (
    "id" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "code" VARCHAR(64) NOT NULL,
    "tracking_type" "TrackingType" NOT NULL,
    "returnable" BOOLEAN NOT NULL DEFAULT false,
    "has_storage" BOOLEAN NOT NULL DEFAULT false,
    "owner_role_id" UUID NOT NULL,
    "depreciation_years" INTEGER,
    "custom_fields" JSONB NOT NULL DEFAULT '[]',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "items" (
    "id" UUID NOT NULL,
    "category_id" UUID NOT NULL,
    "name" VARCHAR(180) NOT NULL,
    "brand" VARCHAR(120),
    "model" VARCHAR(120),
    "unit" VARCHAR(40) NOT NULL DEFAULT 'each',
    "reorder_level" INTEGER NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assets" (
    "id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "tag" VARCHAR(64) NOT NULL,
    "serial" VARCHAR(160),
    "status" "AssetStatus" NOT NULL DEFAULT 'IN_STOCK',
    "condition" VARCHAR(80),
    "location_id" UUID,
    "cost" DECIMAL(14,2),
    "purchase_date" DATE,
    "warranty_end" DATE,
    "wiped_at" TIMESTAMPTZ(3),
    "attributes" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "assets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_locks" (
    "id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "location_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "stock_locks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_movements" (
    "id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "location_id" UUID NOT NULL,
    "type" "StockMovementType" NOT NULL,
    "quantity" INTEGER NOT NULL,
    "reason" VARCHAR(500),
    "reference_type" VARCHAR(80),
    "reference_id" UUID,
    "actor_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_movements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "allocations" (
    "id" UUID NOT NULL,
    "asset_id" UUID,
    "item_id" UUID,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "person_id" UUID,
    "department_id" UUID,
    "location_id" UUID,
    "issued_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "issued_by" UUID,
    "acknowledged_at" TIMESTAMPTZ(3),
    "due_at" TIMESTAMPTZ(3),
    "returned_at" TIMESTAMPTZ(3),
    "returned_quantity" INTEGER NOT NULL DEFAULT 0,
    "return_condition" VARCHAR(80),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "allocations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "asset_tag_registry" (
    "tag" VARCHAR(64) NOT NULL,
    "registered_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "asset_tag_registry_pkey" PRIMARY KEY ("tag")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" UUID NOT NULL,
    "actor_id" UUID,
    "action" VARCHAR(100) NOT NULL,
    "entity" VARCHAR(100) NOT NULL,
    "entity_id" UUID NOT NULL,
    "before" JSONB,
    "after" JSONB,
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "roles_code_key" ON "roles"("code");

-- CreateIndex
CREATE UNIQUE INDEX "roles_name_key" ON "roles"("name");

-- CreateIndex
CREATE INDEX "user_roles_role_id_idx" ON "user_roles"("role_id");

-- CreateIndex
CREATE UNIQUE INDEX "departments_name_key" ON "departments"("name");

-- CreateIndex
CREATE UNIQUE INDEX "people_employee_code_key" ON "people"("employee_code");

-- CreateIndex
CREATE INDEX "people_department_id_idx" ON "people"("department_id");

-- CreateIndex
CREATE INDEX "people_status_idx" ON "people"("status");

-- CreateIndex
CREATE UNIQUE INDEX "users_person_id_key" ON "users"("person_id");

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE INDEX "locations_parent_id_idx" ON "locations"("parent_id");

-- CreateIndex
CREATE INDEX "locations_department_id_idx" ON "locations"("department_id");

-- CreateIndex
CREATE UNIQUE INDEX "categories_code_key" ON "categories"("code");

-- CreateIndex
CREATE INDEX "categories_name_idx" ON "categories"("name");

-- CreateIndex
CREATE INDEX "items_category_id_idx" ON "items"("category_id");

-- CreateIndex
CREATE INDEX "items_name_idx" ON "items"("name");

-- CreateIndex
CREATE INDEX "items_is_active_idx" ON "items"("is_active");

-- CreateIndex
CREATE UNIQUE INDEX "assets_tag_key" ON "assets"("tag");

-- CreateIndex
CREATE INDEX "assets_serial_idx" ON "assets"("serial");

-- CreateIndex
CREATE INDEX "assets_status_idx" ON "assets"("status");

-- CreateIndex
CREATE INDEX "assets_item_id_idx" ON "assets"("item_id");

-- CreateIndex
CREATE INDEX "assets_location_id_idx" ON "assets"("location_id");

-- CreateIndex
CREATE UNIQUE INDEX "stock_locks_item_id_location_id_key" ON "stock_locks"("item_id", "location_id");

-- CreateIndex
CREATE INDEX "stock_movements_item_id_location_id_created_at_idx" ON "stock_movements"("item_id", "location_id", "created_at");

-- CreateIndex
CREATE INDEX "stock_movements_location_id_idx" ON "stock_movements"("location_id");

-- CreateIndex
CREATE INDEX "stock_movements_actor_id_idx" ON "stock_movements"("actor_id");

-- CreateIndex
CREATE INDEX "allocations_person_id_idx" ON "allocations"("person_id");

-- CreateIndex
CREATE INDEX "allocations_department_id_idx" ON "allocations"("department_id");

-- CreateIndex
CREATE INDEX "allocations_item_id_idx" ON "allocations"("item_id");

-- CreateIndex
CREATE INDEX "allocations_location_id_idx" ON "allocations"("location_id");

-- CreateIndex
CREATE INDEX "allocations_returned_at_idx" ON "allocations"("returned_at");

-- CreateIndex
CREATE UNIQUE INDEX "allocations_one_active_per_asset" ON "allocations"("asset_id") WHERE ("returned_at" IS NULL AND "asset_id" IS NOT NULL);

-- CreateIndex
CREATE INDEX "audit_logs_actor_id_at_idx" ON "audit_logs"("actor_id", "at");

-- CreateIndex
CREATE INDEX "audit_logs_entity_entity_id_at_idx" ON "audit_logs"("entity", "entity_id", "at");

-- Keep allocation targets, holders, and quantities valid even for direct SQL writes.
ALTER TABLE "allocations"
  ADD CONSTRAINT "allocations_exactly_one_target_check"
  CHECK (num_nonnulls("asset_id", "item_id") = 1),
  ADD CONSTRAINT "allocations_exactly_one_holder_check"
  CHECK (num_nonnulls("person_id", "department_id") = 1),
  ADD CONSTRAINT "allocations_positive_quantity_check"
  CHECK ("quantity" > 0),
  ADD CONSTRAINT "allocations_asset_quantity_check"
  CHECK ("asset_id" IS NULL OR "quantity" = 1),
  ADD CONSTRAINT "allocations_returned_quantity_check"
  CHECK ("returned_quantity" >= 0 AND "returned_quantity" <= "quantity");

ALTER TABLE "stock_movements"
  ADD CONSTRAINT "stock_movements_nonzero_quantity_check"
  CHECK ("quantity" <> 0),
  ADD CONSTRAINT "stock_movements_quantity_sign_check"
  CHECK (
    ("type" IN ('OPENING', 'RECEIPT', 'RETURN') AND "quantity" > 0)
    OR ("type" IN ('ISSUE', 'WRITE_OFF') AND "quantity" < 0)
    OR "type" = 'ADJUSTMENT'
  ),
  ADD CONSTRAINT "stock_movements_reason_required_check"
  CHECK (
    "type" NOT IN ('ADJUSTMENT', 'WRITE_OFF')
    OR length(trim(coalesce("reason", ''))) > 0
  );

ALTER TABLE "items"
  ADD CONSTRAINT "items_reorder_level_nonnegative_check"
  CHECK ("reorder_level" >= 0);

ALTER TABLE "assets"
  ADD CONSTRAINT "assets_cost_nonnegative_check"
  CHECK ("cost" IS NULL OR "cost" >= 0);

ALTER TABLE "users"
  ADD CONSTRAINT "users_failed_attempts_nonnegative_check"
  CHECK ("failed_attempts" >= 0);

-- Preserve every tag ever issued, even when an asset row is removed.
CREATE FUNCTION "register_asset_tag"() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'INSERT' OR NEW."tag" IS DISTINCT FROM OLD."tag" THEN
    INSERT INTO "asset_tag_registry" ("tag") VALUES (NEW."tag");
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "assets_register_tag"
  AFTER INSERT OR UPDATE OF "tag" ON "assets"
  FOR EACH ROW EXECUTE FUNCTION "register_asset_tag"();

-- Lock a stable item/location row before checking the movement-derived balance.
CREATE FUNCTION "guard_stock_movement_balance"() RETURNS trigger AS $$
DECLARE
  current_balance BIGINT;
BEGIN
  INSERT INTO "stock_locks" ("id", "item_id", "location_id", "created_at", "updated_at")
  VALUES (gen_random_uuid(), NEW."item_id", NEW."location_id", CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
  ON CONFLICT ("item_id", "location_id") DO NOTHING;

  PERFORM 1
  FROM "stock_locks"
  WHERE "item_id" = NEW."item_id" AND "location_id" = NEW."location_id"
  FOR UPDATE;

  SELECT coalesce(sum("quantity"), 0)
  INTO current_balance
  FROM "stock_movements"
  WHERE "item_id" = NEW."item_id" AND "location_id" = NEW."location_id";

  IF current_balance + NEW."quantity" < 0 THEN
    RAISE EXCEPTION 'Stock balance cannot be negative'
      USING ERRCODE = '23514', CONSTRAINT = 'stock_movements_nonnegative_balance_check';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "stock_movements_prevent_negative_balance"
  BEFORE INSERT ON "stock_movements"
  FOR EACH ROW EXECUTE FUNCTION "guard_stock_movement_balance"();

-- AddForeignKey
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "departments" ADD CONSTRAINT "departments_head_person_id_fkey" FOREIGN KEY ("head_person_id") REFERENCES "people"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "people" ADD CONSTRAINT "people_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "people"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "locations" ADD CONSTRAINT "locations_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "locations" ADD CONSTRAINT "locations_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "categories" ADD CONSTRAINT "categories_owner_role_id_fkey" FOREIGN KEY ("owner_role_id") REFERENCES "roles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "items" ADD CONSTRAINT "items_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assets" ADD CONSTRAINT "assets_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assets" ADD CONSTRAINT "assets_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_locks" ADD CONSTRAINT "stock_locks_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_locks" ADD CONSTRAINT "stock_locks_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "allocations" ADD CONSTRAINT "allocations_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "assets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "allocations" ADD CONSTRAINT "allocations_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "allocations" ADD CONSTRAINT "allocations_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "people"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "allocations" ADD CONSTRAINT "allocations_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "allocations" ADD CONSTRAINT "allocations_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "allocations" ADD CONSTRAINT "allocations_issued_by_fkey" FOREIGN KEY ("issued_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
