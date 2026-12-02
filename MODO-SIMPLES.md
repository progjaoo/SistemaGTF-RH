# Modo simples — Controle de Almoços

Substitui o "PEGUEI / NÃO PEGUEI" do grupo de WhatsApp. São três perfis, cada um com poucas telas.

## Colaborador (`/colaborador/`, app instalável)
- Entra uma vez com nome + código de 6 dígitos. "Manter conectado" já vem marcado e vale 30 dias.
- Hoje: dois botões, **PEGUEI** e **NÃO PEGUEI**. Dá para trocar até o fim do dia.
- Vê o mês: quantos almoços, total descontado (CLT R$ 8,50 / PJ R$ 12,50) e o saldo da cesta, se o valor estiver configurado.
- Para marcar um dia que já passou, precisa informar o motivo.
- **Isso está errado** abre uma contestação; a resposta da gestora aparece no próprio dia.
- Se a gestora ajustar um dia, o colaborador vê quem ajustou e o motivo. Ninguém altera nada em silêncio.
- Lembrete opcional às 14:30, só para quem ainda não marcou e trabalha no dia.

## Instalar o app (texto para a gestora repassar)
- **Android (Chrome):** abra o link ou leia o QR code e toque em **Instalar app**.
- **iPhone:** abra no **Safari**, toque em **Compartilhar** → **Adicionar à Tela de Início**. Depois abra pelo ícone **GTF Almoço** e entre com o código **pelo app**, porque o login feito no Safari não passa para o app.
- Lembretes no iPhone exigem iOS 16.4 ou mais novo e o app instalado.
- Na aba Funcionários, ao gerar um código, aparece o **QR code** e o botão **Imprimir cartão** (nome, QR, código e instruções).

## Gestora (login normal)
- **Hoje:** três grupos (Sem resposta / Pegaram / Não pegaram). A gestora só age em "Sem resposta". Marcar por alguém exige motivo. No topo aparece o aviso dos meses anteriores que ainda não foram enviados ao financeiro.
- **Mês:** checklist "Antes de enviar", totais CLT/PJ, detalhe dia a dia por pessoa e **Enviar para o financeiro**.
- **Contestações**, **Funcionários** (CLT/PJ, matrícula, confirmar tipo, gerar código e QR) e **Configurações** (valores, cesta, dia de início do ciclo e prazo de envio).

## Financeiro (perfil `FINANCEIRO`)
- Abre direto no mês que está esperando conferência.
- **Aprovar e fechar** ou **Devolver** com um apontamento, que aparece para a gestora.
- Baixa a planilha aprovada de cada versão.

## Ciclo do mês
**Aberto → Em conferência → Fechado**
- **O mês abre sozinho:** no primeiro acesso do dia e por um agendamento às 00:10. O mês anterior continua aberto para ajustes até ser enviado.
- **Enviar exige o checklist limpo:**
  - o mês já terminou;
  - nenhum dia sem resposta (resolvido com motivo, inclusive em lote);
  - nenhuma contestação aberta;
  - tipo CLT/PJ confirmado para todos.

  Também aparecem alertas, sem bloquear: admitidos e desligados, quem não pegou nenhum almoço e quem teve o valor alterado no mês.
- **Em conferência:** ninguém altera as marcações. Uma contestação nova devolve o mês para a gestora automaticamente.
- **Quem enviou não aprova.** Só o Admin pode enviar e aprovar sozinho, e isso fica marcado na planilha.
- **Aprovar grava uma versão imutável:** snapshot com código de conferência (hash SHA-256). Reabrir (só RH/Admin, com motivo) cria a versão seguinte, e as anteriores continuam disponíveis para baixar.
- **Planilha com 3 abas:** Resumo (com matrícula e situação), Dia a dia e Ajustes e contestações. Antes de aprovada, o arquivo sai como "PRÉVIA — NÃO APROVADO".

## Pagamento ao restaurante (Cafu Gourmet)
- Os colaboradores são **descontados todas as semanas**. Com a alternância ligada (**Configurações → Pagamento ao restaurante**), a empresa paga o restaurante só nas semanas **sim**; a semana **não** compensa o 1º mês do contrato.
- **Semana:** vai de segunda a domingo. Informe a segunda-feira da primeira semana paga; a prévia mostra as próximas semanas.
- **Fechamento:** mostra, por semana e no total, o descontado, o valor a pagar ao restaurante, a compensação e o acumulado. A planilha ganha a aba **Restaurante (semanas)**, sem nomes.
- **Exceções:** feriado ou acordo pontual se resolvem com o botão **Inverter** na semana (motivo obrigatório). Meses aprovados não mudam.

## Regras
- Só **PEGUEI** é descontado. "Sem resposta" não é descontado.
- Cada almoço guarda o valor do dia em que foi marcado. Mudar o preço depois não muda o passado.
- **Corrigir o tipo CLT/PJ recalcula** os almoços dos meses ainda abertos (o tipo estava errado desde o início). Meses em conferência ou fechados não mudam.
- O ciclo começa no dia 1 (mês do calendário) por padrão. Para usar 06→05, mude em Configurações antes de começar um mês novo.
- Todas as ações ficam no `AuditLog`.
- RH/Admin ainda acessam as telas antigas pelo botão **Modo completo**. O portal antigo continua em `/colaborador/completo`.

