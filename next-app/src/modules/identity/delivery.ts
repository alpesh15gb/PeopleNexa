import "server-only";

import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

type IdentityNotice = { to: string; subject: string; text: string };

const isProduction = process.env.NODE_ENV === "production";
const devSink = () => resolve(process.env.PEOPLE_NEXA_DEV_MAIL_DIR || join(homedir(), ".people-nexa", "dev-mail"));

function deliveryConfig() {
  const webhook = process.env.IDENTITY_MAIL_WEBHOOK_URL;
  const secret = process.env.IDENTITY_MAIL_WEBHOOK_TOKEN;
  const origin = process.env.PEOPLE_NEXA_ORIGIN ?? (isProduction ? undefined : "http://127.0.0.1:3000");
  if (!origin) return null;
  try {
    const app = new URL(origin);
    if (app.username || app.password || (isProduction ? app.protocol !== "https:" : !["http:", "https:"].includes(app.protocol))) return null;
    if (!webhook) return isProduction ? null : { origin: app.origin, endpoint: null, secret: null };
    const endpoint = new URL(webhook);
    if (endpoint.protocol !== "https:" || endpoint.username || endpoint.password || !secret) return null;
    return { origin: app.origin, endpoint: endpoint.href, secret };
  } catch {
    return null;
  }
}

export function identityDeliveryMode() {
  const config = deliveryConfig();
  if (!config) return "unavailable";
  return config.endpoint ? "configured" : "development";
}

export function identityLink(path: "/invite" | "/reset-password", token: string) {
  const config = deliveryConfig();
  if (!config) throw new Error("Identity delivery is unavailable.");
  const url = new URL(path, config.origin);
  url.searchParams.set("token", token);
  return url.href;
}

export async function deliverIdentityNotice(notice: IdentityNotice) {
  const config = deliveryConfig();
  if (!config) throw new Error("Identity delivery is unavailable.");
  if (!config.endpoint) {
    const folder = devSink();
    await mkdir(folder, { recursive: true, mode: 0o700 });
    await writeFile(
      join(folder, `${Date.now()}-${randomUUID()}.json`),
      JSON.stringify(notice, null, 2),
      { flag: "wx", mode: 0o600 },
    );
    return "LOCAL_SAVED" as const;
  }

  const response = await fetch(config.endpoint, {
    method: "POST",
    headers: { authorization: `Bearer ${config.secret}`, "content-type": "application/json" },
    body: JSON.stringify(notice),
    redirect: "error",
    signal: AbortSignal.timeout(8_000),
  });
  if (!response.ok) throw new Error("Identity delivery rejected the notice.");
  return "EMAIL_ACCEPTED" as const;
}
