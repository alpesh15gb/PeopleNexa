import { createHash } from "node:crypto";

const namespace = Buffer.from("468cae4289944ae5b5cfb6271043b4db", "hex");
const databases = new Map([["--rehearsal", "peoplenexa_rehearsal"], ["--cutover", "peoplenexa_cutover"]]);

export function legacyTargetId(kind, tenantSourceId, sourceId) {
  const name = JSON.stringify([kind, tenantSourceId, sourceId]);
  const bytes = createHash("sha1").update(namespace).update(name).digest().subarray(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function legacyDestinationDatabase(mode, databaseUrl) {
  const name = databases.get(mode);
  if (!name || !databaseUrl) return null;
  try {
    const url = new URL(databaseUrl);
    if (!["postgres:", "postgresql:"].includes(url.protocol) || url.pathname !== `/${name}`) return null;
    if ([...url.searchParams].some(([key, value]) => key !== "sslmode" && !(key === "schema" && value === "public"))) {
      return null;
    }
    return name;
  } catch {
    return null;
  }
}
