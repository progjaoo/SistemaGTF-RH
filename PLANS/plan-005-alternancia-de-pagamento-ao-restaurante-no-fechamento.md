# Plano 005 — Alternância de pagamento ao restaurante (Cafu Gourmet) no fechamento do mês

Criado em 2026-12-02. Status: **implementado e publicado em 2026-12-02** (alternância desligada em produção até a gestora configurar a data real).

- **Agente responsável:** backend-dados, porque a regra mexe no relatório do mês, no snapshot aprovado e na planilha.
- **Apoio:** frontend (Configurações, aba Mês e tela do financeiro), qa (semanas que cruzam a virada do mês, exceções) e revisor-seguranca (quem pode mudar a regra e o registro em auditoria).

Base: `MODO-SIMPLES.md`, `PLANS/plan-004-…` (ciclo do mês e versões aprovadas), o código atual (`backend/src/services/simple-mode.ts` com `buildMonthReport`, `backend/src/services/simple-export.ts`, `backend/src/routes/simple.ts`, `frontend/src/pages/SimpleStaff/MonthTab.tsx` e `SettingsTab.tsx`) e o pedido do usuário (no fim).

## Entendimento da regra (confirmado com o usuário)

- No primeiro mês do contrato com o **Cafu Gourmet**, os colaboradores não foram cobrados, mas a empresa teve que pagar o restaurante.
- Para não cobrar dois meses dos colaboradores de uma vez, eles continuam sendo **descontados normalmente todas as semanas** (CLT R$ 8,50 / PJ R$ 12,50).
- Já a empresa **paga o restaurante em semanas alternadas**: uma semana **sim** (paga) e uma semana **não**. Na semana "não", o valor descontado dos colaboradores compensa o primeiro mês, que a empresa bancou.
- A alternância **não tem prazo**: vale até alguém desligar nas Configurações.

O relatório do mês passa, então, a ter **duas contas**:
1. **Descontado dos colaboradores:** igual a hoje, todas as semanas.
2. **A pagar ao Cafu Gourmet:** só as semanas "sim".

A diferença entre as duas é a **compensação** do primeiro mês.

## Objetivo

1. A gestora configura a alternância uma única vez: restaurante, data da primeira semana "sim" e liga/desliga.
2. Todo mês, o sistema calcula sozinho quais semanas são "sim" e quais são "não", inclusive as semanas que atravessam a virada do mês.
3. O mês (tela e planilha aprovada) mostra, por semana e no total, o **descontado dos colaboradores**, o **valor a pagar ao restaurante** e a **compensação**, além do acumulado desde o início.
4. A regra fica gravada na versão aprovada: mudar a configuração depois não altera meses já fechados.

## Fora do escopo

- Mudar o desconto dos colaboradores: continua igual em todas as semanas.
- Pagamento ou integração com o restaurante (boleto, Pix, nota fiscal). O sistema só calcula e mostra os valores.
- A lista diária do restaurante enviada no WhatsApp: continua igual, só com nomes.
- Preço diferente por refeição para o restaurante, além de CLT/PJ. Ver D3.

## Estado atual (diagnóstico)

- `buildMonthReport(month)` já tem tudo por dia e por pessoa (`detail[employeeId][date]` com status e valor). Os totais por semana saem da soma desses dias; não precisa consultar o banco de novo.
- A versão aprovada (`MonthCycleVersion.snapshot`) guarda o relatório inteiro com hash. Basta incluir a parte semanal no relatório para ela ser congelada junto.
- `AppSettings` é a configuração única: os campos novos entram ali.
- A planilha (`simple-export.ts`) tem 3 abas. Entra uma quarta, **Restaurante (semanas)**, e o Resumo ganha as linhas novas.
- **Ponto de atenção:** a planilha do financeiro e o snapshot passam a ter campos novos. As versões aprovadas antes desta mudança não têm a parte semanal; a tela e a planilha precisam tratar a ausência.

## Decisões

