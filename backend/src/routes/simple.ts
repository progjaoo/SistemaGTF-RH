// Modo simples: 3 perfis, poucas telas.
//   Colaborador  -> /api/simples/me/*        (token do portal)
//   Gestora      -> /api/simples/day, /month, /disputes, /employees, /settings
//   Financeiro   -> /api/simples/months, /month (conferência), /month/approve|return
//
// Ciclo do mês: OPEN (aceita marcações) -> REVIEW (gestora enviou; travado)
// -> CLOSED (financeiro aprovou; versão imutável com snapshot + hash).
import { ContractType, CycleStatus, DisputeStatus, EmployeeStatus, Prisma, Role } from "@prisma/client";
import bcrypt from "bcryptjs";
import express from "express";
import { randomInt } from "node:crypto";
import { z } from "zod";
import { formatDate, parseDate } from "../lib/dates.js";
import { prisma } from "../lib/prisma.js";
import { asyncHandler } from "../middleware/async-handler.js";
import {
  authenticate,
  authenticatePortal,
  requireRole,
  type AuthenticatedRequest,
  type PortalRequest
} from "../middleware/auth.js";
import { portalLimiter } from "../middleware/rate-limit.js";
import { roundCurrency } from "../services/calculations.js";
import { buildMonthWorkbook } from "../services/simple-export.js";
import { isMonday } from "../services/restaurant-weeks.js";
import { pushConfigured, sendToSubscriptions } from "../services/push.js";
import {
  buildChecklist,
  buildMonthReport,
  dayStatusOf,
  dueDateOf,
  ensurePeriodFor,
  getCycle,
  getSettings,
  hashSnapshot,
  isExpectedDay,
  isMonthLocked,
  monthBounds,
  monthLabel,
  monthOf,
  openCurrentCycle,
  priceFor,
  recordAmount,
  todayKey,
  type MonthReport
} from "../services/simple-mode.js";

export const simpleRouter = express.Router();

const MANAGERS = [Role.GESTORA, Role.RH, Role.ADMIN] as const;
const READERS = [Role.GESTORA, Role.RH, Role.ADMIN, Role.FINANCEIRO] as const;
const APPROVERS = [Role.FINANCEIRO, Role.RH, Role.ADMIN] as const;

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use o formato AAAA-MM-DD.");
const monthSchema = z.string().regex(/^\d{4}-\d{2}$/, "Use o formato AAAA-MM.");
const statusSchema = z.enum(["PEGUEI", "NAO_PEGUEI"]);

const LOCKED_MESSAGE: Record<string, string> = {
  REVIEW: "Este mês está em conferência com o financeiro. Use \"Isso está errado\" para falar com a gestora.",
  CLOSED: "Este mês já foi fechado. Use \"Isso está errado\" para falar com a gestora."
};

function generateAccessCode() {
  return String(randomInt(100000, 1000000));
}

// ---------------------------------------------------------------------------
// Colaborador
// ---------------------------------------------------------------------------

simpleRouter.get("/me", portalLimiter, authenticatePortal, asyncHandler(async (req, res) => {
  const { id } = (req as PortalRequest).portalEmployee;
  await openCurrentCycle();
  const settings = await getSettings();
  const today = todayKey();
  const month = monthSchema.optional().parse(req.query.month) ?? monthOf(today, settings.cycleStartDay);
  const { startDate, endDate } = monthBounds(month, settings.cycleStartDay);

  const [employee, records, disputes, cycle] = await Promise.all([
    prisma.employee.findUniqueOrThrow({ where: { id } }),
    prisma.mealRecord.findMany({
      where: { employeeId: id, date: { gte: startDate, lte: endDate } },
      include: { managerEditedBy: { select: { name: true } } },
      orderBy: { date: "asc" }
    }),
    prisma.mealDispute.findMany({
      where: { employeeId: id, date: { gte: startDate, lte: endDate } },
      orderBy: { createdAt: "desc" }
    }),
    getCycle(month)
  ]);

  const unitPrice = priceFor(employee.contractType, settings);
  const recordByDay = new Map(records.map((record) => [formatDate(record.date), record]));

  // Dias exibidos: dias de trabalho esperados até hoje + qualquer dia com marcação.
  const dayKeys = new Set(records.map((record) => formatDate(record.date)));
  for (let cursor = new Date(startDate); cursor <= endDate; cursor = new Date(cursor.getTime() + 86_400_000)) {
    const key = formatDate(cursor);
    if (key > today) break;
    if (isExpectedDay(employee, cursor)) dayKeys.add(key);
  }

  const days = [...dayKeys].sort().reverse().map((key) => {
    const record = recordByDay.get(key);
    const dispute = disputes.find((item) => formatDate(item.date) === key);
    return {
      date: key,
      status: dayStatusOf(record),
      amount: record ? recordAmount(record, unitPrice) : 0,
      note: record?.confirmationNote ?? null,
      markedAt: record?.confirmedAt?.toISOString() ?? null,
      managerEdit: record?.managerEditedAt
        ? {
            at: record.managerEditedAt.toISOString(),
            by: record.managerEditedBy?.name ?? "Gestora",
            reason: record.managerEditReason,
            previousStatus: record.previousStatus
          }
        : null,
      dispute: dispute
        ? { id: dispute.id, status: dispute.status, message: dispute.message, response: dispute.response }
        : null
    };
  });

  const amount = roundCurrency(days.reduce((sum, day) => sum + day.amount, 0));
  const todayRecord = recordByDay.get(today);
  const todayCycle = monthOf(today, settings.cycleStartDay) === month ? cycle : await getCycle(monthOf(today, settings.cycleStartDay));

  res.json({
    employee: { id: employee.id, name: employee.name, contractType: employee.contractType },
    month,
    label: monthLabel(month, settings.cycleStartDay),
    currentMonth: monthOf(today, settings.cycleStartDay),
    cycleStatus: cycle.status,
    closed: cycle.status !== CycleStatus.OPEN,
    unitPrice,
    basketValue: settings.basketValue,
    today: {
      date: today,
      status: dayStatusOf(todayRecord),
      lockedByManager: Boolean(todayRecord?.managerEditedAt),
      locked: todayCycle.status !== CycleStatus.OPEN
    },
    totals: {
      taken: days.filter((day) => day.status === "PEGUEI").length,
      notTaken: days.filter((day) => day.status === "NAO_PEGUEI").length,
      noAnswer: days.filter((day) => day.status === "SEM_RESPOSTA").length,
      amount,
      balance: settings.basketValue === null ? null : roundCurrency(settings.basketValue - amount)
    },
    days
  });
}));

