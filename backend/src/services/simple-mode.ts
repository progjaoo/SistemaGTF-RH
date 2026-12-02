// Regras do modo simples (almoço CLT/PJ + cesta).
//
// - Cada marcação PEGUEI congela o valor do almoço (CLT ou PJ) no registro.
// - "Sem resposta" nunca é descontado: a gestora resolve antes de fechar.
// - Ciclo do mês (MonthCycle): Aberto -> Em conferência -> Fechado. Só Aberto
//   aceita marcações; cada aprovação guarda uma versão imutável (snapshot+hash).
import { createHash } from "node:crypto";
import {
  BillingStatus, ContractType, CycleStatus, DisputeStatus, EmployeeStatus,
  type Employee, type MealRecord, type MonthCycle
} from "@prisma/client";
import { formatDate, isExpectedWorkday, parseDate } from "../lib/dates.js";
import { prisma } from "../lib/prisma.js";
import { roundCurrency } from "./calculations.js";
import { formatDateKeyInSaoPaulo } from "./date-rules.js";
import { buildRestaurantWeeks, paysRestaurant, weekStartOf, type AlternationConfig, type WeekOverride } from "./restaurant-weeks.js";

export const MONTH_NAMES = [
  "Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho",
  "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"
];

// "Mês" = ciclo de fechamento. Com cycleStartDay = 1 é o mês do calendário;
// com 6, o ciclo "2026-11" vai de 06/11 a 05/12.
export function monthOf(dateKey: string, startDay = 1) {
  const [year, month, day] = dateKey.split("-").map(Number);
  if (day >= startDay) return dateKey.slice(0, 7);
  const previous = new Date(Date.UTC(year, month - 2, 1));
  return formatDate(previous).slice(0, 7);
}

export function monthBounds(month: string, startDay = 1) {
  const [year, monthNumber] = month.split("-").map(Number);
  const startDate = new Date(Date.UTC(year, monthNumber - 1, startDay));
  const endDate = new Date(Date.UTC(year, monthNumber, startDay - 1));
  return { startDate, endDate };
}

export function monthLabel(month: string, startDay = 1) {
  const [year, monthNumber] = month.split("-").map(Number);
  const base = `${MONTH_NAMES[monthNumber - 1]}/${year}`;
  if (startDay === 1) return base;
  const { startDate, endDate } = monthBounds(month, startDay);
  const short = (date: Date) => formatDate(date).slice(5).split("-").reverse().join("/");
  return `${base} (${short(startDate)} a ${short(endDate)})`;
}

export function todayKey() {
  return formatDateKeyInSaoPaulo();
}

export async function getSettings() {
  const settings = await prisma.appSettings.upsert({
    where: { id: 1 },
    update: {},
    create: { id: 1 }
  });
  return {
    cltPrice: Number(settings.cltPrice),
    pjPrice: Number(settings.pjPrice),
    basketValue: settings.basketValue === null ? null : Number(settings.basketValue),
    cycleStartDay: settings.cycleStartDay,
    closeDueDays: settings.closeDueDays,
    restaurantName: settings.restaurantName,
    alternationEnabled: settings.alternationEnabled,
    alternationStartDate: settings.alternationStartDate ? formatDate(settings.alternationStartDate) : null,
    compensationTarget: settings.compensationTarget === null ? null : Number(settings.compensationTarget),
    updatedAt: settings.updatedAt.toISOString()
  };
}

export type SimpleSettings = Awaited<ReturnType<typeof getSettings>>;

export function priceFor(contractType: ContractType, settings: SimpleSettings) {
  return contractType === ContractType.PJ ? settings.pjPrice : settings.cltPrice;
}

// ---------------------------------------------------------------------------
// Ciclo do mês
// ---------------------------------------------------------------------------

export type CycleView = Pick<MonthCycle, "month" | "status" | "version" | "sentAt" | "sentById" | "sentByName" | "returnedAt" | "returnedByName" | "returnNote"> & {
  persisted: boolean;
};

function virtualCycle(month: string): CycleView {
  return {
    month, status: CycleStatus.OPEN, version: 1, sentAt: null, sentById: null, sentByName: null,
    returnedAt: null, returnedByName: null, returnNote: null, persisted: false
  };
}

export async function getCycle(month: string): Promise<CycleView> {
  const cycle = await prisma.monthCycle.findUnique({ where: { month } });
  return cycle ? { ...cycle, persisted: true } : virtualCycle(month);
}

