"use server";

import { db } from "@/lib/db";
import { audit, checkChanged, FormError, formAction, idField, requireManage, textField, versionField } from "./shared";
import { appFields, isFieldType, type AppField } from "./app-fields";

function parseFields(raw: string): AppField[] {
  const fields = raw.split(/\r?\n/).filter((line) => line.trim()).map((line) => {
    const [label, type = "text", required = "required", ...rest] = line.split("|").map((item) => item.trim());
    if (!label || label.length > 80 || !isFieldType(type) || !["required", "optional"].includes(required) || rest.length) {
      throw new FormError("Use one field per line with a label, type and required or optional.");
    }
    return { label, type, required: required === "required" };
  });
  if (!fields.length || fields.length > 15 || new Set(fields.map((f) => f.label.toLowerCase())).size !== fields.length) {
    throw new FormError("Enter 1–15 fields with unique labels.");
  }
  return fields;
}

function formValues(form: FormData, fields: AppField[], submitting: boolean) {
  return fields.map((field, index) => {
    const raw = textField(form, `field-${index}`, 1500, false);
    if (!raw) {
      if (submitting && field.required) throw new FormError(`Enter a value for ${field.label}.`);
      return raw;
    }
    if (field.type === "number" && (!/^-?(?:\d+\.?\d*|\.\d+)$/.test(raw) || !Number.isFinite(Number(raw)))) throw new FormError(`${field.label} must be a number.`);
    if (field.type === "boolean" && !["yes", "no"].includes(raw)) throw new FormError(`Choose Yes or No for ${field.label}.`);
    if (field.type === "date") {
      const date = new Date(raw);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(raw) || Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== raw) {
        throw new FormError(`Choose a valid date for ${field.label}.`);
      }
    }
    return raw;
  });
}

export async function saveAppDefinition(slug: string, form: FormData) {
  await formAction(slug, "apps", "apps", async (workspace) => {
    requireManage(workspace, "apps");
    const title = textField(form, "title", 100);
    const draftFields = parseFields(textField(form, "fields", 1800));
    const approvalSteps = Number(textField(form, "steps", 1));
    if (![1, 2, 3].includes(approvalSteps)) throw new FormError("Choose 1–3 approval steps.");
    const tenantId = workspace.tenant.id;
    await db.$transaction(async (tx) => {
      const data = { title, draftFields, approvalSteps };
      let id;
      if (form.has("id")) {
        id = idField(form);
        checkChanged((await tx.appDefinition.updateMany({
          where: { id, tenantId, version: versionField(form) }, data: { ...data, version: { increment: 1 } },
        })).count);
      } else {
        id = (await tx.appDefinition.create({ data: { ...data, tenantId } })).id;
      }
      await tx.auditEvent.create({ data: audit(workspace, "CUSTOM_APP", id, "SAVE_DRAFT", "Saved an app definition draft.") });
    });
  });
}

export async function publishApp(slug: string, form: FormData) {
  await formAction(slug, "apps", "apps", async (workspace) => {
    requireManage(workspace, "apps");
    const where = { id: idField(form), tenantId: workspace.tenant.id, version: versionField(form) };
    await db.$transaction(async (tx) => {
      const definition = await tx.appDefinition.findFirst({ where });
      if (!definition) throw new FormError("Reload the draft before publishing.");
      const revision = definition.publishedRevision + 1;
      checkChanged((await tx.appDefinition.updateMany({ where, data: { publishedRevision: revision, version: { increment: 1 } } })).count);
      await tx.appSchemaVersion.create({ data: {
        tenantId: where.tenantId, definitionId: definition.id, revision,
        fields: { title: definition.title, fields: appFields(definition.draftFields) }, approvalSteps: definition.approvalSteps,
      } });
      await tx.auditEvent.create({ data: audit(workspace, "CUSTOM_APP", definition.id, "PUBLISH", `Published app version ${revision}.`) });
    });
  });
}

export async function saveAppRecord(slug: string, form: FormData) {
  await formAction(slug, "apps", "apps", async (workspace) => {
    const tenantId = workspace.tenant.id;
    const ownerId = workspace.user.id;
    const command = textField(form, "command", 8);
    if (!["draft", "submit"].includes(command)) throw new FormError("Choose a record action.");
    const submitting = command === "submit";
    await db.$transaction(async (tx) => {
      const schema = await tx.appSchemaVersion.findFirst({ where: { id: idField(form, "schema"), tenantId }, include: { definition: { select: { publishedRevision: true } } } });
      if (!schema) throw new FormError("The published form is unavailable.");
      const values = formValues(form, appFields(schema.fields), submitting);
      const data = { values, state: submitting ? "PENDING" : "DRAFT" };
      if (form.has("id")) {
        checkChanged((await tx.appRecord.updateMany({
          where: { id: idField(form), tenantId, ownerId, schemaVersionId: schema.id, version: versionField(form), state: "DRAFT" },
          data: { ...data, version: { increment: 1 } },
        })).count);
      } else {
        if (schema.definition.publishedRevision !== schema.revision) throw new FormError("Reload to open the latest published form.");
        await tx.appRecord.create({ data: { ...data, tenantId, ownerId, schemaVersionId: schema.id } });
      }
    });
  });
}

export async function decideAppRecord(slug: string, form: FormData) {
  await formAction(slug, "apps", "apps", async (workspace) => {
    requireManage(workspace, "apps");
    const id = idField(form);
    const tenantId = workspace.tenant.id;
    const command = textField(form, "command", 10);
    if (!["approve", "reject"].includes(command)) throw new FormError("Choose an approval action.");
    const where = { id, tenantId, version: versionField(form), state: "PENDING" };
    await db.$transaction(async (tx) => {
      const record = await tx.appRecord.findFirst({ where, include: { schemaVersion: { select: { approvalSteps: true } } } });
      if (!record) throw new FormError("The application changed. Reload and try again.");
      if (command === "approve" && await tx.auditEvent.findFirst({ where: { tenantId, actorId: workspace.user.id, entityType: "APP_RECORD", entityId: id, action: "APPROVE" }, select: { id: true } })) {
        throw new FormError("A different approver must complete the next step.");
      }
      const approvedSteps = record.approvedSteps + (command === "approve" ? 1 : 0);
      checkChanged((await tx.appRecord.updateMany({ where, data: {
        approvedSteps, state: command === "reject" ? "REJECTED" : approvedSteps === record.schemaVersion.approvalSteps ? "APPROVED" : "PENDING",
        version: { increment: 1 },
      } })).count);
      await tx.auditEvent.create({ data: audit(workspace, "APP_RECORD", id, command.toUpperCase(), "Recorded an app approval decision.") });
    });
  });
}