simpleRouter.post("/me/mark", portalLimiter, authenticatePortal, asyncHandler(async (req, res) => {
  const portalEmployee = (req as PortalRequest).portalEmployee;
  const input = z.object({
    date: dateSchema,
    status: statusSchema,
    note: z.string().trim().max(500).optional()
  }).parse(req.body);

  const today = todayKey();
  const settings = await getSettings();
  if (input.date > today) return res.status(422).json({ message: "Não dá para marcar um dia que ainda não chegou." });
  const cycle = await getCycle(monthOf(input.date, settings.cycleStartDay));
  if (cycle.status !== CycleStatus.OPEN) return res.status(422).json({ message: LOCKED_MESSAGE[cycle.status] });

  const note = input.note?.trim() || null;
  const isLate = input.date < today;
  if (isLate && !note) {
    return res.status(422).json({ message: "Para marcar um dia que já passou, escreva o motivo." });
  }

  const date = parseDate(input.date);
  const employee = await prisma.employee.findUniqueOrThrow({ where: { id: portalEmployee.id } });
  const existing = await prisma.mealRecord.findUnique({
    where: { employeeId_date: { employeeId: employee.id, date } }
  });

  if (existing?.managerEditedAt) {
    return res.status(409).json({ message: "A gestora já ajustou este dia. Se estiver errado, use \"Isso está errado\"." });
  }

  const unitPrice = priceFor(employee.contractType, settings);
  const data = {
    quantity: 1,
    confirmationStatus: input.status,
    confirmationSource: "SISTEMA" as const,
    confirmationNote: note,
    confirmedAt: new Date(),
    unitPrice
  };

  const record = existing
    ? await prisma.mealRecord.update({ where: { id: existing.id }, data })
    : await prisma.mealRecord.create({
        data: { ...data, employeeId: employee.id, date, periodId: (await ensurePeriodFor(date)).id, registeredById: null }
      });

  await prisma.auditLog.create({
    data: {
      entity: "MealRecord",
      entityId: record.id,
      action: existing ? "SIMPLE_EMPLOYEE_CHANGE" : "SIMPLE_EMPLOYEE_MARK",
      metadata: {
        employeeId: employee.id,
        employeeName: employee.name,
        date: input.date,
        status: input.status,
        previousStatus: existing?.confirmationStatus ?? null,
        unitPrice,
        isLate,
        note,
        ip: req.ip ?? null,
        userAgent: req.get("user-agent") ?? null
      } satisfies Prisma.JsonObject
    }
  });

  res.json({ ok: true, date: input.date, status: input.status });
}));

simpleRouter.post("/me/disputes", portalLimiter, authenticatePortal, asyncHandler(async (req, res) => {
  const portalEmployee = (req as PortalRequest).portalEmployee;
  const input = z.object({
    date: dateSchema,
    message: z.string().trim().min(3, "Explique o que está errado.").max(500)
  }).parse(req.body);

  const dispute = await prisma.mealDispute.create({
    data: { employeeId: portalEmployee.id, date: parseDate(input.date), message: input.message },
    include: { employee: { select: { name: true } } }
  });

  await prisma.auditLog.create({
    data: {
      entity: "MealDispute",
      entityId: dispute.id,
      action: "SIMPLE_DISPUTE_OPENED",
      metadata: { employeeId: portalEmployee.id, date: input.date, message: input.message }
    }
  });

  // Contestação nova com o mês em conferência devolve o mês para a gestora.
  const { cycleStartDay } = await getSettings();
  const month = monthOf(input.date, cycleStartDay);
  const cycle = await getCycle(month);
  if (cycle.status === CycleStatus.REVIEW) {
    const note = `Devolvido automaticamente: contestação nova de ${dispute.employee.name} sobre ${input.date.split("-").reverse().join("/")}.`;
    await prisma.monthCycle.update({
      where: { month },
      data: { status: CycleStatus.OPEN, returnedAt: new Date(), returnedByName: "Sistema", returnNote: note }
    });
    await prisma.auditLog.create({
      data: { entity: "MonthCycle", entityId: month, action: "SIMPLE_MONTH_AUTO_RETURNED", metadata: { disputeId: dispute.id } }
    });
  }

  res.status(201).json({ dispute: { id: dispute.id, status: dispute.status } });
}));

