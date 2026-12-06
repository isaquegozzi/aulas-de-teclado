const STRICT_IPV4_OCTET_RE = /^(?:0|[1-9]\d{0,2})$/;
const HEX_RE = /^[0-9a-fA-F]{1,4}$/;

export function parseStrictIpv4(input: string): number | null {
  const parts = input.split(".");
  if (parts.length !== 4) return null;

  let result = 0;
  for (const part of parts) {
    if (!STRICT_IPV4_OCTET_RE.test(part)) return null;
    const n = Number(part);
    if (n < 0 || n > 255) return null;
    result = ((result << 8) | n) >>> 0;
  }
  return result;
}

function parseIpv4NumberPart(part: string): number | null {
  if (!part) return null;
  if (/^0[xX][0-9a-fA-F]+$/.test(part)) {
    const n = Number.parseInt(part.slice(2), 16);
    return Number.isSafeInteger(n) ? n : null;
  }
  if (/^0[0-7]+$/.test(part)) {
    const n = Number.parseInt(part, 8);
    return Number.isSafeInteger(n) ? n : null;
  }
  if (/^\d+$/.test(part)) {
    const n = Number.parseInt(part, 10);
    return Number.isSafeInteger(n) ? n : null;
  }
  return null;
}

/**
 * Parses standard dotted-quad IPv4 as well as legacy/WHATWG shorthand forms
 * (single integer like 2130706433, 2/3-part shorthand like 127.1, hex 0x7f000001,
 * and octal 0177.0.0.1) so obfuscated IPv4 literals cannot bypass SSRF checks.
 */
export function parsePermissiveIpv4(input: string): number | null {
  if (!input || input.includes(":") || input.includes(" ")) return null;
  const parts = input.split(".");
  if (parts.length < 1 || parts.length > 4) return null;

  const numbers: number[] = [];
  for (const part of parts) {
    const parsed = parseIpv4NumberPart(part);
    if (parsed === null || parsed < 0) return null;
    numbers.push(parsed);
  }

  for (let i = 0; i < numbers.length - 1; i += 1) {
    if (numbers[i] > 255) return null;
  }

  const last = numbers[numbers.length - 1];
  const maxLast = 256 ** (5 - numbers.length) - 1;
  if (last > maxLast) return null;

  let ipv4 = last;
  for (let i = 0; i < numbers.length - 1; i += 1) {
    ipv4 += numbers[i] * 256 ** (3 - i);
  }
  return ipv4 >>> 0;
}

export function parseIpv6(input: string): number[] | null {
  if (!input || input.includes("%") || input.includes(" ")) return null;

  let value = input;
  if (value.startsWith("[") && value.endsWith("]")) {
    value = value.slice(1, -1);
  }
  if (!value.includes(":")) return null;

  const doubleColonParts = value.split("::");
  if (doubleColonParts.length > 2) return null;

  const parseSegmentList = (
    segmentStr: string,
    allowTrailingIpv4: boolean
  ): number[] | null => {
    if (!segmentStr) return [];
    const tokens = segmentStr.split(":");
    const hextets: number[] = [];
    for (let i = 0; i < tokens.length; i += 1) {
      const token = tokens[i];
      if (!token) return null;
      if (allowTrailingIpv4 && i === tokens.length - 1 && token.includes(".")) {
        const ipv4 = parseStrictIpv4(token);
        if (ipv4 === null) return null;
        hextets.push((ipv4 >>> 16) & 0xffff, ipv4 & 0xffff);
      } else {
        if (!HEX_RE.test(token)) return null;
        hextets.push(Number.parseInt(token, 16));
      }
    }
    return hextets;
  };

  if (doubleColonParts.length === 1) {
    const hextets = parseSegmentList(doubleColonParts[0], true);
    if (!hextets || hextets.length !== 8) return null;
    return hextets;
  }

  const left = parseSegmentList(doubleColonParts[0], false);
  const right = parseSegmentList(doubleColonParts[1], true);
  if (!left || !right) return null;

  const missing = 8 - (left.length + right.length);
  if (missing < 1) return null;

  return [...left, ...Array<number>(missing).fill(0), ...right];
}

export function formatIpv4Number(ipNum: number): string {
  const unsigned = ipNum >>> 0;
  return [
    (unsigned >>> 24) & 0xff,
    (unsigned >>> 16) & 0xff,
    (unsigned >>> 8) & 0xff,
    unsigned & 0xff,
  ].join(".");
}

export function getIpFamily(input: string): 4 | 6 | null {
  const trimmed = input.trim();
  if (!trimmed || trimmed.includes("%")) return null;
  if (parseStrictIpv4(trimmed) !== null) return 4;
  if (parseIpv6(trimmed) !== null) return 6;
  return null;
}

