import { healthResponseSchema, type HealthResponse } from "@ims/shared";

export function getHealth(): HealthResponse {
  return healthResponseSchema.parse({ status: "ok" });
}
