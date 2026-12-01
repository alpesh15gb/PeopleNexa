import { createHash } from "node:crypto";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { connectorBody, connectorKey, verifyConnectorSignature } from "@/modules/services/integration-security";
import { WorkflowError, check } from "@/modules/workforce/common";
import { recordPunch } from "@/modules/workforce/record-punch";

export async function POST(request: Request, { params }: { params: Promise<{ connectionId: string }> }) {
  const { connectionId } = await params;
  if (!/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(connectionId)) return new Response(null, { status: 404 });
  const connection = await db.integrationConnection.findFirst({
    where: { id: connectionId, active: true }, select: { tenantId: true, secretSeed: true },
  });
  const key = connection && connectorKey(connection.secretSeed, connectionId);
  if (!connection || !key) return new Response(null, { status: 404 });
  const body = await connectorBody(request);
  if (body === null) return new Response(null, { status: 413 });
  if (!verifyConnectorSignature(key, body, request.headers.get("x-nexa-timestamp") ?? "", request.headers.get("x-nexa-signature") ?? "")) {
    return new Response(null, { status: 401 });
  }
  let payload: Record<string, unknown>;
  try {
    const decoded: unknown = JSON.parse(body);
    if (!decoded || Array.isArray(decoded) || typeof decoded !== "object") throw new Error("Expected object.");
    payload = decoded as Record<string, unknown>;
  } catch { return Response.json({ error: "Invalid JSON event." }, { status: 400 }); }
  if (typeof payload.eventId !== "string" || !/^[\w.:-]{1,100}$/.test(payload.eventId)
    || typeof payload.type !== "string" || !/^[\w.:-]{1,80}$/.test(payload.type)) {
    return Response.json({ error: "Supply a valid eventId and type." }, { status: 400 });
  }
  const externalId = payload.eventId;
  const eventType = payload.type;
  const tenantId = connection.tenantId;
  const fingerprint = createHash("sha256").update(body).digest("hex");
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const accepted = await db.$transaction(async (tx) => {
        const active = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "IntegrationConnection"
          WHERE "id" = ${connectionId}::uuid AND "tenantId" = ${tenantId}::uuid AND "active" = true AND "secretSeed" = ${connection.secretSeed} FOR SHARE`;
        if (!active.length) return false;
        await tx.inboundEvent.create({ data: { tenantId, connectionId, externalId, eventType, fingerprint, payload: payload as Prisma.InputJsonObject } });
        if (eventType === "attendance.punch") {
          const { employeeNumber, kind, occurredAt: timestamp } = payload;
          check(typeof employeeNumber === "string" && employeeNumber.trim() && employeeNumber.length <= 30, "Supply an employee number.");
          check(kind === "IN" || kind === "OUT", "Supply a punch kind of IN or OUT.");
          check(typeof timestamp === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(timestamp), "Supply an ISO timestamp in UTC.");
          const occurredAt = new Date(timestamp);
          check(Number.isFinite(occurredAt.getTime()) && occurredAt.toISOString().replace(".000Z", "Z") === timestamp.replace(".000Z", "Z")
            && occurredAt.getTime() <= Date.now() + 300_000, "The punch timestamp is invalid.");
          const employee = await tx.employee.findFirst({ where: { tenantId, employeeNumber: employeeNumber.trim(), status: { not: "INACTIVE" } }, select: { id: true } });
          check(employee, "Active employee unavailable in this workspace.");
          await recordPunch(tx, { tenantId, employeeId: employee.id, kind, occurredAt, note: "Signed device webhook" });
        }
        return true;
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
      return accepted ? Response.json({ accepted: true }, { status: 202 }) : new Response(null, { status: 401 });
    } catch (error) {
      if (error instanceof WorkflowError) return Response.json({ error: error.message }, { status: 409 });
      if (!(error instanceof Prisma.PrismaClientKnownRequestError)) throw error;
      if (error.code === "P2034") continue;
      if (error.code !== "P2002") throw error;
      const prior = await db.inboundEvent.findUnique({ where: { tenantId_connectionId_externalId: { tenantId, connectionId, externalId } }, select: { fingerprint: true } });
      return prior?.fingerprint === fingerprint
        ? Response.json({ accepted: true, duplicate: true })
        : Response.json({ error: "This event ID already identifies another payload." }, { status: 409 });
    }
  }
  return Response.json({ error: "The event could not be committed. Retry with the same event ID." }, { status: 503, headers: { "Retry-After": "1" } });
}