export function normalizeIp(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed || trimmed.length > 45) return null;

  const ipv4 = parseStrictIpv4(trimmed);
  if (ipv4 !== null) {
    return formatIpv4Number(ipv4);
  }

  const clean =
    trimmed.startsWith("[") && trimmed.endsWith("]")
      ? trimmed.slice(1, -1)
      : trimmed;
  const ipv6 = parseIpv6(clean);
  if (ipv6 !== null) {
    return ipv6.map((h) => h.toString(16)).join(":");
  }

  return null;
}

function inIpv4Cidr(ipNum: number, base: number, prefix: number): boolean {
  const mask = prefix === 0 ? 0 : (~0 << (32 - prefix)) >>> 0;
  return ((ipNum & mask) >>> 0) === ((base & mask) >>> 0);
}

const BLOCKED_IPV4_CIDRS: Array<[number, number]> = [
  [0x00000000, 8], // 0.0.0.0/8 - Unspecified / "This network"
  [0x0a000000, 8], // 10.0.0.0/8 - RFC 1918 private
  [0x64400000, 10], // 100.64.0.0/10 - RFC 6598 CGNAT / shared address space
  [0x7f000000, 8], // 127.0.0.0/8 - Loopback
  [0xa9fe0000, 16], // 169.254.0.0/16 - Link-local & cloud IMDS metadata
  [0xac100000, 12], // 172.16.0.0/12 - RFC 1918 private
  [0xc0000000, 24], // 192.0.0.0/24 - IETF protocol assignments
  [0xc0000200, 24], // 192.0.2.0/24 - TEST-NET-1
  [0xc0586300, 24], // 192.88.99.0/24 - Deprecated 6to4 relay anycast
  [0xc0a80000, 16], // 192.168.0.0/16 - RFC 1918 private
  [0xc6120000, 15], // 198.18.0.0/15 - Benchmarking
  [0xc6336400, 24], // 198.51.100.0/24 - TEST-NET-2
  [0xcb007100, 24], // 203.0.113.0/24 - TEST-NET-3
  [0xe0000000, 4], // 224.0.0.0/4 - Multicast
  [0xf0000000, 4], // 240.0.0.0/4 - Reserved & broadcast
];

export function isBlockedIpv4Number(ipNum: number): boolean {
  const unsigned = ipNum >>> 0;
  return BLOCKED_IPV4_CIDRS.some(([base, prefix]) =>
    inIpv4Cidr(unsigned, base, prefix)
  );
}

export function isBlockedIpv6Hextets(h: number[]): boolean {
  if (h.length !== 8) return true;

  // Allow ONLY IANA Global Unicast space (2000::/3).
  // This fail-closed check automatically blocks ::/96 (::, ::1, IPv4-compatible),
  // ::ffff:0:0/96 (IPv4-mapped), ::ffff:0:0:0/96 (IPv4-translated),
  // 64:ff9b::/96 & 64:ff9b:1::/48 (NAT64), 100::/64 (discard),
  // fc00::/7 (ULA), fe80::/10 (link-local), fec0::/10 (site-local),
  // ff00::/8 (multicast), and all unallocated/reserved IPv6 prefixes.
  if ((h[0] & 0xe000) !== 0x2000) {
    return true;
  }

  // Special-use / tunneling / non-routable blocks inside 2000::/3:
  // 2001::/32 — Teredo (RFC 4380)
  if (h[0] === 0x2001 && h[1] === 0x0000) return true;

  // 2001:2::/48 — Benchmarking (RFC 5180)
  if (h[0] === 0x2001 && h[1] === 0x0002 && h[2] === 0x0000) return true;

  // 2001:10::/28 & 2001:20::/28 — ORCHID / ORCHIDv2
  if (
    h[0] === 0x2001 &&
    ((h[1] & 0xfff0) === 0x0010 || (h[1] & 0xfff0) === 0x0020)
  ) {
    return true;
  }

  // 2001:db8::/32 — Documentation (RFC 3849)
  if (h[0] === 0x2001 && h[1] === 0x0db8) return true;

  // 2002::/16 — 6to4 (RFC 3056)
  if (h[0] === 0x2002) return true;

  // 3fff::/20 — Documentation (RFC 9637)
  if (h[0] === 0x3fff && (h[1] & 0xf000) === 0x0000) return true;

  return false;
}

export function isPublicRoutableIp(ip: string): boolean {
  const trimmed = ip.trim();
  if (!trimmed || trimmed.includes("%")) return false;

  const ipv4 = parseStrictIpv4(trimmed);
  if (ipv4 !== null) {
    return !isBlockedIpv4Number(ipv4);
  }

  const ipv6 = parseIpv6(trimmed);
  if (ipv6 !== null) {
    return !isBlockedIpv6Hextets(ipv6);
  }

  return false;
}
