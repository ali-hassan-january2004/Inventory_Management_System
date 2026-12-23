import assert from "node:assert/strict";
import { test } from "node:test";
import { isValidTransition } from "../dist/modules/assets/service.js";

test("Assets: validateStatusTransition per SRS 8.1", () => {
  // Allowed
  assert.equal(isValidTransition("IN_STOCK", "ASSIGNED"), true);
  assert.equal(isValidTransition("ASSIGNED", "IN_STOCK"), true);
  assert.equal(isValidTransition("ASSIGNED", "UNDER_REPAIR"), true);
  assert.equal(isValidTransition("UNDER_REPAIR", "IN_STOCK"), true);
  assert.equal(isValidTransition("IN_STOCK", "RETIRED"), true);

  // Disallowed
  assert.equal(isValidTransition("RETIRED", "IN_STOCK"), false);
  assert.equal(isValidTransition("IN_STOCK", "LOST"), true);
  assert.equal(isValidTransition("IN_STOCK", "DISPOSED"), false);
  assert.equal(isValidTransition("DISPOSED", "DISPOSED"), false);
});
