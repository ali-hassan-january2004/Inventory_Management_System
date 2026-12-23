ALTER TABLE "allocations"
  ADD COLUMN "loss_note" VARCHAR(500),
  ADD COLUMN "loss_reported_at" TIMESTAMPTZ(3),
  ADD COLUMN "loss_dh_approved_by" UUID,
  ADD COLUMN "loss_dh_approved_at" TIMESTAMPTZ(3),
  ADD COLUMN "loss_ops_approved_by" UUID,
  ADD COLUMN "loss_ops_approved_at" TIMESTAMPTZ(3);
