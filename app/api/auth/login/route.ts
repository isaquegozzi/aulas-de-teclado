import { NextRequest, NextResponse } from "next/server";
export const dynamic = "force-dynamic";
import bcrypt from "bcryptjs";
import { createSession } from "@/lib/auth";
import { readJsonBody } from "@/lib/api-errors";
import { getClientIp, loginRateLimiter } from "@/lib/rate-limit";

export async function POST(req: NextRequest) {
  const clientIp = getClientIp(req.headers, { directIp: req.ip });
  const rateCheck = loginRateLimiter.check(clientIp);
  if (!rateCheck.allowed) {
    return NextResponse.json(
      {
        error: "Muitas tentativas de login. Tente novamente em alguns minutos.",
      },
      {
        status: 429,
        headers: { "Retry-After": String(rateCheck.retryAfterSeconds) },
      }
    );
  }

  const parsed = await readJsonBody<{ password?: unknown }>(req);
  if (!parsed.ok) return parsed.response;
  const password =
    typeof parsed.data.password === "string" ? parsed.data.password : "";

  const adminHash = process.env.ADMIN_PASSWORD_HASH?.trim();
  if (!adminHash) {
    return NextResponse.json(
      { error: "Autenticação não configurada no servidor." },
      { status: 500 }
    );
  }

  if (!password || !(await bcrypt.compare(password, adminHash))) {
    loginRateLimiter.recordFailure(clientIp);
    return NextResponse.json({ error: "Senha incorreta" }, { status: 401 });
  }

  try {
    const response = await createSession({
      name: "Professor",
      role: "professor",
    });
    loginRateLimiter.reset(clientIp);
    return response;
  } catch {
    return NextResponse.json(
      { error: "Configuração de sessão inválida no servidor." },
      { status: 500 }
    );
  }
}