// Teste de notificação: o colaborador confirma na hora que o lembrete chega
// neste aparelho. Limite de 1 teste a cada 20 segundos.
simpleRouter.post("/me/push-test", portalLimiter, authenticatePortal, asyncHandler(async (req, res) => {
  const { id, name } = (req as PortalRequest).portalEmployee;
  if (!pushConfigured()) return res.status(503).json({ message: "Lembretes ainda não configurados no servidor. Avise o RH." });

  const recent = await prisma.auditLog.findFirst({
    where: { entity: "Push", action: "PUSH_TEST", entityId: id, createdAt: { gte: new Date(Date.now() - 20_000) } }
  });
  if (recent) return res.status(429).json({ message: "Aguarde alguns segundos para testar de novo." });

  const subs = await prisma.pushSubscription.findMany({ where: { employeeId: id } });
  if (subs.length === 0) {
    return res.status(404).json({ message: "Nenhum aparelho com lembrete ativo. Toque em \"Me lembrar às 14:30\" primeiro." });
  }
  const outcome = await sendToSubscriptions(subs, {
    title: "Teste de lembrete ✅",
    body: `Tudo certo, ${name.split(" ")[0]}! Os lembretes do almoço vão chegar neste aparelho.`,
    url: "/colaborador/",
    tag: `teste-${Date.now()}`
  });
  await prisma.auditLog.create({
    data: { entity: "Push", action: "PUSH_TEST", entityId: id, metadata: { devices: subs.length, ...outcome } as never }
  });
  res.json({ devices: subs.length, ...outcome });
}));

// ---------------------------------------------------------------------------
// Equipe (gestora / RH / admin / financeiro)
// ---------------------------------------------------------------------------

const staff = express.Router();
staff.use(authenticate);

async function pendingCycles(currentMonth: string) {
  const settings = await getSettings();
  const today = todayKey();
  const cycles = await prisma.monthCycle.findMany({
    where: { month: { lt: currentMonth }, status: { not: CycleStatus.CLOSED } },
    orderBy: { month: "asc" }
  });
  return cycles.map((cycle) => {
    const dueDate = dueDateOf(cycle.month, settings);
    return {
      month: cycle.month,
      label: monthLabel(cycle.month, settings.cycleStartDay),
      status: cycle.status,
      dueDate,
      overdue: cycle.status === CycleStatus.OPEN && today > dueDate,
      returnNote: cycle.status === CycleStatus.OPEN ? cycle.returnNote : null
    };
  });
}

staff.get("/day", requireRole(...MANAGERS), asyncHandler(async (req, res) => {
  const { month: currentMonth } = await openCurrentCycle();
  const dateKey = dateSchema.optional().parse(req.query.date) ?? todayKey();
  const date = parseDate(dateKey);
  const settings = await getSettings();

  const [employees, records, cycle, openDisputes, pending] = await Promise.all([
    prisma.employee.findMany({ where: { status: EmployeeStatus.ACTIVE }, orderBy: { name: "asc" } }),
    prisma.mealRecord.findMany({ where: { date }, include: { managerEditedBy: { select: { name: true } } } }),
    getCycle(monthOf(dateKey, settings.cycleStartDay)),
    prisma.mealDispute.count({ where: { status: DisputeStatus.OPEN } }),
    pendingCycles(currentMonth)
  ]);

  const recordByEmployee = new Map(records.map((record) => [record.employeeId, record]));

  const rows = employees
    .map((employee) => {
      const record = recordByEmployee.get(employee.id);
      return {
        employeeId: employee.id,
        name: employee.name,
        contractType: employee.contractType,
        expected: isExpectedDay(employee, date),
        status: dayStatusOf(record),
        note: record?.confirmationNote ?? null,
        markedAt: record?.confirmedAt?.toISOString() ?? null,
        managerEdit: record?.managerEditedAt
          ? { at: record.managerEditedAt.toISOString(), by: record.managerEditedBy?.name ?? null, reason: record.managerEditReason }
          : null,
        amount: record ? recordAmount(record, priceFor(employee.contractType, settings)) : 0
      };
    })
    // Quem não trabalha no dia e não marcou nada fica fora da conferência.
    .filter((row) => row.expected || row.status !== "SEM_RESPOSTA");

  res.json({
    date: dateKey,
    isFuture: dateKey > todayKey(),
    cycleStatus: cycle.status,
    closed: cycle.status !== CycleStatus.OPEN,
    openDisputes,
    pendingCycles: pending,
    counts: {
      taken: rows.filter((row) => row.status === "PEGUEI").length,
      notTaken: rows.filter((row) => row.status === "NAO_PEGUEI").length,
      noAnswer: rows.filter((row) => row.status === "SEM_RESPOSTA").length
    },
    rows
  });
}));

const managerMarkSchema = z.object({
  employeeId: z.string().uuid(),
  date: dateSchema,
  status: statusSchema,
  reason: z.string().trim().min(3, "Informe o motivo da alteração.").max(300)
});

