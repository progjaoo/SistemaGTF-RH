# Plano 004 — PWA completo (iOS e Android) + abertura automática e fechamento conferido do mês

Criado em 2026-12-02. Status: **implementado e validado localmente em 2026-12-02** (falta o teste em iPhone/Android reais no Preview da Vercel, ver abaixo).

O plano tem duas partes independentes:
- **Parte A — PWA (Etapas 0 a 8):** instalar o portal no celular, lembrete e atualização.
- **Parte B — Ciclo do mês (Etapas 9 a 14):** o mês novo abre sozinho, e o fechamento é feito em conjunto pela gestora e pelo financeiro.

- **Agente responsável:** Parte A, frontend (portal `/colaborador`), porque quase tudo acontece no manifesto, no service worker e na tela do portal. Parte B, backend-dados, porque muda o modelo de dados, as regras de trava e a planilha.
- **Apoio:** qa (roteiro em iPhone e Android reais e simulação de um fechamento completo), frontend (telas da Parte B) e revisor-seguranca (sessão de 30 dias, chaves VAPID, `CRON_SECRET` e permissões por perfil no fechamento).
- Este repositório ainda não tem `AGENTS.md`, `docs/` nem `agents/`. Os papéis acima são só rótulos; a estrutura SDD completa pode virar uma tarefa separada.

Base: `MODO-SIMPLES.md`, `PLANS/plan-003-ativacao-portal-pwa-precos.md` (criou o PWA do portal antigo), o código atual (`frontend/vite.config.ts`, `frontend/src/sw.ts`, `frontend/src/main.tsx`, `frontend/index.html`, `frontend/src/pages/SimplePortalPage`, `backend/src/services/push.ts`, `backend/src/routes/cron.ts`, `vercel.json`) e o pedido do usuário (no fim).

## Objetivo

1. Qualquer funcionário consegue **instalar o portal na tela inicial**: no Android com um botão "Instalar app"; no iPhone com instruções passo a passo ("Compartilhar → Adicionar à Tela de Início") e o ícone correto.
2. O app instalado **abre direto em `/colaborador/`, em tela cheia**, com a cor e o ícone do GTF, e **mantém o login** (sem pedir o código toda vez).
3. Quem ativar o lembrete recebe **uma notificação por dia útil**, só se ainda não marcou o almoço. Funciona no Android e no iPhone com o app instalado (iOS 16.4 ou mais novo).
4. O app **se atualiza sozinho** a cada deploy e avisa com clareza quando está sem internet.
5. **O mês novo abre sozinho** no primeiro dia do ciclo, sem ninguém clicar em nada. O mês anterior continua aberto para ajustes até ser enviado ao financeiro.
6. **O fechamento vira um processo de duas pessoas:** a gestora confere e envia; o financeiro revisa e aprova (ou devolve com apontamentos). Só com as duas etapas o mês fica fechado, e a planilha final traz **todos os funcionários** com dados conferidos.

## Fora do escopo

- App nativo ou publicação na Play Store / App Store (TWA, Capacitor). Pode ser um plano futuro.
- Marcar almoço sem internet com envio posterior (fila offline). A marcação continua exigindo conexão; ver D4.
- PWA para o painel da gestora e do financeiro. Eles continuam usando o navegador.
- Mudanças nas regras de cálculo do desconto (CLT R$ 8,50 / PJ R$ 12,50 e só PEGUEI desconta).
- Integração automática com folha de pagamento ou ERP. O financeiro continua recebendo a planilha.

## Estado atual (diagnóstico)

O que **já existe** (vindo do plano 003) e será reaproveitado:
- `vite-plugin-pwa` em modo `injectManifest`, com manifesto `GTF - Controle de Almoços`, `display: standalone`, `scope` e `start_url` em `/colaborador/`.
- Ícones `pwa-192.png`, `pwa-512.png` e `maskable-512.png`, gerados por `scripts/gen-pwa-icons.mjs` (usa `sharp`).
- `sw.ts` com precache, rotas `/api/` sempre na rede e os eventos `push` e `notificationclick`.
- Backend de push: tabela `PushSubscription`, rotas `/employee-portal/:id/push/*`, `sendLunchReminders()` e `POST /api/cron/push-reminders`, protegida por `CRON_SECRET`.
- Componente `PushReminderToggle` e utilitários `utils/push.ts`, que só o portal antigo usa.

O que **falta ou está errado**:

