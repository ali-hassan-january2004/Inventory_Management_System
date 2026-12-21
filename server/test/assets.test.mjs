import assert from "node:assert/strict";
import { test } from "node:test";
import { PrismaClient } from "../dist/generated/prisma/client.js";
import { registerAsset, validateStatusTransition } from "../dist/modules/assets/service.js";

test("Assets: validateStatusTransition per SRS 8.1", () => {
  // Allowed
  assert.doesNotThrow(() => validateStatusTransition("IN_STOCK", "ASSIGNED"));
  assert.doesNotThrow(() => validateStatusTransition("ASSIGNED", "IN_STOCK"));
  assert.doesNotThrow(() => validateStatusTransition("ASSIGNED", "UNDER_REPAIR"));
  assert.doesNotThrow(() => validateStatusTransition("UNDER_REPAIR", "IN_STOCK"));
  assert.doesNotThrow(() => validateStatusTransition("IN_STOCK", "RETIRED"));

  // Disallowed
  assert.throws(() => validateStatusTransition("RETIRED", "IN_STOCK"), /disallowed_status_transition/);
  assert.throws(() => validateStatusTransition("IN_STOCK", "ASSIGNED_ANYTHING_INVALID" as any));
});
