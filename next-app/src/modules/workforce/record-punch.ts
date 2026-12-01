import "server-only";
import { check, weekStart, type Tx } from "./common";

export async function recordPunch(tx: Tx, input: {
  tenantId: string;
  employeeId: string;
  kind: "IN" | "OUT";
  occurredAt: Date;
  note: string;
}) {
  const { tenantId, employeeId, kind, occurredAt } = input;
  const period = weekStart(occurredAt);
  const last = await tx.clockEvent.findFirst({
    where: { tenantId, employeeId },
    orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
  });
  check(!last || occurredAt > last.occurredAt, "The timestamp must follow the latest recorded punch.");
  check(kind === (last?.kind === "IN" ? "OUT" : "IN"), "The clock was already updated. Reload before continuing.");
  const currentPeriod = weekStart(new Date());
  const firstAffectedPeriod = last?.kind === "IN" ? weekStart(last.occurredAt) : period;
  // Legacy snapshots may still exist for the open week. Keep its clock running without changing the snapshot.
  if (firstAffectedPeriod < currentPeriod) {
    const locked = await tx.attendanceSheet.findFirst({
      where: {
        tenantId, employeeId,
        weekStart: { gte: firstAffectedPeriod, lte: period, lt: currentPeriod },
        state: { in: ["SUBMITTED", "APPROVED"] },
      },
      select: { id: true },
    });
    check(!locked, "Ask your reviewer to return or reopen the affected attendance sheet before adding punches.");
  }
  return tx.clockEvent.create({ data: input });
}