| # | Problema | Efeito |
| --- | --- | --- |
| P1 | O portal novo (`SimplePortalPage`) não tem botão de instalar nem instruções para o iPhone | Ninguém instala |
| P2 | `index.html` não tem `apple-touch-icon`, `theme-color` nem as metas `apple-mobile-web-app-*` | No iPhone, o atalho fica com imagem genérica e barra branca |
| P3 | O link divulgado é `/colaborador` (sem barra), mas o escopo do app é `/colaborador/` | O Chrome pode não oferecer a instalação |
| P4 | O manifesto está com `lang: "en"` e sem `id`, `description` e `orientation` | Identidade fraca; o `id` evita instalações duplicadas |
| P5 | O portal novo perdeu o botão do lembrete | Ninguém ativa o push |
| P6 | **O cron da Vercel faz `GET`, mas a rota é `POST`** | O lembrete nunca dispara em produção |
| P7 | `sendLunchReminders` envia para todos os inscritos se existir um `BillingPeriod` aberto | No modo simples, avisa quem já marcou e também em dia de folga |
| P8 | `main.tsx` registra o SW com `registerType: "prompt"`, mas não existe tela de "nova versão" | O funcionário pode ficar preso numa versão antiga |
| P9 | No iPhone, o app instalado **não compartilha o login do Safari** | Quem entra no Safari e depois instala precisa digitar o código de novo |
| P10 | "Manter conectado" vem desmarcado | No app instalado, a sessão de 8 horas obriga a digitar o código todo dia |
| P11 | Não há aviso de "sem internet" | O botão falha com um erro genérico |

Diagnóstico da **Parte B** (ciclo do mês), conferido em `backend/src/services/simple-mode.ts` e `backend/src/routes/simple.ts`:

| # | Problema | Efeito |
| --- | --- | --- |
| M1 | O mês não "abre": o período (`BillingPeriod`) só é criado na primeira marcação (`ensurePeriodFor`) | No dia 1, a aba Mês fica vazia, as telas antigas não têm período e o lembrete push (que hoje exige período aberto) não dispara |
| M2 | O fechamento tem só um estado: existe ou não existe uma linha em `MonthClose` | Não há "em conferência"; o financeiro só vê o resultado depois de fechado |
| M3 | A gestora pode fechar **sozinha** e com `force`, mesmo com dias sem resposta | O financeiro recebe números que ninguém conferiu |
| M4 | Fechar não exige contestações respondidas | Uma reclamação aberta pode ficar fora do valor final |
| M5 | Todos os funcionários nascem como **CLT**, e ninguém confirma o tipo de contrato | Um PJ cadastrado errado é descontado R$ 8,50 em vez de R$ 12,50 |
| M6 | Reabrir **apaga** o `MonthClose` (e o snapshot) | Perde-se o registro do que foi entregue ao financeiro |
| M7 | A planilha tem só o resumo por pessoa | O financeiro não consegue conferir dia a dia nem ver os ajustes da gestora |
| M8 | O snapshot não tem versão nem conferência | Não dá para provar que a planilha baixada é a mesma que foi aprovada |
| M9 | Funcionários admitidos ou desligados no meio do mês não são destacados | São fáceis de esquecer na conferência |

## Decisões

| # | Pergunta | Recomendação |
| --- | --- | --- |
| D1 | Horário do lembrete | **Manter 14:30 (horário de São Paulo)**, que já é o horário do código atual. Depois, se a gestora pedir, dá para mover para Configurações. |
| D2 | Quem recebe o lembrete | **Só quem ainda não respondeu hoje e trabalha hoje** (jornada e admissão), e só se o mês não estiver fechado. |
| D3 | "Manter conectado" no portal | **Vir marcado por padrão.** No app instalado, ter que digitar o código todo dia leva ao abandono. O token continua restrito ao próprio funcionário, e a gestora pode revogar o acesso gerando um novo código. |
| D4 | Funcionamento offline | **O app abre offline** (a interface fica em cache) e mostra "Sem internet: conecte para marcar". **Não guardar a marcação para enviar depois**, porque a auditoria depende do horário real e de o servidor validar o mês. |
| D5 | Atualização | **Atualizar sozinho** (`autoUpdate`, `skipWaiting` e `clientsClaim`) e recarregar a tela na próxima vez que o app abrir. O portal é simples e não tem formulário longo que possa se perder. |
| D6 | Cron na Vercel | **Manter `crons` no `vercel.json`** (continua funcionando) e fazer a rota aceitar `GET`, mantendo o `CRON_SECRET`. Migrar para Vercel Schedules só se for necessário. |
| D7 | Divulgação do link | **QR code no diálogo "Código de …"** (aba Funcionários), apontando para `/colaborador/`. A gestora entrega o código e a pessoa escaneia na hora. Exige uma dependência pequena (`qrcode`). |
| D8 | Onde testar no celular | **Num deploy de Preview da Vercel (HTTPS)**, com um iPhone e um Android reais. Instalação e push exigem HTTPS; `localhost` só vale no próprio computador. |

