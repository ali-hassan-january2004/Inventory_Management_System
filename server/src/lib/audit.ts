import type { Prisma } from "../generated/prisma/client.js";

type AuditEntry = {
  actorId?: string;
  action: string;
  entity: string;
  entityId: string;
  before?: Prisma.InputJsonValue;
  after?: Prisma.InputJsonValue;
};

export async function writeAuditEntry(
  transaction: Prisma.TransactionClient,
  entry: AuditEntry,
) {
  return transaction.auditLog.create({
    data: {
      actorId: entry.actorId,
      action: entry.action,
      entity: entry.entity,
      entityId: entry.entityId,
      ...(entry.before === undefined ? {} : { before: entry.before }),
      ...(entry.after === undefined ? {} : { after: entry.after }),
    },
  });
}