## Rodar local
```bash
docker run -d --name almoco-pg -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=sistema_rh -p 5440:5432 postgres:16-alpine
cd backend && cp .env.example .env   # ajuste DATABASE_URL para a porta 5440
npx prisma migrate deploy && npm run seed && npm run seed:demo   # demo: só local
npm run dev                          # API em :3333
cd ../frontend && npm run dev -- --port 5288
```
Os códigos dos funcionários de demonstração estão em `backend/prisma/seed-demo-simples.ts`.

## Teste ponta a ponta em Docker (igual à Vercel)
O frontend e a API ficam no mesmo endereço, com `/api` repassado pelo Nginx.
```bash
docker compose -f docker-compose.e2e.yml up -d --build
docker compose -f docker-compose.e2e.yml exec -T api npx tsx prisma/seed.ts
docker compose -f docker-compose.e2e.yml exec -T -e NODE_ENV=development api npx tsx prisma/seed-demo-simples.ts
# Ensaiar um fechamento completo (mês inteiro com problemas de propósito):
docker compose -f docker-compose.e2e.yml exec -T -e NODE_ENV=development api npx tsx prisma/seed-demo-mes.ts 2026-11
```
- App: http://localhost:8088
- Portal: http://localhost:8088/colaborador/

**Roteiro do ensaio** (resultado esperado: **R$ 900,00**, CLT R$ 425,00 · PJ R$ 462,50 → R$ 475,00 depois da devolução):
1. Gestora → Hoje → "Abrir o mês" de novembro. O checklist mostra:
   - Carla com 3 dias sem resposta;
   - a contestação da Ana;
   - os 5 tipos de contrato não confirmados.
2. Resolva a Carla ("Não veio trabalhar"), troque o Diego para **PJ** (recalcula 21 almoços), confirme os tipos, responda a Ana e **Envie**.
3. Financeiro → **Devolver** ("Bruno diz que pegou no dia 05").
4. Gestora → marque o Bruno no dia 05 como Pegou, com motivo, e envie de novo.
5. Financeiro → **Aprovar e fechar** e baixe a planilha v1.
6. Confira à mão um CLT e um PJ (dias × valor) contra a aba Dia a dia.

## Checklist para produção (Vercel)
1. **Migrações no banco de produção, antes do deploy.** O build da Vercel não roda migrações:
   `DATABASE_URL="<url de produção>" npx --prefix backend prisma migrate deploy --schema backend/prisma/schema.prisma`
   Elas adicionam colunas e tabelas (AppSettings, MealDispute, MonthCycle, MonthCycleVersion) e não apagam dados.
2. **Node:** em Project Settings → Node.js Version, use 22.x ou 24.x. O Node 20 não é mais aceito na Vercel.
3. **Variáveis de ambiente:**
   - `DATABASE_URL`, `JWT_SECRET` e `CORS_ORIGIN`;
   - `CRON_SECRET`, que a Vercel envia nos agendamentos; sem ele, a abertura automática por agendamento e o lembrete não rodam;
   - `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` e `VAPID_CONTACT`: gere uma vez com `npx web-push generate-vapid-keys` e nunca coloque no Git.
4. **Agendamentos** (`vercel.json`): `/api/cron/month-open` às 03:10 UTC (00:10 em São Paulo) e `/api/cron/push-reminders` às 17:30 UTC (14:30). Os dois aceitam `GET`, que é o que a Vercel envia.
5. **Seeds:** não rode nenhum seed em produção. O `seed.ts` redefine as senhas de RH, Gestora e TI. Crie o usuário do Financeiro pela tela de Usuários (login de RH → Modo completo → Usuários).
6. **Depois do deploy:** em Funcionários, confira e **confirme o tipo CLT/PJ** de cada pessoa e preencha a matrícula, se o financeiro usar.
7. **Teste nos celulares** (no Preview, com HTTPS): instalar no Android e no iPhone, entrar, ativar o lembrete e marcar um almoço.

## API (`/api/simples`)
| Rota | Quem |
|---|---|
| `GET /me`, `POST /me/mark`, `POST /me/disputes` | colaborador (token do portal) |
| `GET /day`, `POST /day/mark`, `POST /day/mark-batch`, `GET /disputes`, `POST /disputes/:id/resolve` | gestora, RH, admin |
| `GET /month`, `GET /months`, `GET /month/export[?version=N]` | + financeiro |
| `POST /month/send` | gestora, RH, admin |
| `POST /month/approve`, `POST /month/return` | financeiro, RH, admin (quem enviou não aprova, exceto admin) |
| `POST /month/reopen` | RH, admin |
| `POST /month/close` | desativado (410) |
| `GET/PUT /settings`, `GET/POST/PUT /employees`, `POST /employees/confirm-contracts`, `POST /employees/:id/code` | gestora, RH, admin |
| `GET/POST /api/cron/month-open`, `GET/POST /api/cron/push-reminders` | Vercel Cron (`Authorization: Bearer CRON_SECRET`) |
