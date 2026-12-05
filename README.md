# Aulas de Teclado

Aplicação web (PWA) para gestão de aulas particulares de teclado/piano: agenda semanal, cadastro de alunos, histórico de materiais ensinados, créditos de reposição, controle financeiro mensal e lembretes automáticos por notificação push.

**Stack:** Next.js 14 (App Router) · React 18 · TypeScript · Prisma 7 · PostgreSQL · Tailwind CSS · Web Push (VAPID) · JWT (`jose`) · Vitest · GitHub Actions

---

## Funcionalidades

- **Agenda semanal:** grade de 7 dias com navegação por semana, status da aula (agendada, concluída, cancelada, falta, reposição), valor e marcação de pagamento.
- **Alunos:** cadastro completo com nível, valor por aula, filtro por status (`Ativo`/`Inativo`), arquivamento seguro para alunos com histórico vinculado (preservando aulas, reposições e pagamentos), histórico de aulas e assinatura de notificações push por dispositivo.
- **Materiais:** registro do repertório/conteúdo ensinado, filtro por aluno, busca e ranking dos materiais mais utilizados.
- **Reposições:** controle de créditos pendentes/utilizados e agendamento direto na agenda.
- **Finanças:** fechamento mensal com totais recebidos e a receber, resumo por aluno e quitação rápida por aula.
- **Notificações push e lembrete automático:** Service Worker com assinatura VAPID (via variável de ambiente `NEXT_PUBLIC_VAPID_PUBLIC_KEY`), descadastro de dispositivo com remoção no banco e rota de cron diária (`vercel.json`, 09:00 UTC) que remove inscrições expiradas (`404`/`410`).
- **Mobile-first / PWA:** instalável no celular, com barra lateral no desktop, dock inferior no mobile e tabelas adaptadas em cartões.

---

## Segurança

- **Defesa em profundidade nas rotas:** `middleware.ts` protege páginas e endpoints `/api/*` no edge, enquanto cada Route Handler privado valida novamente a sessão via `requireApiSession()`.
- **Sessão JWT fail-closed:** tokens `HS256` (`jose`) em cookie `httpOnly`, `SameSite=Lax` e `Secure` em produção. Em produção, a aplicação falha fechado se `SESSION_SECRET` estiver ausente ou usar valores de exemplo.
- **Cron protegido por segredo obrigatório:** `/api/cron/reminders` falha fechado (`503`) se `CRON_SECRET` não estiver definido e valida `Authorization: Bearer <CRON_SECRET>` com comparação em tempo constante (`timingSafeEqual`).
- **Rate limiting no login:** `POST /api/auth/login` aplica bloqueio temporário por IP (`429 Too Many Requests` + `Retry-After`) após 5 tentativas inválidas em 15 minutos, resetando após login bem-sucedido (em memória por instância; para escala multi-instância recomenda-se complementar com Redis/WAF).
- **Headers de segurança e privacidade de dados:** `next.config.mjs` aplica `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy` e `Permissions-Policy`; as consultas de inscrições push omitem chaves criptográficas (`p256dh`/`auth`) das respostas de API.

---

## Estrutura do projeto

```text
app/                # Páginas do App Router e rotas de API REST
components/         # Telas interativas, modais, sidebar e dock mobile
lib/                # Autenticação (bcrypt + JWT), rate limiting, PrismaPg client e Web Push
middleware.ts       # Proteção no edge para páginas e rotas /api/*
prisma/             # Schema PostgreSQL (Student, Lesson, MakeUpCredit, Payment, PushSubscription) e migrações
public/             # Service Worker, manifest PWA e ícones
scripts/            # Utilitário para gerar hash bcrypt da senha de acesso
tests/              # Suíte de testes automatizados (Vitest)
.github/workflows/  # Pipeline de CI (lint, typecheck, test e build)
```

---

## Como executar

### Pré-requisitos

- Node.js 20+ e npm
- Banco PostgreSQL acessível (local ou Neon/Supabase)

### Instalação

```bash
npm install
cp .env.example .env
```

1. Gere as chaves VAPID e o hash da senha de acesso:

```bash
npx web-push generate-vapid-keys
npm run hash:password -- SUA-SENHA
```

2. Preencha as variáveis em `.env`:

| Variável | Descrição |
| :--- | :--- |
| `DATABASE_URL` | String de conexão PostgreSQL |
| `SESSION_SECRET` | Segredo aleatório para assinatura JWT da sessão (obrigatório em produção) |
| `ADMIN_PASSWORD_HASH` | Hash bcrypt da senha de administrador |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` | Par de chaves Web Push no servidor |
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY` | Mesma chave pública VAPID exposta ao navegador para assinatura push |
| `VAPID_SUBJECT` | Contato `mailto:` para Web Push |
| `CRON_SECRET` | Token Bearer obrigatório da rota `/api/cron/reminders` |

3. Aplique as migrações e inicie o servidor:

```bash
npm run db:deploy
npm run dev
```

Acesse `http://localhost:3000/login`.

---

## Qualidade, testes e CI

```bash
npm run lint       # Verificação ESLint (Next.js + TypeScript)
npm run typecheck  # Checagem estrita de tipos TypeScript (tsc --noEmit)
npm test           # Suíte Vitest (auth, middleware, proteção das APIs, cron, domínio e push)
npm run build      # Build de produção Next.js
```

O workflow [`.github/workflows/ci.yml`](.github/workflows/ci.yml) executa `db:generate`, `lint`, `typecheck`, `test` e `build` automaticamente em pushes e pull requests na branch `main`.

---

## Estado atual e próximos passos

As 8 telas principais, o fluxo PWA, o envio de lembretes push via cron, a proteção de ponta a ponta das APIs e a suíte automatizada de testes + CI estão implementados. Próximas melhorias planejadas:

- Integrar o modelo `Payment` às telas de finanças com múltiplos lançamentos e métodos de pagamento.
- Gerar créditos de reposição automaticamente ao marcar uma aula como falta.
- Evoluir o rate limiting de login para armazenamento distribuído (ex.: Redis/Upstash ou Vercel WAF) em produção.

## Licença

[MIT](LICENSE)
