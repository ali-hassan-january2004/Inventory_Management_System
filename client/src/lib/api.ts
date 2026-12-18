import { healthResponseSchema } from "@ims/shared";

export async function getHealth() {
  const response = await fetch("/api/v1/health");

  if (!response.ok) {
    throw new Error("Health check failed");
  }

  return healthResponseSchema.parse(await response.json());
}