async function managerMark(actor: AuthenticatedRequest["user"], input: z.infer<typeof managerMarkSchema>) {
  const settings = await getSettings();
  if (input.date > todayKey()) return { status: 422, message: "Não dá para marcar um dia futuro." } as const;
  const cycle = await getCycle(monthOf(input.date, settings.cycleStartDay));
  if (cycle.status !== CycleStatus.OPEN) {
    return {
      status: 422,
      message: cycle.status === CycleStatus.REVIEW
        ? "Mês em conferência com o financeiro. Peça para o financeiro devolver para alterar."
        : "Mês fechado. Peça ao RH para reabrir."
    } as const;
  }

  const date = parseDate(input.date);
  const employee = await prisma.employee.findUnique({ where: { id: input.employeeId } });
  if (!employee) return { status: 404, message: "Funcionário não encontrado." } as const;

  const unitPrice = priceFor(employee.contractType, settings);
  const existing = await prisma.mealRecord.findUnique({
    where: { employeeId_date: { employeeId: employee.id, date } }
  });
  const previousStatus = existing && existing.quantity > 0 ? existing.confirmationStatus : null;

  const data = {
    quantity: 1,
    confirmationStatus: input.status,
    confirmedAt: new Date(),
    unitPrice,
    managerEditedAt: new Date(),
    managerEditedById: actor.id,
    managerEditReason: input.reason,
    previousStatus
  };

  const record = existing
    ? await prisma.mealRecord.update({ where: { id: existing.id }, data })
    : await prisma.mealRecord.create({
        data: { ...data, employeeId: employee.id, date, periodId: (await ensurePeriodFor(date)).id, registeredById: actor.id }
      });

  await prisma.auditLog.create({
    data: {
      actorId: actor.id,
      entity: "MealRecord",
      entityId: record.id,
      action: "SIMPLE_MANAGER_MARK",
      metadata: {
        employeeId: employee.id,
        employeeName: employee.name,
        date: input.date,
        status: input.status,
        previousStatus,
        reason: input.reason,
        unitPrice
      } satisfies Prisma.JsonObject
    }
  });

  return { status: 200 } as const;
}

staff.post("/day/mark", requireRole(...MANAGERS), asyncHandler(async (req, res) => {
  const result = await managerMark((req as AuthenticatedRequest).user, managerMarkSchema.parse(req.body));
  if (result.status !== 200) return res.status(result.status).json({ message: result.message });
  res.json({ ok: true });
}));

// Resolve vários "sem resposta" de uma vez (mesmo motivo); cada dia fica
// registrado individualmente na auditoria e na aba Ajustes da planilha.
staff.post("/day/mark-batch", requireRole(...MANAGERS), asyncHandler(async (req, res) => {
  const actor = (req as AuthenticatedRequest).user;
  const input = z.object({
    items: z.array(z.object({ employeeId: z.string().uuid(), date: dateSchema })).min(1).max(500),
    status: statusSchema,
    reason: z.string().trim().min(3, "Informe o motivo da alteração.").max(300)
  }).parse(req.body);

  let done = 0;
  for (const item of input.items) {
    const result = await managerMark(actor, { ...item, status: input.status, reason: input.reason });
    if (result.status !== 200) return res.status(result.status).json({ message: result.message, done });
    done += 1;
  }
  res.json({ ok: true, done });
}));

staff.get("/disputes", requireRole(...MANAGERS), asyncHandler(async (req, res) => {
  const status = z.enum(["OPEN", "RESOLVED"]).optional().parse(req.query.status) ?? "OPEN";
  const disputes = await prisma.mealDispute.findMany({
    where: { status },
    include: { employee: { select: { name: true } }, resolvedBy: { select: { name: true } } },
    orderBy: { createdAt: status === "OPEN" ? "asc" : "desc" },
    take: 100
  });

  res.json({
    disputes: disputes.map((dispute) => ({
      id: dispute.id,
      employeeId: dispute.employeeId,
      employeeName: dispute.employee.name,
      date: formatDate(dispute.date),
      message: dispute.message,
      status: dispute.status,
      response: dispute.response,
      createdAt: dispute.createdAt.toISOString(),
      resolvedAt: dispute.resolvedAt?.toISOString() ?? null,
      resolvedBy: dispute.resolvedBy?.name ?? null
    }))
  });
}));

staff.post("/disputes/:id/resolve", requireRole(...MANAGERS), asyncHandler(async (req, res) => {
  const actor = (req as AuthenticatedRequest).user;
  const input = z.object({ response: z.string().trim().min(2, "Escreva uma resposta.").max(500) }).parse(req.body);
  const dispute = await prisma.mealDispute.update({
    where: { id: req.params.id },
    data: { status: DisputeStatus.RESOLVED, response: input.response, resolvedAt: new Date(), resolvedById: actor.id }
  });

  await prisma.auditLog.create({
    data: {
      actorId: actor.id,
      entity: "MealDispute",
      entityId: dispute.id,
      action: "SIMPLE_DISPUTE_RESOLVED",
      metadata: { response: input.response }
    }
  });

  res.json({ ok: true });
}));

// --- Mês --------------------------------------------------------------------

async function currentMonth() {
  const { cycleStartDay } = await getSettings();
  return monthOf(todayKey(), cycleStartDay);
}

async function latestVersion(month: string) {
  return prisma.monthCycleVersion.findFirst({ where: { month }, orderBy: { version: "desc" } });
}