// Só o ciclo ABERTO aceita marcações (colaborador e gestora).
export async function isMonthLocked(month: string) {
  return (await getCycle(month)).status !== CycleStatus.OPEN;
}

async function createCycleIfMissing(month: string, cycleStartDay: number) {
  const existing = await prisma.monthCycle.findUnique({ where: { month } });
  if (existing) return { cycle: existing, created: false };
  try {
    const cycle = await prisma.monthCycle.create({ data: { month } });
    await ensurePeriodFor(monthBounds(month, cycleStartDay).startDate);
    await prisma.auditLog.create({
      data: { entity: "MonthCycle", entityId: month, action: "SIMPLE_MONTH_OPENED", metadata: { by: "sistema" } }
    });
    return { cycle, created: true };
  } catch (error) {
    // Corrida entre dois acessos simultâneos: o outro criou primeiro.
    const again = await prisma.monthCycle.findUnique({ where: { month } });
    if (again) return { cycle: again, created: false };
    throw error;
  }
}

// Abertura automática (idempotente): garante o ciclo do dia e registra o
// anterior, para que ele siga visível até ser enviado ao financeiro.
export async function openCurrentCycle(dateKey = todayKey()) {
  const { cycleStartDay } = await getSettings();
  const month = monthOf(dateKey, cycleStartDay);
  const previous = monthOf(formatDate(new Date(monthBounds(month, cycleStartDay).startDate.getTime() - 86_400_000)), cycleStartDay);
  const prevHasData = await prisma.mealRecord.findFirst({
    where: { date: { gte: monthBounds(previous, cycleStartDay).startDate, lte: monthBounds(previous, cycleStartDay).endDate } },
    select: { id: true }
  });
  if (prevHasData) await createCycleIfMissing(previous, cycleStartDay);
  const current = await createCycleIfMissing(month, cycleStartDay);
  return { month, created: current.created };
}

export function dueDateOf(month: string, settings: SimpleSettings) {
  const { endDate } = monthBounds(month, settings.cycleStartDay);
  return formatDate(new Date(endDate.getTime() + settings.closeDueDays * 86_400_000));
}

// Serialização canônica (chaves ordenadas): o jsonb do Postgres reordena as
// chaves, então o hash é sempre calculado sobre esta forma.
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, item]) => item !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`).join(",")}}`;
  }
  return JSON.stringify(value ?? null);
}

export function hashSnapshot(snapshot: unknown) {
  return createHash("sha256").update(canonicalJson(snapshot)).digest("hex");
}

// MealRecord exige um período. No modo simples o período é transparente:
// usa um período ABERTO que cubra a data ou cria o do mês do calendário.
export async function ensurePeriodFor(date: Date) {
  const open = await prisma.billingPeriod.findFirst({
    where: { status: BillingStatus.OPEN, startDate: { lte: date }, endDate: { gte: date } },
    orderBy: { startDate: "desc" }
  });
  if (open) return open;

  const { cycleStartDay } = await getSettings();
  const month = monthOf(formatDate(date), cycleStartDay);
  const { startDate, endDate } = monthBounds(month, cycleStartDay);
  const existing = await prisma.billingPeriod.findFirst({ where: { startDate, endDate } });
  if (existing) return existing;

  return prisma.billingPeriod.create({
    data: { label: monthLabel(month, cycleStartDay), startDate, endDate }
  });
}

export function isWithinEmployment(
  employee: Pick<Employee, "admissionDate" | "terminationDate"> & { createdAt?: Date },
  date: Date
) {
  const key = formatDate(date);
  // Sem data de admissão, conta a partir do cadastro no sistema
  // (não cobra "sem resposta" de dias anteriores ao cadastro).
  const start = employee.admissionDate
    ? formatDate(employee.admissionDate)
    : employee.createdAt ? formatDateKeyInSaoPaulo(employee.createdAt) : null;
  if (start && start > key) return false;
  if (employee.terminationDate && formatDate(employee.terminationDate) < key) return false;
  return true;
}

export function isExpectedDay(employee: Employee, date: Date) {
  return isWithinEmployment(employee, date) && isExpectedWorkday(date, employee.scheduleType, employee.workdays);
}

export type SimpleDayStatus = "PEGUEI" | "NAO_PEGUEI" | "SEM_RESPOSTA";

