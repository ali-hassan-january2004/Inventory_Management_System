-- CreateEnum
CREATE TYPE "RequestType" AS ENUM ('ITEM', 'PURCHASE', 'LOSS', 'DISPOSAL');

-- CreateEnum
CREATE TYPE "RequestStatus" AS ENUM ('SUBMITTED', 'APPROVED', 'REJECTED', 'CANCELLED', 'AWAITING_PURCHASE', 'FULFILLED');

-- CreateEnum
CREATE TYPE "ApprovalDecision" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'REASSIGNED');

-- CreateEnum
CREATE TYPE "NotificationType" AS ENUM ('APPROVAL_NEEDED', 'REQUEST_UPDATE', 'ASSIGNMENT', 'LOW_STOCK', 'OVERDUE', 'EXPIRY', 'ONBOARDING', 'EXIT');

-- CreateEnum
CREATE TYPE "ClearanceStatus" AS ENUM ('PENDING', 'COMPLETED');

-- CreateTable
CREATE TABLE "requests" (
    "id" UUID NOT NULL,
    "number" VARCHAR(40) NOT NULL,
    "type" "RequestType" NOT NULL DEFAULT 'ITEM',
    "status" "RequestStatus" NOT NULL DEFAULT 'SUBMITTED',
    "requester_id" UUID NOT NULL,
    "department_id" UUID,
    "reason" VARCHAR(1000) NOT NULL,
    "assigned_approver_role" VARCHAR(8),
    "assigned_approver_id" UUID,
    "converted_from_id" UUID,
    "source_tag" VARCHAR(80),
    "fulfilled_at" TIMESTAMPTZ(3),
    "fulfilled_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "request_lines" (
    "id" UUID NOT NULL,
    "request_id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "quantity" INTEGER NOT NULL,
    "estimated_cost" DECIMAL(14,2),
    "fulfilled_quantity" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "request_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "approvals" (
    "id" UUID NOT NULL,
    "request_id" UUID NOT NULL,
    "step" INTEGER NOT NULL,
    "role" VARCHAR(8) NOT NULL,
    "approver_id" UUID,
    "decision" "ApprovalDecision" NOT NULL DEFAULT 'PENDING',
    "comment" VARCHAR(500),
    "decided_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "approvals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "type" "NotificationType" NOT NULL,
    "title" VARCHAR(160) NOT NULL,
    "message" VARCHAR(500) NOT NULL,
    "entity" VARCHAR(80),
    "entity_id" UUID,
    "read_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "designation_kits" (
    "id" UUID NOT NULL,
    "designation" VARCHAR(120) NOT NULL,
    "description" VARCHAR(500),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "designation_kits_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "designation_kit_lines" (
    "id" UUID NOT NULL,
    "kit_id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "designation_kit_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "exit_clearances" (
    "id" UUID NOT NULL,
    "person_id" UUID NOT NULL,
    "exit_date" DATE NOT NULL,
    "status" "ClearanceStatus" NOT NULL DEFAULT 'PENDING',
    "notes" VARCHAR(1000),
    "initiated_by_id" UUID,
    "completed_by_id" UUID,
    "completed_at" TIMESTAMPTZ(3),
    "login_disabled_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "exit_clearances_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "requests_number_key" ON "requests"("number");
CREATE INDEX "requests_requester_id_idx" ON "requests"("requester_id");
CREATE INDEX "requests_department_id_idx" ON "requests"("department_id");
CREATE INDEX "requests_status_assigned_approver_role_idx" ON "requests"("status", "assigned_approver_role");
CREATE INDEX "requests_assigned_approver_id_idx" ON "requests"("assigned_approver_id");

CREATE INDEX "request_lines_request_id_idx" ON "request_lines"("request_id");
CREATE INDEX "request_lines_item_id_idx" ON "request_lines"("item_id");

CREATE INDEX "approvals_request_id_step_idx" ON "approvals"("request_id", "step");
CREATE INDEX "approvals_approver_id_idx" ON "approvals"("approver_id");

CREATE INDEX "notifications_user_id_read_at_created_at_idx" ON "notifications"("user_id", "read_at", "created_at");

CREATE UNIQUE INDEX "designation_kits_designation_key" ON "designation_kits"("designation");

CREATE UNIQUE INDEX "designation_kit_lines_kit_id_item_id_key" ON "designation_kit_lines"("kit_id", "item_id");
CREATE INDEX "designation_kit_lines_item_id_idx" ON "designation_kit_lines"("item_id");

CREATE UNIQUE INDEX "exit_clearances_person_id_key" ON "exit_clearances"("person_id");
CREATE INDEX "exit_clearances_status_exit_date_idx" ON "exit_clearances"("status", "exit_date");

-- Constraints
ALTER TABLE "request_lines"
  ADD CONSTRAINT "request_lines_positive_quantity_check" CHECK ("quantity" > 0),
  ADD CONSTRAINT "request_lines_fulfilled_quantity_check" CHECK ("fulfilled_quantity" >= 0 AND "fulfilled_quantity" <= "quantity"),
  ADD CONSTRAINT "request_lines_cost_nonnegative_check" CHECK ("estimated_cost" IS NULL OR "estimated_cost" >= 0);

ALTER TABLE "designation_kit_lines"
  ADD CONSTRAINT "designation_kit_lines_positive_quantity_check" CHECK ("quantity" > 0);

-- ForeignKeys
ALTER TABLE "requests" ADD CONSTRAINT "requests_requester_id_fkey" FOREIGN KEY ("requester_id") REFERENCES "people"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "requests" ADD CONSTRAINT "requests_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "requests" ADD CONSTRAINT "requests_assigned_approver_id_fkey" FOREIGN KEY ("assigned_approver_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "requests" ADD CONSTRAINT "requests_fulfilled_by_id_fkey" FOREIGN KEY ("fulfilled_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "requests" ADD CONSTRAINT "requests_converted_from_id_fkey" FOREIGN KEY ("converted_from_id") REFERENCES "requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "request_lines" ADD CONSTRAINT "request_lines_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "request_lines" ADD CONSTRAINT "request_lines_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "approvals" ADD CONSTRAINT "approvals_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "approvals" ADD CONSTRAINT "approvals_approver_id_fkey" FOREIGN KEY ("approver_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "notifications" ADD CONSTRAINT "notifications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "designation_kit_lines" ADD CONSTRAINT "designation_kit_lines_kit_id_fkey" FOREIGN KEY ("kit_id") REFERENCES "designation_kits"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "designation_kit_lines" ADD CONSTRAINT "designation_kit_lines_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "exit_clearances" ADD CONSTRAINT "exit_clearances_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "people"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "exit_clearances" ADD CONSTRAINT "exit_clearances_initiated_by_id_fkey" FOREIGN KEY ("initiated_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "exit_clearances" ADD CONSTRAINT "exit_clearances_completed_by_id_fkey" FOREIGN KEY ("completed_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