| D9 | Como o mês novo abre | **Dois caminhos garantem a abertura:** (a) qualquer acesso (portal, aba Hoje, cron de lembrete) cria o mês do dia se ele não existir ("abertura preguiçosa"); (b) um cron diário às 00:10 de São Paulo cria o mês no primeiro dia do ciclo. Assim a abertura não depende só do cron. |
| D10 | O que acontece com o mês anterior quando o novo abre | **Continua aberto para ajustes** (marcações atrasadas com motivo e correções da gestora) até ser enviado ao financeiro. Nada fecha sozinho: fechar é sempre uma decisão das duas pessoas. |
| D11 | Etapas do fechamento | **Aberto → Em conferência → Fechado.** A gestora envia ("Enviar para o financeiro"); o financeiro aprova ("Aprovar e fechar") ou devolve ("Devolver com apontamentos"), o que volta para Aberto. RH/Admin podem reabrir um mês fechado, com motivo. |
| D12 | O que bloqueia o envio para conferência | **Checklist obrigatório, sem `force`:** nenhum dia sem resposta (cada um resolvido pela gestora, com motivo), nenhuma contestação aberta e o tipo de contrato (CLT/PJ) confirmado para todos os funcionários do mês. Alertas que **não** bloqueiam, mas aparecem: admitidos e desligados no mês, quem não pegou nenhum almoço e quem teve o preço alterado no meio do mês. |
| D13 | O que trava em cada estado | **Em conferência:** ninguém altera marcações (funcionário e gestora), mas o funcionário ainda pode abrir "Isso está errado"; uma contestação nova devolve o mês automaticamente para Aberto e avisa as duas. **Fechado:** tudo travado. |
| D14 | Reabrir um mês fechado | **Nunca apagar.** Reabrir cria uma nova versão (v2, v3…); a versão anterior e o snapshot ficam guardados. Exige motivo e só RH/Admin podem reabrir. |
| D15 | Planilha do financeiro | **Três abas:** (1) Resumo por pessoa, como hoje, com uma coluna de matrícula se for informada; (2) Detalhe dia a dia; (3) Ajustes da gestora e contestações. No rodapé: versão, quem enviou e quem aprovou, com data e hora, e um código de conferência (hash do snapshot). |
| D16 | Identificação do funcionário na planilha | **Campo opcional "Matrícula"** no cadastro, para o financeiro cruzar com a folha. Não guardar CPF. **[PENDENTE]** Confirmar com o financeiro quais colunas a folha precisa. |
| D17 | Prazo de fechamento | **Configuração "Enviar ao financeiro até o dia X"** (padrão: dia 3 do ciclo seguinte). Depois do prazo, aparece um aviso no topo da aba Hoje para a gestora. Não bloqueia nada. |
| D18 | Mudança de modelo de dados | **Trocar `MonthClose` por `MonthCycle` + `MonthCycleVersion`** numa migração que converte as linhas existentes (`MonthClose` vira `MonthCycle` CLOSED v1). O modo simples ainda não está em produção, então a troca é segura agora. |

Sem resposta do usuário, cada decisão segue a recomendação.

## Etapas

### Etapa 0 — Linha de base (sem mudança de código)
1. No container e2e (`docker-compose.e2e.yml`), rodar o Lighthouse/DevTools → Application → Manifest em `/colaborador` e em `/colaborador/` e registrar as pendências de instalação.
2. Capturar o portal em 375px, nos temas claro e escuro.

Pronto quando: a lista de pendências do Chrome estiver anotada neste plano (seção "Mudança durante a execução").

### Etapa 1 — Manifesto, ícones e metas do iOS
1. `vite.config.ts`: adicionar ao manifesto `id: "/colaborador/"`, `lang: "pt-BR"`, `description`, `orientation: "portrait"` e `categories: ["business"]`. Manter `scope` e `start_url` com `basePath`.
2. `scripts/gen-pwa-icons.mjs`: gerar também `apple-touch-icon-180.png` (180×180, sem transparência) e `favicon-32.png`.
3. `index.html`: adicionar `<link rel="apple-touch-icon" href="/apple-touch-icon-180.png">`, `<meta name="theme-color" content="#1E8C86">`, `apple-mobile-web-app-capable`, `apple-mobile-web-app-status-bar-style` (`default`), `apple-mobile-web-app-title` ("GTF Almoço") e trocar o favicon de `/src/images/logogtf.png` para o PNG gerado.
4. Arquivos: `frontend/vite.config.ts`, `frontend/index.html`, `scripts/gen-pwa-icons.mjs`, `frontend/public/*`.

Pronto quando: o DevTools mostrar o manifesto sem avisos, "Installable" verdadeiro e os ícones 192, 512, maskable e 180 carregando.

### Etapa 2 — `/colaborador` sempre com barra (P3)
1. `vercel.json`: redirect permanente de `/colaborador` para `/colaborador/` (os redirects rodam antes dos rewrites).
2. `frontend/nginx.e2e.conf` e `frontend/nginx.conf`: `location = /colaborador { return 301 /colaborador/; }`.
3. Atualizar os textos que citam o link (diálogo de código em `PeopleTab.tsx` e `MODO-SIMPLES.md`) para `/colaborador/`.

