import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import {
  COOKIE_NAME,
  SessionPayload,
  getSessionSecret,
  signSessionToken,
  verifySessionToken,
} from "@/lib/session-token";

export {
  COOKIE_NAME,
  getSessionSecret,
  signSessionToken,
  verifySessionToken,
};
export type { SessionPayload };

export async function createSession(payload: SessionPayload) {
  const token = await signSessionToken(payload);

  const res = NextResponse.json({ ok: true });
  res.cookies.set(COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  });
  return res;
}

export async function destroySession() {
  const res = NextResponse.json({ ok: true });
  res.cookies.set(COOKIE_NAME, "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
  return res;
}

export async function getSession(): Promise<SessionPayload | null> {
  const cookieStore = cookies();
  const token = cookieStore.get(COOKIE_NAME)?.value;
  if (!token) return null;

  return verifySessionToken(token);
}

export async function requireSession(): Promise<SessionPayload | null> {
  return getSession();
}

export async function requireApiSession(): Promise<
  | { session: SessionPayload; response: null }
  | { session: null; response: NextResponse }
> {
  const session = await requireSession();
  if (!session) {
    return {
      session: null,
      response: NextResponse.json(
        { error: "Não autenticado" },
        { status: 401 }
      ),
    };
  }
  return { session, response: null };
}