| # | Pergunta | Recomendação |
| --- | --- | --- |
| D1 | O que é uma "semana" | **Segunda a domingo.** A primeira semana "sim" é marcada pela data da sua segunda-feira (`alternationStartDate`). Daí em diante, a contagem alterna: semanas de número par, contando desde essa data, são "sim", e as ímpares são "não". A alternância segue de um mês para o outro, sem reiniciar. |
| D2 | Semana que atravessa a virada do mês | **Cada dia pertence ao mês do seu ciclo; a semana mantém a sua classificação "sim" ou "não".** Exemplo: a semana de 30/11 a 06/12 é "sim"; os dias 30/11 entram no fechamento de novembro e os de 01/12 a 06/12 no de dezembro, todos como "sim". |
| D3 | Valor a pagar ao restaurante | **O mesmo valor dos almoços pegos (soma do que foi descontado) nas semanas "sim".** **[PENDENTE]** Confirmar com o financeiro se o Cafu Gourmet cobra o mesmo valor que é descontado (R$ 8,50 / R$ 12,50) ou um preço único por refeição. Se for diferente, entra o campo "valor por refeição cobrado pelo restaurante" nas Configurações. |
| D4 | Exceções (feriado, acordo pontual) | **Permitir inverter uma semana específica**, com motivo obrigatório e registro em auditoria. A inversão vale só para aquela semana; as seguintes continuam na ordem original. |
| D5 | Acompanhamento da compensação | **Mostrar o acumulado** desde o início da alternância: "Compensado até agora: R$ X". Sem prazo definido, é o que permite à gestão decidir quando desligar. Opcional: informar o valor do primeiro mês para mostrar "faltam R$ Y". |
| D6 | Quem configura | **Gestora, RH e Admin** (como as outras Configurações). O financeiro só vê. Toda mudança fica no `AuditLog`. |
| D7 | Mudança de configuração com mês já em conferência ou fechado | **Não altera** versões aprovadas (snapshot). Um mês em conferência é recalculado só se for devolvido e reenviado. A tela avisa: "A regra mudou depois do envio deste mês." |

Sem resposta do usuário, cada decisão segue a recomendação.

## Etapas

### Etapa 0 — Linha de base
1. Levantar com a gestora e o financeiro a data da primeira semana "sim" já paga ao Cafu Gourmet e quais semanas desde o início do contrato foram "sim" ou "não". Assim, a configuração já começa alinhada com o que aconteceu de fato.
2. Confirmar D3 (valor que o restaurante cobra).

Pronto quando: data de início e valor por refeição anotados neste plano.

### Etapa 1 — Configuração (modelo e API)
1. `AppSettings`: `restaurantName String @default("Cafu Gourmet")`, `alternationEnabled Boolean @default(false)`, `alternationStartDate DateTime? @db.Date` (segunda-feira da primeira semana "sim") e, opcionalmente, `compensationTarget Decimal?` (D5).
2. Nova tabela `RestaurantWeekOverride { weekStart Date @id, paysRestaurant Boolean, reason, createdById, createdAt }` para as exceções (D4).
3. `PUT /simples/settings` aceita os campos novos, validando que a data é uma segunda-feira. Novas rotas `GET/PUT/DELETE /simples/restaurant-weeks/:weekStart` para as exceções. Tudo com auditoria.
4. Migração aditiva (padrão do plano 004: testar numa cópia idêntica à produção antes).
5. Arquivos: `backend/prisma/schema.prisma`, nova migração, `backend/src/routes/simple.ts`.

Pronto quando: os testes cobrirem salvar a configuração, recusar data que não é segunda-feira, criar e remover exceção com motivo, e o financeiro receber 403 ao tentar alterar.

### Etapa 2 — Regra das semanas (função pura)
1. `services/restaurant-weeks.ts`:
   - `weekStartOf(date)` (segunda-feira);
   - `paysRestaurant(weekStart, settings, overrides)`: "sim" ou "não", considerando a exceção da semana;
   - `buildRestaurantWeeks(report, settings, overrides)`: para cada semana que toca o mês, devolve início, fim, dias dentro do mês, almoços pegos, descontado dos colaboradores, valor a pagar ao restaurante, se é "sim" e o motivo da exceção, se houver.