// Dados do mês: fechado = snapshot da versão aprovada; senão, ao vivo.
async function monthPayload(month: string) {
  const settings = await getSettings();
  const cycle = await getCycle(month);
  const versions = await prisma.monthCycleVersion.findMany({ where: { month }, orderBy: { version: "desc" } });
  const approved = cycle.status === CycleStatus.CLOSED ? versions[0] : null;
  const report = approved ? (approved.snapshot as unknown as MonthReport) : await buildMonthReport(month);
  const dueDate = dueDateOf(month, settings);

  return {
    ...report,
    currentMonth: monthOf(todayKey(), settings.cycleStartDay),
    cycle: {
      status: cycle.status,
      version: cycle.version,
      sentAt: cycle.sentAt?.toISOString() ?? null,
      sentByName: cycle.sentByName,
      returnedAt: cycle.returnedAt?.toISOString() ?? null,
      returnedByName: cycle.returnedByName,
      returnNote: cycle.returnNote,
      dueDate,
      overdue: cycle.status === CycleStatus.OPEN && todayKey() > dueDate
    },
    approval: approved
      ? {
          version: approved.version,
          approvedAt: approved.approvedAt.toISOString(),
          approvedByName: approved.approvedByName,
          sentByName: approved.sentByName,
          hash: approved.snapshotHash,
          selfApproved: approved.selfApproved
        }
      : null,
    versions: versions.map((version) => ({
      version: version.version,
      approvedAt: version.approvedAt.toISOString(),
      approvedByName: version.approvedByName,
      sentByName: version.sentByName,
      hash: version.snapshotHash,
      selfApproved: version.selfApproved,
      reopenedAt: version.reopenedAt?.toISOString() ?? null,
      reopenedByName: version.reopenedByName,
      reopenReason: version.reopenReason
    })),
    checklist: cycle.status === CycleStatus.OPEN ? buildChecklist(report) : null
  };
}

staff.get("/month", requireRole(...READERS), asyncHandler(async (req, res) => {
  await openCurrentCycle();
  const month = monthSchema.optional().parse(req.query.month) ?? await currentMonth();
  res.json(await monthPayload(month));
}));

// Lista de meses (tela do financeiro).
staff.get("/months", requireRole(...READERS), asyncHandler(async (_req, res) => {
  await openCurrentCycle();
  const settings = await getSettings();
  const cycles = await prisma.monthCycle.findMany({
    orderBy: { month: "desc" },
    take: 24,
    include: { versions: { orderBy: { version: "desc" }, take: 1 } }
  });
  res.json({
    months: cycles.map((cycle) => ({
      month: cycle.month,
      label: monthLabel(cycle.month, settings.cycleStartDay),
      status: cycle.status,
      version: cycle.version,
      sentAt: cycle.sentAt?.toISOString() ?? null,
      sentByName: cycle.sentByName,
      approvedAt: cycle.status === CycleStatus.CLOSED ? cycle.versions[0]?.approvedAt.toISOString() ?? null : null,
      approvedByName: cycle.status === CycleStatus.CLOSED ? cycle.versions[0]?.approvedByName ?? null : null,
      dueDate: dueDateOf(cycle.month, settings)
    }))
  });
}));

staff.get("/month/export", requireRole(...READERS), asyncHandler(async (req, res) => {
  const month = monthSchema.optional().parse(req.query.month) ?? await currentMonth();
  const versionNumber = z.coerce.number().int().positive().optional().parse(req.query.version);
  const cycle = await getCycle(month);

  let report: MonthReport;
  let meta: Parameters<typeof buildMonthWorkbook>[1];
  const version = versionNumber
    ? await prisma.monthCycleVersion.findUnique({ where: { month_version: { month, version: versionNumber } } })
    : cycle.status === CycleStatus.CLOSED ? await latestVersion(month) : null;

  if (versionNumber && !version) return res.status(404).json({ message: "Versão não encontrada." });

  if (version) {
    report = version.snapshot as unknown as MonthReport;
    meta = {
      status: "APROVADO",
      version: version.version,
      sentByName: version.sentByName,
      sentAt: version.sentAt?.toISOString() ?? null,
      approvedByName: version.approvedByName,
      approvedAt: version.approvedAt.toISOString(),
      hash: version.snapshotHash,
      selfApproved: version.selfApproved
    };
  } else {
    report = await buildMonthReport(month);
    meta = {
      status: cycle.status === CycleStatus.REVIEW ? "EM_CONFERENCIA" : "ABERTO",
      version: cycle.version,
      sentByName: cycle.sentByName,
      sentAt: cycle.sentAt?.toISOString() ?? null,
      approvedByName: null,
      approvedAt: null,
      hash: hashSnapshot(report),
      selfApproved: false
    };
  }

  const buffer = await buildMonthWorkbook(report, meta);
  const suffix = meta.status === "APROVADO" ? `v${meta.version}` : "PREVIA-NAO-APROVADA";
  res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  res.setHeader("Content-Disposition", `attachment; filename="almocos-${month}-${suffix}.xlsx"`);
  res.setHeader("X-Snapshot-Hash", meta.hash);
  res.send(buffer);
}));

// Gestora envia para o financeiro (checklist obrigatório, sem "forçar").
staff.post("/month/send", requireRole(...MANAGERS), asyncHandler(async (req, res) => {
  const actor = (req as AuthenticatedRequest).user;
  const { month } = z.object({ month: monthSchema }).parse(req.body);
  const cycle = await getCycle(month);
  if (cycle.status !== CycleStatus.OPEN) {
    return res.status(409).json({ message: cycle.status === CycleStatus.REVIEW ? "Este mês já está com o financeiro." : "Este mês já está fechado." });
  }

  const report = await buildMonthReport(month);
  const checklist = buildChecklist(report);
  if (!checklist.ok) {
    return res.status(409).json({ message: "Resolva as pendências antes de enviar.", checklist });
  }

  await prisma.monthCycle.upsert({
    where: { month },
    create: { month, status: CycleStatus.REVIEW, sentAt: new Date(), sentById: actor.id, sentByName: actor.name },
    update: { status: CycleStatus.REVIEW, sentAt: new Date(), sentById: actor.id, sentByName: actor.name, returnNote: null }
  });
  await prisma.auditLog.create({
    data: {
      actorId: actor.id,
      entity: "MonthCycle",
      entityId: month,
      action: "SIMPLE_MONTH_SENT",
      metadata: { total: report.totals.amount, employees: report.totals.employees, hash: hashSnapshot(report) }
    }
  });

  res.json(await monthPayload(month));
}));

