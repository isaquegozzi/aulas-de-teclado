import { SignJWT } from "jose/jwt/sign";
import { jwtVerify } from "jose/jwt/verify";

export const COOKIE_NAME = "auth_token";
export const MIN_PROD_SESSION_SECRET_LENGTH = 32;

const DEV_FALLBACK_SECRET =
  "dev-only-insecure-session-secret-do-not-use-in-production";

const FORBIDDEN_PROD_SECRETS = new Set([
  "dev-secret",
  "gerar-comprida-e-aleatoria",
  "gerar-comprida-e-aleatoria-com-32-chars-min",
  "changeme",
  "secret",
  DEV_FALLBACK_SECRET,
]);

export type SessionPayload = {
  name: string;
  role: "professor";
};

export function getSessionSecret(): Uint8Array {
  const secret = process.env.SESSION_SECRET?.trim();

  if (process.env.NODE_ENV === "production") {
    if (
      !secret ||
      secret.length < MIN_PROD_SESSION_SECRET_LENGTH ||
      FORBIDDEN_PROD_SECRETS.has(secret.toLowerCase())
    ) {
      throw new Error(
        `SESSION_SECRET ausente, curto (< ${MIN_PROD_SESSION_SECRET_LENGTH} caracteres) ou inseguro em produção. Defina uma chave aleatória forte com pelo menos ${MIN_PROD_SESSION_SECRET_LENGTH} caracteres.`
      );
    }
    return new TextEncoder().encode(secret);
  }

  return new TextEncoder().encode(secret || DEV_FALLBACK_SECRET);
}

export async function signSessionToken(
  payload: SessionPayload
): Promise<string> {
  return new SignJWT(payload)
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("30d")
    .sign(getSessionSecret());
}

export async function verifySessionToken(
  token: string
): Promise<SessionPayload | null> {
  if (!token) return null;

  try {
    const { payload } = await jwtVerify(token, getSessionSecret(), {
      algorithms: ["HS256"],
    });
    if (
      typeof payload.name !== "string" ||
      payload.name.trim().length === 0 ||
      payload.role !== "professor"
    ) {
      return null;
    }
    return { name: payload.name, role: "professor" };
  } catch {
    return null;
  }
}