2. Totais do mês: `descontado`, `aPagarRestaurante` e `compensacao` (a diferença entre os dois).

Pronto quando: os testes unitários cobrirem:
- alternância simples;
- semana que atravessa a virada do mês (D2), nos dois meses;
- mês com 5 semanas;
- exceção invertendo uma semana sem afetar as seguintes;
- alternância desligada (tudo "sim" e compensação zero);
- data de início no futuro (semanas antes dela são "sim");
- ciclo 06→05.

### Etapa 3 — Relatório e snapshot
1. `buildMonthReport` inclui `restaurant: { name, enabled, weeks[], totals, accumulated }`. O acumulado soma a compensação de todos os meses desde `alternationStartDate`: dos meses fechados, usa os snapshots; do mês aberto, calcula na hora.
2. O snapshot aprovado passa a conter esse bloco, e o hash cobre a regra usada (D7).
3. Versões antigas sem o bloco continuam abrindo normalmente.

Pronto quando: um mês aprovado mantém os valores do restaurante mesmo depois de mudar a configuração, e o hash bate.

### Etapa 4 — Planilha do fechamento
1. **Resumo:** abaixo dos totais CLT/PJ, três linhas novas: "Total descontado dos colaboradores", "A pagar ao Cafu Gourmet (semanas sim)" e "Compensação do 1º mês (semanas não)", mais o acumulado.
2. Nova aba **Restaurante (semanas)**, uma linha por semana com: Semana (seg a dom), Dias no mês, Pagar ao restaurante? (SIM/NÃO), Almoços pegos, Descontado dos colaboradores, A pagar ao restaurante, Exceção/motivo. Total no fim.
3. Nada de nomes de colaboradores nessa aba: é a conta da empresa com o restaurante.

Pronto quando: o teste lê o XLSX e confirma a aba nova, que a soma "a pagar" é igual à soma das semanas "sim", e que descontado − a pagar = compensação.

### Etapa 5 — Telas
1. **Configurações:** seção "Pagamento ao restaurante", com o nome do restaurante, o liga/desliga da alternância, a data da primeira semana "sim" (seletor que só aceita segunda-feira) e uma prévia das próximas 6 semanas ("01/12 a 07/12: paga", "08/12 a 14/12: não paga"…).
2. **Mês (gestora e financeiro):** quadro "Cafu Gourmet" com as semanas do mês (selo SIM/NÃO), os três totais e o acumulado. Para gestora, RH e Admin, um botão em cada semana: "Inverter esta semana" (pede o motivo).
3. **Hoje:** nada muda.

Pronto quando: a gestora configura, vê a prévia e inverte uma semana; o financeiro vê os valores sem conseguir editar.

### Etapa 6 — Validação e registro
1. Comandos: `npm --prefix backend test`, `npx tsc --noEmit` nos dois, `npm --prefix frontend run build` e `node scripts/vercel-build.mjs`.
2. **Ensaio no container e2e** com `seed-demo-mes.ts` em novembro e alternância começando numa segunda-feira de outubro. Conferir à mão:
   - quais semanas de novembro são "sim" ou "não", inclusive a de 30/11 a 06/12;
   - a soma a pagar das semanas "sim";
   - a compensação.
3. Fluxo completo: enviar, aprovar, mudar a configuração e confirmar que a versão aprovada não muda.
4. **Produção** (mesmo procedimento do plano 004): backup no Neon, migração pelo editor SQL com o script testado numa cópia, Preview, publicação na `main`. Depois, a gestora configura a data real da Etapa 0.
5. Atualizar `MODO-SIMPLES.md` (regra e onde configurar) e registrar aqui o que foi validado e o que não foi.

## Ordem e dependências