// Financeiro aprova: grava a versão imutável (snapshot + hash) e fecha.
staff.post("/month/approve", requireRole(...APPROVERS), asyncHandler(async (req, res) => {
  const actor = (req as AuthenticatedRequest).user;
  const { month } = z.object({ month: monthSchema }).parse(req.body);
  const cycle = await prisma.monthCycle.findUnique({ where: { month } });
  if (!cycle || cycle.status !== CycleStatus.REVIEW) {
    return res.status(409).json({ message: "Só dá para aprovar um mês que a gestora enviou para conferência." });
  }

  const selfApproved = cycle.sentById === actor.id;
  if (selfApproved && actor.role !== Role.ADMIN) {
    return res.status(403).json({ message: "Quem enviou o mês não pode aprovar. Outra pessoa (financeiro) precisa aprovar." });
  }

  const report = await buildMonthReport(month);
  const hash = hashSnapshot(report);
  await prisma.$transaction([
    prisma.monthCycleVersion.create({
      data: {
        month,
        version: cycle.version,
        snapshot: report as unknown as Prisma.InputJsonValue,
        snapshotHash: hash,
        sentById: cycle.sentById,
        sentByName: cycle.sentByName,
        sentAt: cycle.sentAt,
        approvedById: actor.id,
        approvedByName: actor.name,
        selfApproved
      }
    }),
    prisma.monthCycle.update({ where: { month }, data: { status: CycleStatus.CLOSED } }),
    prisma.auditLog.create({
      data: {
        actorId: actor.id,
        entity: "MonthCycle",
        entityId: month,
        action: "SIMPLE_MONTH_APPROVED",
        metadata: { version: cycle.version, hash, total: report.totals.amount, selfApproved }
      }
    })
  ]);

  res.json(await monthPayload(month));
}));

// Financeiro devolve para a gestora com apontamentos.
staff.post("/month/return", requireRole(...APPROVERS), asyncHandler(async (req, res) => {
  const actor = (req as AuthenticatedRequest).user;
  const input = z.object({
    month: monthSchema,
    note: z.string().trim().min(5, "Escreva o que precisa ser corrigido.").max(1000)
  }).parse(req.body);
  const cycle = await prisma.monthCycle.findUnique({ where: { month: input.month } });
  if (!cycle || cycle.status !== CycleStatus.REVIEW) {
    return res.status(409).json({ message: "Só dá para devolver um mês que está em conferência." });
  }

  await prisma.monthCycle.update({
    where: { month: input.month },
    data: { status: CycleStatus.OPEN, returnedAt: new Date(), returnedByName: actor.name, returnNote: input.note }
  });
  await prisma.auditLog.create({
    data: { actorId: actor.id, entity: "MonthCycle", entityId: input.month, action: "SIMPLE_MONTH_RETURNED", metadata: { note: input.note } }
  });

  res.json(await monthPayload(input.month));
}));

// RH/Admin reabrem um mês fechado: nova versão; a anterior fica guardada.
staff.post("/month/reopen", requireRole(Role.RH, Role.ADMIN), asyncHandler(async (req, res) => {
  const actor = (req as AuthenticatedRequest).user;
  const input = z.object({
    month: monthSchema,
    reason: z.string().trim().min(5, "Informe o motivo da reabertura.").max(500)
  }).parse(req.body);
  const cycle = await prisma.monthCycle.findUnique({ where: { month: input.month } });
  if (!cycle || cycle.status !== CycleStatus.CLOSED) return res.status(409).json({ message: "Este mês não está fechado." });

  const last = await latestVersion(input.month);
  await prisma.$transaction([
    ...(last
      ? [prisma.monthCycleVersion.update({
          where: { id: last.id },
          data: { reopenedAt: new Date(), reopenedByName: actor.name, reopenReason: input.reason }
        })]
      : []),
    prisma.monthCycle.update({
      where: { month: input.month },
      data: {
        status: CycleStatus.OPEN,
        version: cycle.version + 1,
        sentAt: null,
        sentById: null,
        sentByName: null,
        returnedAt: new Date(),
        returnedByName: actor.name,
        returnNote: `Reaberto (versão ${cycle.version + 1}): ${input.reason}`
      }
    }),
    prisma.auditLog.create({
      data: {
        actorId: actor.id,
        entity: "MonthCycle",
        entityId: input.month,
        action: "SIMPLE_MONTH_REOPENED",
        metadata: { reason: input.reason, newVersion: cycle.version + 1 }
      }
    })
  ]);

  res.json(await monthPayload(input.month));
}));

// Fechamento antigo (1 passo, com "forçar") foi substituído pelo fluxo duplo.
staff.post("/month/close", requireRole(...MANAGERS), (_req, res) => {
  res.status(410).json({ message: "Use \"Enviar para o financeiro\" (/month/send). O financeiro aprova em /month/approve." });
});

// --- Lembretes: situação para a gestora ------------------------------------