Pronto quando: `curl -I /colaborador` retornar 301 para `/colaborador/`, tanto no container quanto no Preview.

### Etapa 3 — Instalação guiada no portal (P1, P9, P10)
1. Criar o hook `usePwaInstall()` em `frontend/src/hooks/`, que detecta:
   - se o app já está instalado (`display-mode: standalone` ou `navigator.standalone`);
   - se o navegador oferece instalação (`beforeinstallprompt`, no Android e no Chrome/Edge do desktop);
   - iPhone/iPad no Safari (UA iOS, sem `standalone`) e iPhone fora do Safari (Chrome/Instagram no iOS não instalam: pedir para abrir no Safari).
2. Criar o componente `InstallAppCard`, que aparece no topo do portal enquanto o app não está instalado:
   - **Android/Chrome:** botão "Instalar app" (`prompt()`).
   - **iPhone/Safari:** passo a passo com ícones, "1. Toque em Compartilhar · 2. Adicionar à Tela de Início · 3. Abra pelo ícone e entre com seu código".
   - **iPhone em outro navegador:** "Abra este link no Safari para instalar".
   - Botão "Agora não", que esconde o card por 7 dias (`localStorage` com try/catch).
3. Mostrar o card também **antes do login** (tela de busca do nome), com o aviso para o iPhone: "Instale primeiro e entre pelo ícone; o login do Safari não passa para o app".
4. `AccessCodeStep`: "Manter conectado" vem marcado (D3). O texto passa a ser "Manter conectado neste aparelho (30 dias)".
5. Arquivos: `frontend/src/hooks/usePwaInstall.ts`, `frontend/src/components/simple/InstallAppCard.tsx`, `frontend/src/pages/SimplePortalPage/index.tsx`, `frontend/src/components/employee-portal/AccessCodeStep.tsx`.

Pronto quando: no Chrome do desktop, o botão instala e o card some; com UA de iPhone no DevTools, aparecem as instruções; com o app instalado (`standalone`), nada aparece.

### Etapa 4 — Lembrete push no portal novo (P5, P7)
1. Reaproveitar `PushReminderToggle` no portal novo, abaixo do card "Hoje":
   - **iPhone fora do app instalado:** não mostrar o botão. Mostrar "Para receber lembretes no iPhone, instale o app" (o iOS só permite push em app instalado).
   - Pedir a permissão **só no toque do botão** (exigência do iOS).
   - Ajustar o texto para "Me lembrar às 14:30 se eu não marcar".
2. Backend `sendLunchReminders()`: trocar a exigência de `BillingPeriod` aberto pelas regras do modo simples (D2):
   - mês do dia não fechado (`isMonthClosed`);
   - funcionário ativo, com dia útil esperado hoje (`isExpectedDay`) e sem marcação hoje (`dayStatusOf` = `SEM_RESPOSTA`).
3. Payload com `url: "/colaborador/"` e `tag` por dia (evita notificação duplicada).
4. Arquivos: `frontend/src/pages/SimplePortalPage/index.tsx`, `frontend/src/components/employee-portal/PushReminderToggle.tsx`, `backend/src/services/push.ts`, `backend/tests/api/push.test.ts`.

Pronto quando: o teste de API cobrir "quem já marcou não recebe", "dia de folga não recebe" e "mês fechado não recebe", e o envio manual (`POST /api/cron/push-reminders` com o segredo) chegar ao navegador do desktop.