export function dayStatusOf(record: Pick<MealRecord, "confirmationStatus" | "quantity"> | undefined): SimpleDayStatus {
  if (!record || record.quantity <= 0 || record.confirmationStatus === "PENDING") return "SEM_RESPOSTA";
  return record.confirmationStatus;
}

export function recordAmount(
  record: Pick<MealRecord, "confirmationStatus" | "quantity" | "unitPrice">,
  fallbackPrice: number
) {
  if (record.confirmationStatus !== "PEGUEI" || record.quantity <= 0) return 0;
  const unit = record.unitPrice === null ? fallbackPrice : Number(record.unitPrice);
  return roundCurrency(unit * record.quantity);
}

function eachDay(start: Date, end: Date) {
  const days: Date[] = [];
  for (let cursor = new Date(start); cursor <= end; cursor = new Date(cursor.getTime() + 86_400_000)) {
    days.push(new Date(cursor));
  }
  return days;
}

export type MonthRow = {
  employeeId: string;
  name: string;
  registration: string | null;
  contractType: ContractType;
  contractConfirmed: boolean;
  active: boolean;
  taken: number;
  notTaken: number;
  noAnswer: number;
  unitPrice: number;
  prices: number[];
  amount: number;
  basketValue: number | null;
  balance: number | null;
  admittedInMonth: boolean;
  terminatedInMonth: boolean;
};

export type DetailCell = { status: SimpleDayStatus; amount: number; expected: boolean };

export type Adjustment = {
  date: string;
  employeeId: string;
  name: string;
  from: string | null;
  to: string;
  reason: string | null;
  by: string | null;
  at: string;
};

export type DisputeItem = {
  date: string;
  name: string;
  message: string;
  status: DisputeStatus;
  response: string | null;
  resolvedBy: string | null;
};