staff.get("/push-status", requireRole(...MANAGERS), asyncHandler(async (_req, res) => {
  const [subs, runs] = await Promise.all([
    prisma.pushSubscription.findMany({ select: { employeeId: true, endpoint: true } }),
    prisma.auditLog.findMany({ where: { action: "PUSH_REMINDER_RUN" }, orderBy: { createdAt: "desc" }, take: 7 })
  ]);
  res.json({
    configured: pushConfigured(),
    subscriptions: subs.length,
    people: new Set(subs.map((sub) => sub.employeeId)).size,
    runs: runs.map((run) => ({ at: run.createdAt.toISOString(), ...(run.metadata as Record<string, unknown>) }))
  });
}));

// --- Restaurante: exceções da alternância (plano 005) -----------------------

staff.get("/restaurant-weeks", requireRole(...READERS), asyncHandler(async (_req, res) => {
  const rows = await prisma.restaurantWeekOverride.findMany({ orderBy: { weekStart: "desc" }, take: 100 });
  res.json({
    overrides: rows.map((row) => ({
      weekStart: formatDate(row.weekStart),
      paysRestaurant: row.paysRestaurant,
      reason: row.reason,
      createdByName: row.createdByName,
      createdAt: row.createdAt.toISOString()
    }))
  });
}));

staff.put("/restaurant-weeks/:weekStart", requireRole(...MANAGERS), asyncHandler(async (req, res) => {
  const actor = (req as AuthenticatedRequest).user;
  const weekStart = dateSchema.parse(req.params.weekStart);
  if (!isMonday(weekStart)) return res.status(422).json({ message: "A semana deve começar numa segunda-feira." });
  const input = z.object({
    paysRestaurant: z.boolean(),
    reason: z.string().trim().min(3, "Informe o motivo da exceção.").max(300)
  }).parse(req.body);

  const row = await prisma.restaurantWeekOverride.upsert({
    where: { weekStart: parseDate(weekStart) },
    update: { ...input, createdById: actor.id, createdByName: actor.name, createdAt: new Date() },
    create: { weekStart: parseDate(weekStart), ...input, createdById: actor.id, createdByName: actor.name }
  });
  await prisma.auditLog.create({
    data: { actorId: actor.id, entity: "RestaurantWeekOverride", entityId: weekStart, action: "SIMPLE_RESTAURANT_WEEK_OVERRIDE", metadata: input }
  });
  res.json({ ok: true, weekStart: formatDate(row.weekStart) });
}));

staff.delete("/restaurant-weeks/:weekStart", requireRole(...MANAGERS), asyncHandler(async (req, res) => {
  const actor = (req as AuthenticatedRequest).user;
  const weekStart = dateSchema.parse(req.params.weekStart);
  const removed = await prisma.restaurantWeekOverride.deleteMany({ where: { weekStart: parseDate(weekStart) } });
  if (removed.count === 0) return res.status(404).json({ message: "Esta semana não tem exceção." });
  await prisma.auditLog.create({
    data: { actorId: actor.id, entity: "RestaurantWeekOverride", entityId: weekStart, action: "SIMPLE_RESTAURANT_WEEK_OVERRIDE_REMOVED" }
  });
  res.json({ ok: true });
}));

// --- Configurações e funcionários ------------------------------------------

staff.get("/settings", requireRole(...READERS), asyncHandler(async (_req, res) => {
  res.json({ settings: await getSettings() });
}));

staff.put("/settings", requireRole(...MANAGERS), asyncHandler(async (req, res) => {
  const actor = (req as AuthenticatedRequest).user;
  const input = z.object({
    cltPrice: z.number().min(0).max(1000),
    pjPrice: z.number().min(0).max(1000),
    basketValue: z.number().min(0).max(100000).nullable(),
    cycleStartDay: z.number().int().min(1).max(28).optional(),
    closeDueDays: z.number().int().min(0).max(28).optional(),
    restaurantName: z.string().trim().min(2).max(60).optional(),
    alternationEnabled: z.boolean().optional(),
    alternationStartDate: dateSchema.nullable().optional()
      .refine((value) => !value || isMonday(value), "A primeira semana \"sim\" deve começar numa segunda-feira."),
    compensationTarget: z.number().min(0).max(1_000_000).nullable().optional()
  }).parse(req.body);

  if (input.alternationEnabled && !input.alternationStartDate && !(await getSettings()).alternationStartDate) {
    return res.status(422).json({ message: "Informe a segunda-feira da primeira semana paga ao restaurante." });
  }

  const before = await getSettings();
  const { alternationStartDate, ...rest } = input;
  const data = {
    ...rest,
    ...(alternationStartDate !== undefined ? { alternationStartDate: alternationStartDate ? parseDate(alternationStartDate) : null } : {})
  };
  await prisma.appSettings.upsert({ where: { id: 1 }, update: data, create: { id: 1, ...data } });
  await prisma.auditLog.create({
    data: {
      actorId: actor.id,
      entity: "AppSettings",
      entityId: "1",
      action: "SIMPLE_SETTINGS_UPDATED",
      metadata: { before, after: input } as unknown as Prisma.InputJsonValue
    }
  });

  res.json({ settings: await getSettings() });
}));

staff.get("/employees", requireRole(...MANAGERS), asyncHandler(async (_req, res) => {
  const employees = await prisma.employee.findMany({ orderBy: [{ status: "asc" }, { name: "asc" }] });
  res.json({
    employees: employees.map((employee) => ({
      id: employee.id,
      name: employee.name,
      status: employee.status,
      contractType: employee.contractType,
      contractConfirmed: employee.contractConfirmedAt !== null,
      registration: employee.registration,
      scheduleType: employee.scheduleType,
      portalAccess: !employee.accessCodeHash ? "none" : !employee.firstPortalAccessAt ? "pending" : "active",
      lastPortalAccessAt: employee.lastPortalAccessAt?.toISOString() ?? null
    }))
  });
}));

