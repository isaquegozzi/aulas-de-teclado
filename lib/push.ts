import https from "node:https";
import type { LookupAddress } from "node:dns";
import type { LookupFunction } from "node:net";
import webpush from "web-push";
import { prisma } from "@/lib/prisma";
import {
  type ResolvedPushAddress,
  validatePushEndpoint,
} from "@/lib/push-endpoint";

function getVapidConfig() {
  const publicKey = (
    process.env.VAPID_PUBLIC_KEY ||
    process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ||
    ""
  ).trim();
  const privateKey = (process.env.VAPID_PRIVATE_KEY || "").trim();
  const subject = (
    process.env.VAPID_SUBJECT || "mailto:contato@aulas.com"
  ).trim();

  return { publicKey, privateKey, subject };
}

function ensureVapidDetails(): boolean {
  const { publicKey, privateKey, subject } = getVapidConfig();
  if (!publicKey || !privateKey) {
    return false;
  }
  try {
    webpush.setVapidDetails(subject, publicKey, privateKey);
    return true;
  } catch {
    return false;
  }
}

export function getVapidPublicKey(): string {
  return getVapidConfig().publicKey;
}

export type PushPayload = {
  title: string;
  body: string;
  url?: string;
  tag?: string;
  data?: Record<string, unknown>;
};

function normalizeLookupHostname(hostname: string): string {
  const lower = hostname.trim().toLowerCase().replace(/\.+$/, "");
  if (lower.startsWith("[") && lower.endsWith("]")) {
    return lower.slice(1, -1);
  }
  return lower;
}

/**
 * Builds a single-use HTTPS agent whose DNS lookup is pinned strictly to the
 * pre-validated IP address & family, eliminating TOCTOU DNS rebinding while
 * preserving the original hostname for TLS SNI and certificate verification.
 */
export function createPinnedPushAgent(
  expectedHostname: string,
  resolved: ResolvedPushAddress
): https.Agent {
  const normalizedExpected = normalizeLookupHostname(expectedHostname);

  const pinnedLookup = ((
    hostname: string,
    optionsOrCallback:
      | { all?: boolean }
      | ((
          err: NodeJS.ErrnoException | null,
          address: string | LookupAddress[],
          family?: number
        ) => void),
    maybeCallback?: (
      err: NodeJS.ErrnoException | null,
      address: string | LookupAddress[],
      family?: number
    ) => void
  ) => {
    const callback =
      typeof optionsOrCallback === "function"
        ? optionsOrCallback
        : maybeCallback;
    if (typeof callback !== "function") return;

    const wantAll =
      typeof optionsOrCallback === "object" &&
      optionsOrCallback !== null &&
      optionsOrCallback.all === true;

    if (normalizeLookupHostname(hostname) !== normalizedExpected) {
      const err = new Error(
        "Hostname mismatch on pinned push agent"
      ) as NodeJS.ErrnoException;
      err.code = "ERR_PINNED_HOST_MISMATCH";
      callback(err, wantAll ? [] : "", undefined);
      return;
    }

    if (wantAll) {
      callback(null, [{ address: resolved.address, family: resolved.family }]);
      return;
    }

    callback(null, resolved.address, resolved.family);
  }) as unknown as LookupFunction;

  return new https.Agent({
    keepAlive: false,
    lookup: pinnedLookup,
  });
}

export async function sendPushToSubscription(
  sub: { endpoint: string; p256dh: string; auth: string },
  payload: PushPayload
) {
  if (!ensureVapidDetails()) {
    return { ok: false as const, stale: false as const, code: 500 };
  }
  const endpointCheck = await validatePushEndpoint(sub.endpoint);
  if (!endpointCheck.ok || !endpointCheck.resolvedAddress) {
    return { ok: false as const, stale: false as const, code: 400 };
  }

  const agent = createPinnedPushAgent(
    endpointCheck.hostname,
    endpointCheck.resolvedAddress
  );
  try {
    await webpush.sendNotification(
      {
        endpoint: endpointCheck.normalizedUrl,
        keys: { p256dh: sub.p256dh, auth: sub.auth },
      },
      JSON.stringify(payload),
      { TTL: 60 * 60 * 24, agent }
    );
    return { ok: true as const };
  } catch (err: unknown) {
    const code = (err as { statusCode?: number })?.statusCode;
    if (code === 404 || code === 410) {
      await prisma.pushSubscription.deleteMany({
        where: { endpoint: sub.endpoint },
      });
      return { ok: false as const, stale: true as const, code };
    }
    return { ok: false as const, stale: false as const, code: code ?? 500 };
  } finally {
    agent.destroy();
  }
}

export async function sendPushToStudent(
  studentId: string,
  payload: PushPayload
) {
  const subs = await prisma.pushSubscription.findMany({ where: { studentId } });
  const results = await Promise.all(
    subs.map((s) => sendPushToSubscription(s, payload))
  );
  return { sent: results.filter((r) => r.ok).length, total: subs.length };
}