### Etapa 5 — Cron da Vercel funcionando (P6)
1. `cron.ts`: aceitar `GET` (o que a Vercel envia) e manter `POST` para disparo manual, ambos com `Authorization: Bearer <CRON_SECRET>`.
2. `vercel.json`: conferir `"schedule": "30 17 * * 1-6"` (14:30 em São Paulo = 17:30 UTC, sem horário de verão) e decidir se domingo fica de fora. A regra de jornada já filtra, mas assim evita invocações à toa.
3. Documentar as variáveis de produção: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_CONTACT` e `CRON_SECRET`. As chaves são geradas uma vez com `npx web-push generate-vapid-keys` e **nunca vão para o Git**.
4. Arquivos: `backend/src/routes/cron.ts`, `backend/tests/api/cron.test.ts`, `vercel.json`, `MODO-SIMPLES.md`.

Pronto quando: o teste cobrir GET sem segredo → 401, GET com segredo → 200 e POST com segredo → 200.

### Etapa 6 — Atualização automática e modo offline (P8, P11)
1. `vite.config.ts`: `registerType: "autoUpdate"`. Em `sw.ts`: `self.skipWaiting()` e `clientsClaim()`.
2. `main.tsx`: `registerSW({ immediate: true, onNeedRefresh: () => updateSW(true) })`, que recarrega ao abrir quando há versão nova. Registrar o SW **só nas rotas do portal**, para não deixar o painel da gestora com cache (opcional, confirmar na Etapa 0).
3. Fallback de navegação no SW para `/colaborador/` (`NavigationRoute` com o `index.html` do precache), para o app abrir sem rede.
4. Portal: banner "Sem internet: conecte para marcar" (`navigator.onLine` + eventos `online`/`offline`), com os botões PEGUEI/NÃO PEGUEI desabilitados enquanto estiver offline.
5. Arquivos: `frontend/vite.config.ts`, `frontend/src/sw.ts`, `frontend/src/main.tsx`, `frontend/src/pages/SimplePortalPage/index.tsx`.

Pronto quando: com DevTools → Network → Offline, o app instalado abrir e mostrar o banner, e um novo build no container ser aplicado na próxima abertura, sem limpar o cache manualmente.

### Etapa 7 — QR code para divulgar (D7)
1. Adicionar `qrcode` ao frontend. No diálogo "Código de …" (`PeopleTab.tsx`), mostrar o QR de `<origem>/colaborador/` ao lado do código.
2. Botão "Imprimir" com um cartão simples: nome, QR, código e as instruções para iPhone e Android.

Pronto quando: o QR, lido pela câmera do celular, abrir o portal na URL certa.

### Etapa 9 — Modelo do ciclo do mês (Parte B)
1. `schema.prisma`:
   - `MonthCycle { month (PK "AAAA-MM"), status OPEN|REVIEW|CLOSED, openedAt, version Int, sentAt?, sentById?, reviewedAt?, reviewedById?, returnNote?, dueDay }`.
   - `MonthCycleVersion { id, month, version, snapshot Json, snapshotHash, sentById, approvedById, createdAt, reopenReason? }`, que guarda cada versão aprovada.
   - `Employee`: `contractConfirmedAt DateTime?` e `registration String? @db.VarChar(30)` (matrícula).
   - `AppSettings`: `closeDueDay Int @default(3)`.
2. Migração que converte cada `MonthClose` existente em `MonthCycle` CLOSED + `MonthCycleVersion` v1 e só então remove `MonthClose`.
3. `simple-mode.ts`: `getOrOpenCycle(month)` (abertura preguiçosa, D9) e `cycleStatus(month)`, substituindo `isMonthClosed`. As travas passam a usar o status: **OPEN** aceita marcações; **REVIEW** e **CLOSED** recusam (D13).
4. Arquivos: `backend/prisma/schema.prisma`, nova migração, `backend/src/services/simple-mode.ts`, `backend/src/routes/simple.ts`.

Pronto quando: os testes atuais passarem com a nova trava, e um banco com `MonthClose` antigo migrar sem perder o snapshot.

### Etapa 10 — Abertura automática do mês (Parte B, M1)
1. `getOrOpenCycle` é chamado em `/me`, `/day`, `/month` e no cron do lembrete. Cria o `MonthCycle` OPEN e o `BillingPeriod` do ciclo (`ensurePeriodFor`), com registro no `AuditLog` (`SIMPLE_MONTH_OPENED`, ator "sistema").
2. Nova rota `GET /api/cron/month-open`, protegida por `CRON_SECRET`, e cron no `vercel.json` às 03:10 UTC (00:10 em São Paulo). O cron é idempotente: rodar duas vezes não cria nada a mais.
3. O lembrete push (Etapa 4) passa a usar o ciclo, e não mais o `BillingPeriod` aberto.
4. Arquivos: `backend/src/services/simple-mode.ts`, `backend/src/routes/cron.ts`, `backend/src/services/push.ts`, `vercel.json`, `backend/tests/api/cron.test.ts`, `backend/tests/api/simple.test.ts`.

Pronto quando: os testes cobrirem "primeiro acesso no dia 1 cria o mês", "cron cria uma vez só" e "ciclo 06→05 abre no dia 6", e a aba Mês mostrar o mês novo (vazio) já no primeiro dia.

### Etapa 11 — Fechamento em duas etapas na API (Parte B, M2 a M4, M6, M8)
1. `GET /simples/month/checklist?month=` devolve os bloqueios (D12) e os alertas, cada um com a lista de pessoas e dias para a gestora resolver.
2. `POST /simples/month/send` (gestora, RH, admin): exige checklist limpo e passa para REVIEW, gravando um snapshot provisório e quem enviou.
3. `POST /simples/month/approve` (financeiro, RH, admin): só em REVIEW. Grava a `MonthCycleVersion` com snapshot, hash, quem enviou e quem aprovou, e passa para CLOSED. **Quem enviou não pode aprovar o mesmo mês**, a não ser que seja Admin (registrado no log).
4. `POST /simples/month/return` (financeiro): só em REVIEW, com apontamento obrigatório. Volta para OPEN, e o apontamento aparece para a gestora.
5. `POST /simples/month/reopen` (RH, admin): só em CLOSED, com motivo. Cria a versão seguinte em OPEN e mantém as anteriores (D14).
6. Contestação nova em REVIEW devolve o mês para OPEN automaticamente, com aviso (D13).
7. Remover o `force` do fechamento antigo; `POST /month/close` passa a responder 410, apontando para o novo fluxo.
8. Arquivos: `backend/src/routes/simple.ts`, `backend/src/services/simple-mode.ts`, `backend/tests/api/simple-month-cycle.test.ts`.

Pronto quando: os testes cobrirem cada transição permitida e proibida por perfil, "enviar com dia sem resposta → 409 com a lista", "quem enviou não aprova", "reabrir mantém a v1" e "hash do snapshot bate com a planilha".

### Etapa 12 — Telas do fechamento (Parte B)
1. **Gestora, aba Mês:**
   - Selo do status (Aberto / Em conferência / Fechado v2).
   - Painel **"Antes de enviar"** com o checklist: cada bloqueio tem um link para resolver (abre o dia na aba Hoje, a contestação ou o funcionário); os alertas aparecem como lista para revisar.
   - Botão **"Enviar para o financeiro"**, habilitado só com o checklist limpo.
   - Quando o financeiro devolve, o apontamento aparece em destaque.
   - Aviso de prazo (D17) também no topo da aba Hoje.
2. **Financeiro, aba Fechamento:**
   - Lista de meses com status.
   - Em REVIEW: resumo, detalhe dia a dia por pessoa (abre ao tocar na linha), ajustes da gestora, totais CLT/PJ e os botões **"Aprovar e fechar"** e **"Devolver com apontamentos"**.
   - Histórico de versões com quem enviou, quem aprovou e a planilha de cada versão.
3. **Funcionários:** coluna "Tipo confirmado" com o botão "Confirmar CLT/PJ" e o campo Matrícula. Ação em lote "Confirmar todos" depois de revisar.
4. **Portal do colaborador:** o selo do mês mostra "Em conferência pelo financeiro" ou "Fechado". A mensagem do card Hoje se adapta a esses estados.
5. Arquivos: `frontend/src/pages/SimpleStaff/MonthTab.tsx`, novo `frontend/src/pages/SimpleStaff/FinanceTab.tsx`, `PeopleTab.tsx`, `TodayTab.tsx`, `index.tsx`, `frontend/src/simpleApi.ts`, `frontend/src/pages/SimplePortalPage/index.tsx`.

Pronto quando: um mês completo (abrir → marcar → resolver pendências → enviar → devolver → corrigir → enviar → aprovar → reabrir v2 → aprovar) for feito na interface, no container e2e, com os dois logins.

### Etapa 13 — Planilha conferível (Parte B, M7, D15, D16)
1. `/month/export` gera três abas: **Resumo** (com Matrícula), **Dia a dia** (pessoa × dia: Peguei / Não peguei / Sem resposta / valor) e **Ajustes e contestações** (data, pessoa, antes → depois, motivo e quem fez).
2. Cabeçalho e rodapé com status, versão, quem enviou e quem aprovou (data e hora) e código de conferência (os 12 primeiros caracteres do hash).
3. Em REVIEW, o arquivo leva "PRÉVIA — NÃO APROVADO" no nome e no cabeçalho.
4. Arquivos: `backend/src/routes/simple.ts` (ou `backend/src/services/simple-export.ts`), `backend/tests/api/simple-month-cycle.test.ts`.

Pronto quando: o teste ler o XLSX gerado e confirmar as três abas, a soma do Dia a dia igual ao Resumo e o hash igual ao da versão aprovada.

### Etapa 14 — Simulação de fechamento real (Parte B)
1. No container e2e, com os cinco funcionários de demonstração e dados de um mês inteiro gerados por script (`backend/prisma/seed-demo-mes.ts`, só local): incluir dias sem resposta, uma contestação, um PJ cadastrado como CLT e um desligamento no meio do mês.
2. Fazer o fechamento completo com o login da gestora e o do financeiro, e conferir à mão um funcionário CLT e um PJ (dias × valor) contra a planilha.

Pronto quando: os valores conferidos à mão baterem com a planilha aprovada, e o roteiro estiver descrito em `MODO-SIMPLES.md` para a gestora e o financeiro repetirem no primeiro mês real.

### Etapa 8 — Validação e registro (A e B)
1. Comandos: `npm --prefix backend test` (banco de teste na 5440), `npx tsc --noEmit` no backend e no frontend, `npm --prefix frontend run build` e `node scripts/vercel-build.mjs`.
2. Container e2e (`docker compose -f docker-compose.e2e.yml up -d --build web api`):
   - Chrome desktop: Lighthouse PWA e DevTools → Manifest sem avisos; instalar, abrir em janela própria, ficar offline e ver o banner.
   - Emulação de iPhone no DevTools: o card de instruções aparece; com o app em `standalone`, some.
3. **Preview da Vercel (HTTPS), aparelhos reais** (pode ser o celular de uma pessoa da equipe):
   - **Android (Chrome):** instalar pelo botão → ícone e nome certos → abre em tela cheia → login fica salvo após fechar → ativar lembrete → disparar o cron manualmente → notificação chega → tocar abre o portal.
   - **iPhone (Safari, iOS 16.4+):** seguir as instruções → ícone e título "GTF Almoço" → abre sem a barra do Safari → entrar pelo app → ativar lembrete → notificação chega → tocar abre o portal.
   - Nos dois: marcar PEGUEI e conferir na aba Hoje da gestora.
4. Revisão de segurança: chaves VAPID e `CRON_SECRET` só nas variáveis da Vercel; nenhum token em log; SW sem cache de `/api/`; cada transição do mês recusada para o perfil errado (403) e registrada no `AuditLog`.
5. Parte B em produção: antes do deploy, rodar `prisma migrate deploy` (a migração da Etapa 9 converte `MonthClose`) e conferir que o cron `month-open` aparece na Vercel.
6. Registrar em `MODO-SIMPLES.md` a seção "Instalar o app" (texto para a gestora repassar) e, se a estrutura SDD for criada, em `progress.md`: o que foi feito, o que foi validado e o que **não** foi validado (por exemplo, iOS abaixo de 16.4).

## Ordem e dependências

```text
Parte A:  Etapa 0 ──► 1 ──► 2 ──► 3 ──► 6 ──┐
                                   │         │
                      5 ──► 4 ─────┘         ├──► 8
                                   7 ────────┤
