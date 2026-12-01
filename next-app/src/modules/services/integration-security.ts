import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";

export function connectorKey(seed: string, id: string) {
  const master = process.env.PEOPLE_NEXA_WEBHOOK_KEY;
  if (!master || master.length < 32) return null;
  return createHmac("sha256", master).update(`people-nexa:\0${id}\0${seed}`).digest("hex");
}

export function verifyConnectorSignature(key: string, body: string, timestamp: string, signature: string) {
  if (!/^\d{10}$/.test(timestamp) || !/^[\da-f]{64}$/i.test(signature) || Math.abs(Date.now() - Number(timestamp) * 1000) > 300_000) return false;
  const expected = createHmac("sha256", key).update(`${timestamp}.${body}`).digest();
  return timingSafeEqual(expected, Buffer.from(signature, "hex"));
}

export async function connectorBody(request: Request) {
  const reader = request.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > 16_384) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}
