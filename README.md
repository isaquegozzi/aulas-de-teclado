# Aulas de Teclado

Aplicação web (PWA) para gestão de aulas particulares de teclado/piano: agenda semanal, cadastro de alunos, histórico de materiais ensinados, créditos de reposição, controle financeiro mensal e lembretes automáticos por notificação push.

**Stack:** Next.js 14 (App Router) · React 18 · TypeScript · Prisma 7 · PostgreSQL · Tailwind CSS · Web Push (VAPID) · JWT (`jose`)

---

## Funcionalidades

- **Agenda semanal:** grade de 7 dias com navegação por semana, status da aula (agendada, concluída, cancelada, falta, reposição), valor e marcação de pagamento.
- **Alunos:** cadastro completo com nível, valor por aula, histórico de aulas, reposições pendentes e assinatura de notificações push por dispositivo.
- **Materiais:** registro do repertório/conteúdo ensinado, filtro por aluno, busca e ranking dos materiais mais utilizados.
- **Reposições:** controle de créditos pendentes/utilizados e agendamento direto na agenda.
- **Finanças:** fechamento mensal com totais recebidos e a receber, resumo por aluno e quitação rápida por aula.
- **Notificações push e lembrete automático:** Service Worker com assinatura VAPID e rota de cron diária (`vercel.json`, 09:00 UTC) para avisar sobre aulas do dia seguinte, removendo inscrições expiradas (`404`/`410`).
- **Mobile-first / PWA:** instalável no celular, com barra lateral no desktop, dock inferior no mobile e tabelas adaptadas em cartões.

---

## Estrutura do projeto

```text
app/        # Páginas do App Router e rotas de API REST
components/ # Telas interativas, modais, sidebar e dock mobile
lib/        # Autenticação (bcrypt + JWT httpOnly), PrismaPg client e Web Push
prisma/     # Schema PostgreSQL (Student, Lesson, MakeUpCredit, Payment, PushSubscription) e migrações
public/     # Service Worker, manifest PWA e ícones
scripts/    # Utilitário para gerar hash bcrypt da senha de acesso
```

---

## Como executar

### Pré-requisitos

- Node.js 18+ e npm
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
| `SESSION_SECRET` | Segredo para assinatura JWT da sessão |
| `ADMIN_PASSWORD_HASH` | Hash bcrypt da senha de administrador |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` | Par de chaves Web Push |
| `VAPID_SUBJECT` | Contato `mailto:` para Web Push |
| `CRON_SECRET` | Token Bearer da rota `/api/cron/reminders` |

3. Aplique as migrações e inicie o servidor:

```bash
npm run db:deploy
npm run dev
```

Acesse `http://localhost:3000/login`.

---

## Estado atual e próximos passos

As 8 telas principais, o fluxo PWA e o envio de lembretes push via cron estão implementados. Próximas melhorias planejadas:

- Aplicar validação de sessão (`requireSession`) em todas as rotas de API e endurecer `SESSION_SECRET` / `CRON_SECRET` obrigatórios em produção.
- Adicionar suíte de testes automatizados e expor a chave pública VAPID via variável de ambiente.
- Integrar o modelo `Payment` às telas de finanças e gerar créditos de reposição automaticamente ao marcar falta.

## Licença

[MIT](LICENSE)