// Relatório do mês: fonte única da tela, da planilha (3 abas) e do snapshot
// aprovado. Inclui TODOS os funcionários ativos e os desligados com marcação.
export async function buildMonthReport(month: string) {
  const settings = await getSettings();
  const { startDate, endDate } = monthBounds(month, settings.cycleStartDay);
  const today = todayKey();
  const lastCountedDay = formatDate(endDate) < today ? endDate : parseDate(today);
  const days = startDate <= lastCountedDay ? eachDay(startDate, lastCountedDay) : [];
  const dayKeys = days.map(formatDate);
  const inMonth = (date: Date | null) => Boolean(date && date >= startDate && date <= endDate);

  const [employees, records, disputes] = await Promise.all([
    prisma.employee.findMany({ orderBy: { name: "asc" } }),
    prisma.mealRecord.findMany({
      where: { date: { gte: startDate, lte: endDate } },
      include: { managerEditedBy: { select: { name: true } } }
    }),
    prisma.mealDispute.findMany({
      where: { date: { gte: startDate, lte: endDate } },
      include: { employee: { select: { name: true } }, resolvedBy: { select: { name: true } } },
      orderBy: { createdAt: "asc" }
    })
  ]);

  const byEmployee = new Map<string, typeof records>();
  for (const record of records) {
    const list = byEmployee.get(record.employeeId) ?? [];
    list.push(record);
    byEmployee.set(record.employeeId, list);
  }

  const rows: MonthRow[] = [];
  const detail: Record<string, Record<string, DetailCell>> = {};
  const adjustments: Adjustment[] = [];

  for (const employee of employees) {
    const own = byEmployee.get(employee.id) ?? [];
    const active = employee.status === EmployeeStatus.ACTIVE;
    const workedInMonth = days.some((day) => isWithinEmployment(employee, day));
    if (!(active && workedInMonth) && own.length === 0) continue;

    const fallback = priceFor(employee.contractType, settings);
    const recordByDay = new Map(own.map((record) => [formatDate(record.date), record]));
    const cells: Record<string, DetailCell> = {};
    let taken = 0;
    let notTaken = 0;
    let noAnswer = 0;
    let amount = 0;
    const prices = new Set<number>();

    for (const day of days) {
      const key = formatDate(day);
      const record = recordByDay.get(key);
      const expected = active && isExpectedDay(employee, day);
      const status = dayStatusOf(record);
      const value = record ? recordAmount(record, fallback) : 0;
      if (status === "PEGUEI") {
        taken += record!.quantity;
        prices.add(record!.unitPrice === null ? fallback : Number(record!.unitPrice));
      }
      if (status === "NAO_PEGUEI") notTaken += 1;
      if (status === "SEM_RESPOSTA" && expected) noAnswer += 1;
      amount = roundCurrency(amount + value);
      if (record || expected) cells[key] = { status, amount: value, expected };
    }

    for (const record of own) {
      if (!record.managerEditedAt) continue;
      adjustments.push({
        date: formatDate(record.date),
        employeeId: employee.id,
        name: employee.name,
        from: record.previousStatus ?? null,
        to: record.confirmationStatus,
        reason: record.managerEditReason,
        by: record.managerEditedBy?.name ?? null,
        at: record.managerEditedAt.toISOString()
      });
    }

    detail[employee.id] = cells;
    rows.push({
      employeeId: employee.id,
      name: employee.name,
      registration: employee.registration,
      contractType: employee.contractType,
      contractConfirmed: employee.contractConfirmedAt !== null,
      active,
      taken,
      notTaken,
      noAnswer,
      unitPrice: fallback,
      prices: [...prices].sort((a, b) => a - b),
      amount,
      basketValue: settings.basketValue,
      balance: settings.basketValue === null ? null : roundCurrency(settings.basketValue - amount),
      admittedInMonth: inMonth(employee.admissionDate) || (!employee.admissionDate && inMonth(parseDate(formatDateKeyInSaoPaulo(employee.createdAt)))),
      terminatedInMonth: inMonth(employee.terminationDate) || (!active && own.length > 0)
    });
  }

  adjustments.sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));

  const totals = rows.reduce(
    (acc, row) => ({
      employees: acc.employees + 1,
      taken: acc.taken + row.taken,
      notTaken: acc.notTaken + row.notTaken,
      noAnswer: acc.noAnswer + row.noAnswer,
      amount: roundCurrency(acc.amount + row.amount),
      clt: roundCurrency(acc.clt + (row.contractType === ContractType.CLT ? row.amount : 0)),
      pj: roundCurrency(acc.pj + (row.contractType === ContractType.PJ ? row.amount : 0))
    }),
    { employees: 0, taken: 0, notTaken: 0, noAnswer: 0, amount: 0, clt: 0, pj: 0 }
  );

  const restaurant = await buildRestaurantBlock(
    formatDate(startDate), formatDate(endDate), records, employees, settings
  );

  return {
    month,
    label: monthLabel(month, settings.cycleStartDay),
    startDate: formatDate(startDate),
    endDate: formatDate(endDate),
    ended: formatDate(endDate) <= today,
    settings: {
      cltPrice: settings.cltPrice,
      pjPrice: settings.pjPrice,
      basketValue: settings.basketValue,
      cycleStartDay: settings.cycleStartDay
    },
    days: dayKeys,
    rows,
    totals,
    detail,
    adjustments,
    restaurant,
    disputes: disputes.map((dispute): DisputeItem => ({
      date: formatDate(dispute.date),
      name: dispute.employee.name,
      message: dispute.message,
      status: dispute.status,
      response: dispute.response,
      resolvedBy: dispute.resolvedBy?.name ?? null
    }))
  };
}

export type MonthReport = Awaited<ReturnType<typeof buildMonthReport>>;

export type ChecklistItem = { code: string; label: string; people: Array<{ employeeId?: string; name: string; dates?: string[] }> };

