"use server";

import { randomBytes } from "node:crypto";
import { db } from "@/lib/db";
import { audit, checkChanged, FormError, formAction, idField, requireManage, textField } from "./shared";

export async function createConnection(slug: string, form: FormData) {
  await formAction(slug, "integrations", "integrations", async (workspace) => {
    requireManage(workspace, "integrations");
    if ((process.env.PEOPLE_NEXA_WEBHOOK_KEY?.length ?? 0) < 32) throw new FormError("Set PEOPLE_NEXA_WEBHOOK_KEY before creating a connector.");
    await db.$transaction(async (tx) => {
      const connection = await tx.integrationConnection.create({
        data: { tenantId: workspace.tenant.id, name: textField(form, "name", 110), secretSeed: randomBytes(32).toString("hex") },
      });
      await tx.auditEvent.create({ data: audit(workspace, "INTEGRATION", connection.id, "CREATE", "Created a signed webhook connection.") });
    });
  });
}

export async function changeConnection(slug: string, form: FormData) {
  await formAction(slug, "integrations", "integrations", async (workspace) => {
    requireManage(workspace, "integrations");
    const id = idField(form);
    const command = textField(form, "command", 10);
    if (!["enable", "disable", "rotate"].includes(command)) throw new FormError("Choose a connection action.");
    await db.$transaction(async (tx) => {
      checkChanged((await tx.integrationConnection.updateMany({
        where: { id, tenantId: workspace.tenant.id, ...(command !== "rotate" ? { active: command === "disable" } : {}) },
        data: command === "rotate" ? { secretSeed: randomBytes(32).toString("hex") } : { active: command === "enable" },
      })).count);
      await tx.auditEvent.create({ data: audit(workspace, "INTEGRATION", id, command.toUpperCase(), "Updated a webhook connection.") });
    });
  });
}
