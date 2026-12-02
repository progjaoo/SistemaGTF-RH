// Planilha do financeiro (3 abas): Resumo, Dia a dia, Ajustes e contestações.
import ExcelJS from "exceljs";
import type { MonthReport } from "./simple-mode.js";

export type WorkbookMeta = {
  status: "APROVADO" | "EM_CONFERENCIA" | "ABERTO";
  version: number;
  sentByName: string | null;
  sentAt: string | null;
  approvedByName: string | null;
  approvedAt: string | null;
  hash: string;
  selfApproved: boolean;
};

const CURRENCY = '"R$" #,##0.00';
const HEADER_FILL: ExcelJS.Fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1E8C86" } };
const STATUS_LABEL = { PEGUEI: "Peguei", NAO_PEGUEI: "Não peguei", SEM_RESPOSTA: "Sem resposta" } as const;
const STATUS_SHORT = { PEGUEI: "P", NAO_PEGUEI: "N", SEM_RESPOSTA: "?" } as const;

function br(dateIso: string | null) {
  if (!dateIso) return "—";
  return new Date(dateIso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" });
}

function brDate(dateKey: string) {
  return dateKey.split("-").reverse().join("/");
}

function header(row: ExcelJS.Row) {
  row.font = { bold: true, color: { argb: "FFFFFFFF" } };
  row.eachCell((cell) => { cell.fill = HEADER_FILL; });
}

function statusLine(meta: WorkbookMeta) {
  if (meta.status === "APROVADO") {
    return `APROVADO — versão ${meta.version} · enviado por ${meta.sentByName ?? "—"} em ${br(meta.sentAt)} · aprovado por ${meta.approvedByName ?? "—"} em ${br(meta.approvedAt)}`
      + (meta.selfApproved ? " · ATENÇÃO: enviado e aprovado pela mesma pessoa" : "");
  }
  if (meta.status === "EM_CONFERENCIA") {
    return `PRÉVIA — NÃO APROVADO · em conferência com o financeiro · enviado por ${meta.sentByName ?? "—"} em ${br(meta.sentAt)}`;
  }
  return "PRÉVIA — NÃO APROVADO · mês aberto, os valores ainda podem mudar";
}

export async function buildMonthWorkbook(report: MonthReport, meta: WorkbookMeta) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Controle de Almoços - Grupo GTF";
  const hasBasket = report.settings.basketValue !== null;
  const money = (value: number) => value.toFixed(2).replace(".", ",");
  const code = meta.hash.slice(0, 12);

  // --- Aba 1: Resumo -------------------------------------------------------
  const summary = workbook.addWorksheet("Resumo");
  summary.addRow([`Almoços — ${report.label}`]).font = { bold: true, size: 14 };
  summary.addRow([statusLine(meta)]).font = { bold: true, color: { argb: meta.status === "APROVADO" ? "FF145E59" : "FFB3261E" } };
  summary.addRow([
    `Período ${brDate(report.startDate)} a ${brDate(report.endDate)} · CLT R$ ${money(report.settings.cltPrice)} · PJ R$ ${money(report.settings.pjPrice)}`
      + (hasBasket ? ` · Cesta R$ ${money(report.settings.basketValue!)}` : "")
  ]);
  summary.addRow([]);
  const columns = ["Nome", "Matrícula", "Tipo", "Situação", "Almoços pegos", "Não pegou", "Sem resposta", "Valor por almoço", "Total descontado"];
  if (hasBasket) columns.push("Cesta", "Saldo da cesta");
  header(summary.addRow(columns));
  for (const row of report.rows) {
    const situation = [!row.active ? "Desligado" : "Ativo", row.admittedInMonth ? "entrou no mês" : "", row.prices.length > 1 ? "valor mudou no mês" : ""]
      .filter(Boolean).join(" · ");
    const values: (string | number | null)[] = [
      row.name, row.registration ?? "", row.contractType, situation, row.taken, row.notTaken, row.noAnswer,
      row.prices.length > 1 ? row.prices.map(money).join(" / ") : row.unitPrice, row.amount
    ];
    if (hasBasket) values.push(row.basketValue, row.balance);
    summary.addRow(values);
  }
  summary.addRow([
    "TOTAL", "", "", `${report.totals.employees} pessoas`, report.totals.taken, report.totals.notTaken, report.totals.noAnswer, "", report.totals.amount
  ]).font = { bold: true };
  summary.addRow([]);
  summary.addRow(["Total CLT", "", "", "", "", "", "", "", report.totals.clt]);
  summary.addRow(["Total PJ", "", "", "", "", "", "", "", report.totals.pj]);
  const restaurant = report.restaurant; // ausente em versões aprovadas antes do plano 005
  if (restaurant) {
    summary.addRow([]);
    summary.addRow([`Pagamento ao ${restaurant.name}`]).font = { bold: true };
    summary.addRow(["Total descontado dos colaboradores", "", "", "", "", "", "", "", restaurant.totals.discounted]);
    summary.addRow([`A pagar ao ${restaurant.name}${restaurant.enabled ? " (semanas sim)" : ""}`, "", "", "", "", "", "", "", restaurant.totals.toRestaurant]).font = { bold: true };
    if (restaurant.enabled) {
      summary.addRow(["Compensação do 1º mês (semanas não)", "", "", "", "", "", "", "", restaurant.totals.compensation]);
      summary.addRow(["Compensação acumulada desde o início", "", "", "", "", "", "", "", restaurant.accumulated]);
      if (restaurant.remaining !== null) summary.addRow(["Falta compensar", "", "", "", "", "", "", "", restaurant.remaining]);
    }
  }
  summary.addRow([]);
  summary.addRow([`Código de conferência: ${code}`]).font = { italic: true };
  [8, 9, 10, 11].forEach((index) => { summary.getColumn(index).numFmt = CURRENCY; });
  summary.getColumn(1).width = 32;
  summary.getColumn(2).width = 12;
  summary.getColumn(4).width = 26;
  [3, 5, 6, 7].forEach((index) => { summary.getColumn(index).width = 13; });
  [8, 9, 10, 11].forEach((index) => { summary.getColumn(index).width = 17; });

  // --- Aba 2: Dia a dia ----------------------------------------------------
  const daily = workbook.addWorksheet("Dia a dia");
  daily.addRow([`Dia a dia — ${report.label} · P = peguei · N = não peguei · ? = sem resposta · vazio = folga`]).font = { bold: true };
  header(daily.addRow(["Nome", "Tipo", ...report.days.map((day) => day.slice(8, 10) + "/" + day.slice(5, 7)), "Total"]));
  for (const row of report.rows) {
    const cells = report.detail[row.employeeId] ?? {};
    daily.addRow([
      row.name,
      row.contractType,
      ...report.days.map((day) => (cells[day] ? STATUS_SHORT[cells[day].status] : "")),
      row.amount
    ]);
  }
  daily.getColumn(1).width = 30;
  daily.getColumn(report.days.length + 3).numFmt = CURRENCY;
  daily.getColumn(report.days.length + 3).width = 14;
  for (let index = 3; index < report.days.length + 3; index += 1) {
    daily.getColumn(index).width = 6;
    daily.getColumn(index).alignment = { horizontal: "center" };
  }

  // --- Aba 3: Ajustes e contestações ---------------------------------------
  const audit = workbook.addWorksheet("Ajustes e contestações");
  audit.addRow(["Ajustes feitos pela gestora (o colaborador vê cada um no portal)"]).font = { bold: true };
  header(audit.addRow(["Data", "Nome", "Antes", "Depois", "Motivo", "Feito por", "Quando"]));
  if (report.adjustments.length === 0) audit.addRow(["Nenhum ajuste neste mês."]);
  for (const item of report.adjustments) {
    audit.addRow([
      brDate(item.date),
      item.name,
      item.from ? STATUS_LABEL[item.from as keyof typeof STATUS_LABEL] ?? "Sem resposta" : "Sem resposta",
      STATUS_LABEL[item.to as keyof typeof STATUS_LABEL] ?? item.to,
      item.reason ?? "",
      item.by ?? "",
      br(item.at)
    ]);
  }
  audit.addRow([]);
  audit.addRow(["Contestações dos colaboradores"]).font = { bold: true };
  header(audit.addRow(["Data", "Nome", "Mensagem", "Situação", "Resposta", "Respondido por"]));
  if (report.disputes.length === 0) audit.addRow(["Nenhuma contestação neste mês."]);
  for (const item of report.disputes) {
    audit.addRow([brDate(item.date), item.name, item.message, item.status === "OPEN" ? "Aberta" : "Respondida", item.response ?? "", item.resolvedBy ?? ""]);
  }
  audit.getColumn(1).width = 12;
  audit.getColumn(2).width = 28;
  audit.getColumn(3).width = 36;
  audit.getColumn(4).width = 14;
  audit.getColumn(5).width = 36;
  audit.getColumn(6).width = 22;
  audit.getColumn(7).width = 20;

  // --- Aba 4: Restaurante (semanas) — conta da empresa, sem nomes -----------
  if (restaurant) {
    const weeksSheet = workbook.addWorksheet("Restaurante (semanas)");
    weeksSheet.addRow([
      `${restaurant.name} — ${report.label} · ` + (restaurant.enabled
        ? `alternância ligada (1ª semana paga: ${brDate(restaurant.startDate ?? "")}). Colaboradores são descontados todas as semanas.`
        : "alternância desligada: todas as semanas são pagas ao restaurante.")
    ]).font = { bold: true };
    header(weeksSheet.addRow(["Semana (seg a dom)", "Dias neste mês", "Pagar ao restaurante?", "Almoços pegos", "Descontado dos colaboradores", "A pagar ao restaurante", "Exceção / motivo"]));
    for (const week of restaurant.weeks) {
      weeksSheet.addRow([
        `${brDate(week.weekStart)} a ${brDate(week.weekEnd)}`,
        week.from === week.to ? brDate(week.from) : `${brDate(week.from)} a ${brDate(week.to)}`,
        week.paysRestaurant ? "SIM" : "NÃO",
        week.meals,
        week.discounted,
        week.toRestaurant,
        week.override ? `${week.override.reason}${week.override.by ? ` (${week.override.by})` : ""}` : ""
      ]);
    }
    weeksSheet.addRow([
      "TOTAL", "", "", restaurant.weeks.reduce((sum, week) => sum + week.meals, 0),
      restaurant.totals.discounted, restaurant.totals.toRestaurant, ""
    ]).font = { bold: true };
    if (restaurant.enabled) {
      weeksSheet.addRow(["Compensação do 1º mês neste mês", "", "", "", "", restaurant.totals.compensation, ""]);
      weeksSheet.addRow(["Compensação acumulada", "", "", "", "", restaurant.accumulated, ""]);
    }
    [5, 6].forEach((index) => { weeksSheet.getColumn(index).numFmt = CURRENCY; weeksSheet.getColumn(index).width = 20; });
    weeksSheet.getColumn(1).width = 26;
    weeksSheet.getColumn(2).width = 24;
    weeksSheet.getColumn(3).width = 20;
    weeksSheet.getColumn(4).width = 14;
    weeksSheet.getColumn(7).width = 36;
  }

  return Buffer.from(await workbook.xlsx.writeBuffer());
}