// O que impede (blockers) e o que só merece atenção (warnings) no envio.
export function buildChecklist(report: MonthReport) {
  const blockers: ChecklistItem[] = [];
  const warnings: ChecklistItem[] = [];

  if (!report.ended) {
    blockers.push({ code: "MONTH_NOT_ENDED", label: `O mês só pode ser enviado a partir do último dia (${report.endDate.split("-").reverse().join("/")}).`, people: [] });
  }
  const noAnswer = report.rows
    .filter((row) => row.noAnswer > 0)
    .map((row) => ({
      employeeId: row.employeeId,
      name: row.name,
      dates: Object.entries(report.detail[row.employeeId] ?? {})
        .filter(([, cell]) => cell.expected && cell.status === "SEM_RESPOSTA")
        .map(([date]) => date)
    }));
  if (noAnswer.length) blockers.push({ code: "NO_ANSWER", label: "Dias sem resposta", people: noAnswer });

  const openDisputes = report.disputes.filter((dispute) => dispute.status === "OPEN");
  if (openDisputes.length) {
    blockers.push({
      code: "OPEN_DISPUTES",
      label: "Contestações sem resposta",
      people: openDisputes.map((dispute) => ({ name: dispute.name, dates: [dispute.date] }))
    });
  }
  const unconfirmed = report.rows.filter((row) => !row.contractConfirmed);
  if (unconfirmed.length) {
    blockers.push({
      code: "CONTRACT_UNCONFIRMED",
      label: "Tipo de contrato (CLT/PJ) não confirmado",
      people: unconfirmed.map((row) => ({ employeeId: row.employeeId, name: `${row.name} (${row.contractType})` }))
    });
  }

  const pick = (filter: (row: MonthRow) => boolean) =>
    report.rows.filter(filter).map((row) => ({ employeeId: row.employeeId, name: row.name }));
  const admitted = pick((row) => row.admittedInMonth);
  const terminated = pick((row) => row.terminatedInMonth);
  const zero = pick((row) => row.active && row.taken === 0);
  const priceChanged = pick((row) => row.prices.length > 1);
  if (admitted.length) warnings.push({ code: "ADMITTED", label: "Entraram neste mês", people: admitted });
  if (terminated.length) warnings.push({ code: "TERMINATED", label: "Desligados com marcações no mês", people: terminated });
  if (zero.length) warnings.push({ code: "ZERO_MEALS", label: "Não pegaram nenhum almoço", people: zero });
  if (priceChanged.length) warnings.push({ code: "PRICE_CHANGED", label: "Valor do almoço mudou durante o mês", people: priceChanged });

  return { ok: blockers.length === 0, blockers, warnings };
}

// ---------------------------------------------------------------------------
// Pagamento ao restaurante (plano 005)
// ---------------------------------------------------------------------------

export async function loadWeekOverrides() {
  const rows = await prisma.restaurantWeekOverride.findMany();
  return new Map<string, WeekOverride>(rows.map((row) => [
    formatDate(row.weekStart),
    { paysRestaurant: row.paysRestaurant, reason: row.reason, createdByName: row.createdByName }
  ]));
}

async function buildRestaurantBlock(
  cycleStart: string,
  cycleEnd: string,
  records: Array<Pick<MealRecord, "employeeId" | "date" | "confirmationStatus" | "quantity" | "unitPrice">>,
  employees: Employee[],
  settings: SimpleSettings
) {
  const config: AlternationConfig = { enabled: settings.alternationEnabled, startDate: settings.alternationStartDate };
  const overrides = await loadWeekOverrides();
  const contract = new Map(employees.map((employee) => [employee.id, employee.contractType]));
  const fallback = (employeeId: string) => priceFor(contract.get(employeeId) ?? ContractType.CLT, settings);

  const daily = new Map<string, { meals: number; amount: number }>();
  for (const record of records) {
    const amount = recordAmount(record, fallback(record.employeeId));
    if (amount <= 0) continue;
    const key = formatDate(record.date);
    const current = daily.get(key) ?? { meals: 0, amount: 0 };
    daily.set(key, { meals: current.meals + record.quantity, amount: roundCurrency(current.amount + amount) });
  }
  const { weeks, totals } = buildRestaurantWeeks(cycleStart, cycleEnd, daily, config, overrides);

  // Acumulado da compensação desde o início da alternância até o fim deste mês.
  let accumulated = 0;
  if (config.enabled && config.startDate && config.startDate <= cycleEnd) {
    const history = await prisma.mealRecord.findMany({
      where: {
        confirmationStatus: "PEGUEI",
        quantity: { gt: 0 },
        date: { gte: parseDate(config.startDate), lte: parseDate(cycleEnd) }
      },
      select: { employeeId: true, date: true, confirmationStatus: true, quantity: true, unitPrice: true }
    });
    for (const record of history) {
      if (paysRestaurant(weekStartOf(formatDate(record.date)), config, overrides)) continue;
      accumulated = roundCurrency(accumulated + recordAmount(record, fallback(record.employeeId)));
    }
  }

  return {
    name: settings.restaurantName,
    enabled: config.enabled,
    startDate: config.startDate,
    weeks,
    totals,
    accumulated,
    target: settings.compensationTarget,
    remaining: settings.compensationTarget === null ? null : roundCurrency(Math.max(0, settings.compensationTarget - accumulated))
  };
}