```text
Etapa 0 ──► 1 ──► 2 ──► 3 ──► 4 ──┐
                         └──► 5 ──┴──► 6
```

## Riscos

| Risco | Mitigação |
| --- | --- |
| Data de início errada inverte todas as semanas | Prévia das próximas semanas na tela; conferir com a Etapa 0 antes de ligar; a mudança fica na auditoria |
| Semana na virada do mês contada duas vezes ou esquecida | Cada dia pertence a um único ciclo (D2); teste dedicado nos dois meses |
| Restaurante cobra valor diferente do descontado | D3 pendente; campo opcional de preço por refeição |
| Mudar a regra depois de aprovado altera o passado | O bloco do restaurante entra no snapshot e no hash (D7) |
| Alternância sem prazo esquecida ligada | Acumulado sempre visível (D5) e meta opcional |
| Feriado ou acordo pontual | Exceção por semana, com motivo (D4) |

## Reversão

- Desligar `alternationEnabled`: o relatório volta a ter "a pagar = descontado" (compensação zero).
- As tabelas e colunas novas são aditivas; reverter o código não quebra o banco.
- As versões aprovadas continuam com os valores do momento da aprovação.

## Mudança durante a execução (2026-12-02)

- **Etapa 0** ficou com a gestora: a data real da primeira semana paga e o valor cobrado pelo restaurante (D3) **não foram informados**. Por isso a alternância foi publicada **desligada**, e o valor a pagar usa o mesmo valor descontado (R$ 8,50 / R$ 12,50).
- **Acumulado (D5):** é calculado na hora, a partir das marcações desde `alternationStartDate`, e não somando os snapshots. Com os meses fechados travados, o resultado é o mesmo. Uma exceção criada depois do fechamento de um mês muda o acumulado, mas não a versão aprovada desse mês.
- **Ajustes de tela achados no teste:**
  - os seletores e o `fieldset` de Configurações alargavam a página no celular;
  - o texto acessível "Detalhe" da tabela do mês (posição absoluta) escapava do contêiner com rolagem e esticava a página;
  - o título das janelas encostava no botão de fechar.

## Resultado da validação (2026-12-02)

**Validado:**
- 185 testes passando, incluindo:
  - unitários: virada do mês, exceção, ciclo 06→05;
  - API: segunda-feira obrigatória, financeiro sem permissão (403), totais, aba da planilha sem nomes e regra congelada após a aprovação.
- Ensaio no container, com novembro simulado e alternância a partir de 02/11/2026:
  - a tela mostrou descontado R$ 803,50, a pagar R$ 448,50 e compensação R$ 355,00, iguais a uma conta independente feita em SQL direto no banco, semana a semana;
  - inverter a semana de 09/11 deu R$ 643,00 / R$ 160,50, como esperado, e desfazer voltou ao valor anterior.
- Produção:
  - backup `backup-antes-alternancia-2026-12-02` criado;
  - migração aplicada pelo editor SQL com o mesmo hash do script testado;
  - 16 migrações, 30 funcionários e marcações intactas.

**Não validado:**
- A data real de início e o valor cobrado pelo Cafu Gourmet (Etapa 0 / D3).
- O fechamento real de um mês com a alternância ligada em produção.

## Pedido original do usuário (2026-12-02)

> E no relatório final, nas contas, tem que haver o seguinte.
>
> Quando iniciou-se o contrato com o Cafu Gourmet, no primeiro mês nosso gestor disse que nao teria que pagar, porém virou o mes teve que pagar, então para não cobrar 2 meses dos colaboradores, são pagos 1 semana sim e 1 semana não para o Restaurante para não cobrar 2 meses dos colaboradores, então precisamos mapear isso na geração do Relatório Geral quando fecha o Mês, deu para entender? crie um plano para essa implementação!

Respostas às perguntas de esclarecimento:
- **Desconto do colaborador:** "Desconto toda semana". O "sim/não" é só o repasse ao restaurante.
- **Duração:** "Sem prazo".