Parte B:  9 ──► 10 ──► 11 ──► 12 ──► 13 ──► 14
               │
               └──► (Etapa 4 usa o ciclo da Etapa 10)
```

- **Parte A:** as Etapas 1 a 3 entregam a instalação; a 4 e a 5 entregam o lembrete e podem andar em paralelo com a 6; a 7 é independente.
- **Parte B:** é sequencial. Ela pode começar antes da Parte A, mas a Etapa 4 (lembrete) fica melhor depois da Etapa 10, porque passa a depender do ciclo do mês.
- **Ordem sugerida:** 9 → 10 → 5 → 4 → 1 → 2 → 3 → 6 → 11 → 12 → 13 → 7 → 14 → 8. O fechamento conferido precisa estar pronto antes do primeiro fechamento real.

## Riscos

| Risco | Mitigação |
| --- | --- |
| iPhone com iOS abaixo de 16.4 não recebe push | O portal mostra o lembrete só onde há suporte (`pushSupported()` + `standalone`); a marcação funciona igual |
| Funcionário faz login no Safari e depois instala (login não passa para o app) | Aviso explícito antes do login e "Manter conectado" marcado por padrão |
| Service worker antigo preso no aparelho | `autoUpdate` + `skipWaiting`/`clientsClaim`; em último caso, a versão do precache muda a cada build |
| Cron dispara no horário errado | Teste com `vercel crons` / disparo manual; São Paulo não tem horário de verão desde 2019 (17:30 UTC fixo) |
| Notificação vira spam e as pessoas bloqueiam | Só para quem não marcou, só em dia útil e no máximo uma por dia (`tag` por dia) |
| Chaves VAPID trocadas invalidam as inscrições existentes | Gerar uma vez e guardar no cofre; se trocar, avisar que é preciso reativar o lembrete |
| Token de 30 dias num celular compartilhado | O escopo é só o próprio funcionário; "Sair" limpa a sessão; a gestora gera um novo código (revoga o antigo) |
| O checklist trava o envio e a gestora fica sem saída | Cada bloqueio tem um link para resolver; "sem resposta" se resolve marcando com motivo (ex.: "Não veio trabalhar") |
| Financeiro demora a aprovar e o mês fica em conferência | Aviso de prazo (D17) para as duas; durante a conferência só o mês anterior trava, e o mês novo segue normal |
| Migração de `MonthClose` falha em produção | O modo simples ainda não está em produção; mesmo assim, a migração copia antes de remover e é testada num banco com dados antigos |
| Uma pessoa só (Admin) envia e aprova | Permitido só para Admin, registrado no `AuditLog` e destacado na planilha ("aprovação pela mesma pessoa") |
| Dias "sem resposta" resolvidos em massa sem cuidado | Ação em lote exige um motivo único, e cada dia fica registrado individualmente na aba Ajustes da planilha |

## Reversão

- Etapas 1, 2, 3, 6 e 7 são só frontend e configuração: basta reverter o commit da etapa e fazer novo deploy.
- Etapa 4: reverter `push.ts` volta à regra antiga. As inscrições em `PushSubscription` continuam válidas.
- Etapa 5: remover o `GET` da rota de cron. Sem `CRON_SECRET`, a rota já recusa tudo.
- Para desligar só o lembrete em produção: remover `VAPID_PRIVATE_KEY` da Vercel (o envio é pulado, com log).
- Etapa 9: a migração de volta recria `MonthClose` a partir das `MonthCycleVersion` mais recentes de meses CLOSED. Só vale antes de existirem meses em REVIEW.
- Etapa 10: remover o cron `month-open`; a abertura preguiçosa continua garantindo o mês.
- Etapas 11 a 13: reverter os commits; os dados de `MonthCycle` continuam válidos para a versão anterior das telas.

## Mudança durante a execução (2026-12-02)

- **Etapa 0** não foi feita como etapa separada: o diagnóstico do PWA foi feito direto no container e2e e no BrowserOS.
- **D17 (prazo):** implementado como "dias corridos após o fim do ciclo" (`closeDueDays`, padrão 3), e não "dia X do ciclo seguinte". Funciona igual com qualquer dia de início de ciclo.
- **Achado na simulação (Etapa 14):** corrigir o tipo CLT→PJ não mudava o valor dos almoços já marcados, porque o valor é congelado no dia da marcação. Agora a troca de tipo **recalcula os almoços dos meses ainda abertos** (meses em conferência ou fechados não mudam). Há teste.
- **Novo:** `POST /day/mark-batch` resolve vários dias sem resposta com um único motivo (cada dia fica registrado individualmente).
- **Novo:** desligar um funcionário pela aba Funcionários grava a data de saída (`terminationDate`), para o alerta "desligados no mês".
- **Ajustes de tela achados no teste:**
  - "Abrir o mês" agora abre o mês pendente;
  - o financeiro abre direto no mês a conferir;
  - tabelas largas não alargam mais a página no celular;
  - os passos do iPhone no cartão de instalação estavam quebrados em colunas.
- **Service worker** continua registrado no app inteiro (`/`), e não só no portal. O fallback offline serve o mesmo `index.html` para todas as telas. Nada de `/api/` é cacheado.
- **Dependências:** `workbox-core/precaching/routing` (antes só indiretas) e `qrcode` foram declaradas no `frontend/package.json`.

## Resultado da validação (2026-12-02)

**Validado:**
- Backend: 173 testes passando, incluindo o ciclo do mês, o cron com `GET`, o lembrete com as regras novas, o recálculo CLT/PJ e a planilha de 3 abas com hash.
- Tipos sem erro no backend e no frontend; build do frontend e `node scripts/vercel-build.mjs` passam.
- Migração do ciclo testada num banco temporário com um `MonthClose` antigo: virou CLOSED v1 com o snapshot preservado.
- Container e2e: abertura automática; ensaio completo de novembro na tela (checklist → resolver → corrigir Diego → enviar → devolver → reenviar → aprovar). O total de R$ 900,00 (CLT R$ 425,00, PJ R$ 475,00) bate com a conta manual por pessoa. A planilha v1 tem o mesmo hash da tela, e o mês fechado recusa alterações.
- PWA no BrowserOS (Chromium):
  - SW ativo e controlando a página;
  - manifesto `pt-BR` com `id`, 4 ícones e `apple-touch-icon`;
  - redirect `/colaborador` → `/colaborador/`;
  - atualização automática (o SW antigo foi substituído e a página recarregou sozinha);
  - app abrindo com o servidor desligado (cache);
  - cartão de instalação no Chromium (botão) e na emulação de iPhone (passo a passo).

**Não validado:**
- Instalação e notificação em **iPhone e Android reais**: exige HTTPS (Preview da Vercel) e aparelhos.
- Envio real de push (sem chaves VAPID no ambiente local).
- Execução dos agendamentos na Vercel.
- O aviso "Sem internet" com o aparelho de fato offline (foi testado com o servidor fora do ar, que não aciona `navigator.onLine`).
- O navegador embutido do app Claude bloqueia service workers, então o PWA foi validado no BrowserOS.

## Pedido original do usuário (2026-12-02)

> O portal do colaborador deve ser um PWA para que os funcionários instalem em seu celular, já está assim?
>
> Faça o planejamento de implementação do PWA, VAMOS CRIAR O PWA COMPLETO PARA IOS-ANDROID
>
> Inclua no plano uma melhoria de:
>
> 1. ABERTURA DO MÊS DEVE SER AUTOMÁTICA DO NOVO MÊS
> 2. FECHAMENTO DO MÊS DEVE SER UM POUCO MAIS ROBUSTO PARA QUE ELA FECHE JUNTO COM A MOÇA DO FINANCEIRO E TENHA DADOS CORRETOS DE TODOS FUNCIONÁRIOS
