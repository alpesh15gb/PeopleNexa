import type { Prisma } from "@prisma/client";

export const fieldTypes = ["text", "number", "date", "boolean"] as const;
export type AppField = { label: string; type: (typeof fieldTypes)[number]; required: boolean };

export function isFieldType(value: unknown): value is AppField["type"] {
  return fieldTypes.some((type) => type === value);
}

export function appFields(value: Prisma.JsonValue): AppField[] {
  const fields = value && typeof value === "object" && !Array.isArray(value) ? value.fields : value;
  if (!Array.isArray(fields)) return [];
  return fields.flatMap((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)
      || typeof item.label !== "string" || !isFieldType(item.type) || typeof item.required !== "boolean") return [];
    return [{ label: item.label, type: item.type, required: item.required }];
  });
}

export function appTitle(value: Prisma.JsonValue, fallback: string) {
  return value && typeof value === "object" && !Array.isArray(value) && typeof value.title === "string" ? value.title : fallback;
}

export function recordValues(value: Prisma.JsonValue): string[] {
  return Array.isArray(value) ? value.map((item) => typeof item === "string" ? item : "") : [];
}
