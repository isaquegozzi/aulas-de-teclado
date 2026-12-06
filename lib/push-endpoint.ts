import { lookup as dnsLookup } from "node:dns/promises";
import {
  formatIpv4Number,
  getIpFamily,
  isBlockedIpv4Number,
  isBlockedIpv6Hextets,
  isPublicRoutableIp,
  parseIpv6,
  parsePermissiveIpv4,
} from "@/lib/ip";

export type ResolvedPushAddress = {
  address: string;
  family: 4 | 6;
};

export type PushEndpointLookupFn = (
  hostname: string
) => Promise<Array<{ address: string; family?: number }>>;

export type StaticPushEndpointResult =
  | {
      ok: true;
      normalizedUrl: string;
      hostname: string;
      isIpLiteral: true;
      resolvedAddress: ResolvedPushAddress;
    }
  | {
      ok: true;
      normalizedUrl: string;
      hostname: string;
      isIpLiteral: false;
    }
  | { ok: false; reason: string };

export type PushEndpointValidationResult =
  | {
      ok: true;
      normalizedUrl: string;
      hostname: string;
      resolvedAddress?: ResolvedPushAddress;
      resolvedAddresses?: ResolvedPushAddress[];
    }
  | { ok: false; reason: string };

const MAX_ENDPOINT_LENGTH = 2048;

function isForbiddenHostname(hostname: string): boolean {
  if (!hostname) return true;
  if (
    hostname === "localhost" ||
    hostname.endsWith(".localhost") ||
    hostname.endsWith(".local") ||
    hostname.endsWith(".internal") ||
    hostname.endsWith(".home.arpa") ||
    hostname === "metadata" ||
    hostname === "metadata.goog" ||
    hostname.endsWith(".metadata.goog")
  ) {
    return true;
  }

  // Reject single-label hostnames (no public TLD, e.g. internal container/service names)
  if (!hostname.includes(".")) {
    return true;
  }

  return false;
}

export function validatePushEndpointStatic(
  endpoint: string
): StaticPushEndpointResult {
  if (typeof endpoint !== "string") {
    return { ok: false, reason: "invalid_type" };
  }

  const trimmed = endpoint.trim();
  if (!trimmed || trimmed.length > MAX_ENDPOINT_LENGTH) {
    return { ok: false, reason: "invalid_length" };
  }

  if (/[\u0000-\u001f\u007f\s]/.test(trimmed)) {
    return { ok: false, reason: "invalid_characters" };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, reason: "invalid_url" };
  }

  if (parsed.protocol !== "https:") {
    return { ok: false, reason: "non_https_scheme" };
  }

  if (parsed.username || parsed.password) {
    return { ok: false, reason: "credentials_not_allowed" };
  }

  if (parsed.port !== "" && parsed.port !== "443") {
    return { ok: false, reason: "non_standard_port" };
  }

  const rawHost = parsed.hostname.toLowerCase();
  if (!rawHost) {
    return { ok: false, reason: "missing_hostname" };
  }

  // Bracketed IPv6 literal
  if (rawHost.startsWith("[") && rawHost.endsWith("]")) {
    const inner = rawHost.slice(1, -1);
    if (inner.includes("%") || inner.includes("%25")) {
      return { ok: false, reason: "ipv6_zone_not_allowed" };
    }
    const hextets = parseIpv6(inner);
    if (!hextets) {
      return { ok: false, reason: "invalid_ipv6" };
    }
    if (isBlockedIpv6Hextets(hextets)) {
      return { ok: false, reason: "blocked_ipv6" };
    }
    return {
      ok: true,
      normalizedUrl: parsed.toString(),
      hostname: inner,
      isIpLiteral: true,
      resolvedAddress: { address: inner, family: 6 },
    };
  }

  // Strip trailing FQDN dots (e.g. "localhost.", "127.0.0.1.")
  const normalizedHost = rawHost.replace(/\.+$/, "");
  if (!normalizedHost || normalizedHost.includes("%")) {
    return { ok: false, reason: "invalid_hostname" };
  }

  // Catch canonical and obfuscated IPv4 literals (dotted, hex, octal, integer, shorthand)
  const ipv4Num = parsePermissiveIpv4(normalizedHost);
  if (ipv4Num !== null) {
    if (isBlockedIpv4Number(ipv4Num)) {
      return { ok: false, reason: "blocked_ipv4" };
    }
    const canonicalIpv4 = formatIpv4Number(ipv4Num);
    return {
      ok: true,
      normalizedUrl: parsed.toString(),
      hostname: canonicalIpv4,
      isIpLiteral: true,
      resolvedAddress: { address: canonicalIpv4, family: 4 },
    };
  }

  if (isForbiddenHostname(normalizedHost)) {
    return { ok: false, reason: "forbidden_hostname" };
  }

  return {
    ok: true,
    normalizedUrl: parsed.toString(),
    hostname: normalizedHost,
    isIpLiteral: false,
  };
}

export async function validatePushEndpoint(
  endpoint: string,
  options?: {
    lookup?: PushEndpointLookupFn;
    checkDns?: boolean;
  }
): Promise<PushEndpointValidationResult> {
  const staticCheck = validatePushEndpointStatic(endpoint);
  if (!staticCheck.ok) {
    return staticCheck;
  }

  if (staticCheck.isIpLiteral) {
    return {
      ok: true,
      normalizedUrl: staticCheck.normalizedUrl,
      hostname: staticCheck.hostname,
      resolvedAddress: staticCheck.resolvedAddress,
      resolvedAddresses: [staticCheck.resolvedAddress],
    };
  }

  if (options?.checkDns === false) {
    return {
      ok: true,
      normalizedUrl: staticCheck.normalizedUrl,
      hostname: staticCheck.hostname,
    };
  }

  const resolver: PushEndpointLookupFn =
    options?.lookup ??
    ((hostname) => dnsLookup(hostname, { all: true, verbatim: true }));

  let records: Array<{ address: string }>;
  try {
    records = await resolver(staticCheck.hostname);
  } catch {
    return { ok: false, reason: "dns_lookup_failed" };
  }

  if (!Array.isArray(records) || records.length === 0) {
    return { ok: false, reason: "dns_no_records" };
  }

  const resolvedAddresses: ResolvedPushAddress[] = [];
  for (const record of records) {
    const address = typeof record?.address === "string" ? record.address.trim() : "";
    if (!address || !isPublicRoutableIp(address)) {
      return { ok: false, reason: "private_resolved_ip" };
    }
    const family = getIpFamily(address);
    if (!family) {
      return { ok: false, reason: "private_resolved_ip" };
    }
    resolvedAddresses.push({ address, family });
  }

  return {
    ok: true,
    normalizedUrl: staticCheck.normalizedUrl,
    hostname: staticCheck.hostname,
    resolvedAddress: resolvedAddresses[0],
    resolvedAddresses,
  };
}