const employeeInput = z.object({
  name: z.string().trim().min(2, "Informe o nome."),
  contractType: z.nativeEnum(ContractType),
  scheduleType: z.enum(["MON_FRI", "MON_SUN"]).optional(),
  registration: z.string().trim().max(30).nullable().optional()
});

staff.post("/employees", requireRole(...MANAGERS), asyncHandler(async (req, res) => {
  const actor = (req as AuthenticatedRequest).user;
  const input = employeeInput.parse(req.body);
  const code = generateAccessCode();
  const employee = await prisma.employee.create({
    data: {
      name: input.name,
      contractType: input.contractType,
      // A gestora escolheu o tipo ao cadastrar: já nasce confirmado.
      contractConfirmedAt: new Date(),
      registration: input.registration || null,
      scheduleType: input.scheduleType ?? "MON_FRI",
      accessCodeHash: await bcrypt.hash(code, 10),
      accessCodeUpdatedAt: new Date()
    }
  });
  await prisma.auditLog.create({
    data: { actorId: actor.id, entity: "Employee", entityId: employee.id, action: "SIMPLE_EMPLOYEE_CREATED", metadata: input }
  });
  res.status(201).json({ employee: { id: employee.id, name: employee.name }, code });
}));

staff.put("/employees/:id", requireRole(...MANAGERS), asyncHandler(async (req, res) => {
  const actor = (req as AuthenticatedRequest).user;
  const input = employeeInput.partial().extend({ status: z.nativeEnum(EmployeeStatus).optional() }).parse(req.body);
  const data: Prisma.EmployeeUpdateInput = { ...input, registration: input.registration === "" ? null : input.registration };
  // Trocar o tipo pela gestora conta como conferência do contrato.
  if (input.contractType) data.contractConfirmedAt = new Date();
  // Desligar registra a data de saída (para o alerta "desligados no mês").
  if (input.status === EmployeeStatus.INACTIVE) data.terminationDate = parseDate(todayKey());
  if (input.status === EmployeeStatus.ACTIVE) data.terminationDate = null;
  const before = await prisma.employee.findUniqueOrThrow({ where: { id: req.params.id } });
  const employee = await prisma.employee.update({ where: { id: req.params.id }, data });

  // Tipo de contrato corrigido: o valor dos almoços de meses ainda ABERTOS
  // estava errado desde o início, então é recalculado. Meses em conferência
  // ou fechados não mudam (precisam ser devolvidos/reabertos antes).
  let repriced = 0;
  if (input.contractType && input.contractType !== before.contractType) {
    const settings = await getSettings();
    const newPrice = priceFor(input.contractType, settings);
    const locked = new Set((await prisma.monthCycle.findMany({
      where: { status: { not: CycleStatus.OPEN } }, select: { month: true }
    })).map((cycle) => cycle.month));
    const records = await prisma.mealRecord.findMany({ where: { employeeId: employee.id }, select: { id: true, date: true } });
    const ids = records
      .filter((record) => !locked.has(monthOf(formatDate(record.date), settings.cycleStartDay)))
      .map((record) => record.id);
    if (ids.length) repriced = (await prisma.mealRecord.updateMany({ where: { id: { in: ids } }, data: { unitPrice: newPrice } })).count;
  }

  await prisma.auditLog.create({
    data: {
      actorId: actor.id,
      entity: "Employee",
      entityId: employee.id,
      action: "SIMPLE_EMPLOYEE_UPDATED",
      metadata: { ...input, previousContractType: before.contractType, repriced }
    }
  });
  res.json({ ok: true, repriced });
}));

// Confirma o tipo de contrato (CLT/PJ) de vários funcionários de uma vez.
staff.post("/employees/confirm-contracts", requireRole(...MANAGERS), asyncHandler(async (req, res) => {
  const actor = (req as AuthenticatedRequest).user;
  const { ids } = z.object({ ids: z.array(z.string().uuid()).min(1).max(500) }).parse(req.body);
  const result = await prisma.employee.updateMany({ where: { id: { in: ids } }, data: { contractConfirmedAt: new Date() } });
  await prisma.auditLog.create({
    data: { actorId: actor.id, entity: "Employee", action: "SIMPLE_CONTRACTS_CONFIRMED", metadata: { ids, count: result.count } }
  });
  res.json({ ok: true, count: result.count });
}));

// Gera (ou reemite) o código de 6 dígitos. Mostrado UMA vez para entregar.
staff.post("/employees/:id/code", requireRole(...MANAGERS), asyncHandler(async (req, res) => {
  const actor = (req as AuthenticatedRequest).user;
  const code = generateAccessCode();
  const employee = await prisma.employee.update({
    where: { id: req.params.id },
    data: { accessCodeHash: await bcrypt.hash(code, 10), accessCodeUpdatedAt: new Date() }
  });
  await prisma.auditLog.create({
    data: { actorId: actor.id, entity: "Employee", entityId: employee.id, action: "ACCESS_CODE_SET", metadata: { mode: "simple" } }
  });
  res.json({ employeeName: employee.name, code });
}));

simpleRouter.use(staff);

// Reexporta para o cron (abertura automática) e testes.
export { isMonthLocked };
