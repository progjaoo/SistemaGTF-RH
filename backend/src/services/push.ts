import webpush from "web-push";
import cron from "node-cron";
import { EmployeeStatus } from "@prisma/client";
import { config } from "../config.js";
import { prisma } from "../lib/prisma.js";
import { parseDate } from "../lib/dates.js";
import { formatDateKeyInSaoPaulo } from "../services/date-rules.js";
import { dayStatusOf, isExpectedDay, isMonthLocked, openCurrentCycle } from "./simple-mode.js";

// Sem chaves (dev local sem .env), web-push lançaria no import e o boot
// da API cairia — inclusive nos testes, que importam server.ts. Com o
// guard o lembrete só fica desativado até as chaves chegarem.
if (config.vapidPublicKey && config.vapidPrivateKey) {
  webpush.setVapidDetails(config.vapidContact, config.vapidPublicKey, config.vapidPrivateKey);
} else {
  console.warn("[push] VAPID_PUBLIC_KEY/VAPID_PRIVATE_KEY ausentes — lembretes push desativados.");
}

type Subscription = { endpoint: string; p256dh: string; auth: string };

export type PushOutcome = {
  sent: number;
  removed: number; // inscrições mortas (404/410) apagadas
  failed: Array<{ service: string; statusCode: number | null; message: string }>;
};

function serviceOf(endpoint: string) {
  try {
    return new URL(endpoint).host;
  } catch {
    return "desconhecido";
  }
}

export function pushConfigured() {
  return Boolean(config.vapidPublicKey && config.vapidPrivateKey);
}

// Envia para uma lista de inscrições. Opções pensadas para o iPhone (Apple
// Web Push): prioridade alta e validade de 4h — depois disso o lembrete do
// almoço não faz mais sentido. Inscrição morta (404/410) é apagada.
export async function sendToSubscriptions(subs: Subscription[], payload: Record<string, unknown>): Promise<PushOutcome> {
  const outcome: PushOutcome = { sent: 0, removed: 0, failed: [] };
  const body = JSON.stringify(payload);
  for (const sub of subs) {
    try {
      await webpush.sendNotification(
        { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
        body,
        { TTL: 4 * 60 * 60, urgency: "high" }
      );
      outcome.sent += 1;
    } catch (error) {
      const statusCode = (error as { statusCode?: number }).statusCode ?? null;
      if (statusCode === 404 || statusCode === 410) {
        await prisma.pushSubscription.deleteMany({ where: { endpoint: sub.endpoint } });
        outcome.removed += 1;
      } else {
        const message = String((error as { body?: string }).body ?? (error as Error).message ?? error).slice(0, 200);
        outcome.failed.push({ service: serviceOf(sub.endpoint), statusCode, message });
        console.error(`[push] falha (${statusCode ?? "sem status"}) em ${serviceOf(sub.endpoint)}: ${message}`);
      }
    }
  }
  return outcome;
}

async function recordRun(metadata: Record<string, unknown>) {
  // Os logs da Vercel (Hobby) duram ~1h: o histórico fica no banco.
  await prisma.auditLog.create({ data: { entity: "Push", action: "PUSH_REMINDER_RUN", metadata: metadata as never } })
    .catch((error) => console.error("[push] não registrou a execução:", error));
}

// Lembrete do modo simples: só para quem trabalha hoje, ainda não respondeu
// e com o mês aberto. No máximo um por pessoa por dia (tag com a data).
export async function sendLunchReminders(todayKey = formatDateKeyInSaoPaulo()) {
  if (!pushConfigured()) {
    console.log(`[push] sem chaves VAPID, lembrete pulado.`);
    await recordRun({ date: todayKey, skipped: true, reason: "no-vapid" });
    return { sent: 0, skipped: true as const, reason: "no-vapid" };
  }
  const { month } = await openCurrentCycle(todayKey);
  if (await isMonthLocked(month)) {
    console.log(`[push] mês ${month} não está aberto, lembrete pulado.`);
    await recordRun({ date: todayKey, skipped: true, reason: "month-locked" });
    return { sent: 0, skipped: true as const, reason: "month-locked" };
  }

  const today = parseDate(todayKey);
  const subs = await prisma.pushSubscription.findMany({
    where: { employee: { status: EmployeeStatus.ACTIVE } },
    include: { employee: { include: { mealRecords: { where: { date: today } } } } }
  });
  const alreadyAnswered = new Set<string>();
  const dayOff = new Set<string>();
  const targets = subs.filter((sub) => {
    if (!isExpectedDay(sub.employee, today)) {
      dayOff.add(sub.employeeId);
      return false;
    }
    if (dayStatusOf(sub.employee.mealRecords[0]) !== "SEM_RESPOSTA") {
      alreadyAnswered.add(sub.employeeId);
      return false;
    }
    return true;
  });

  const outcome = await sendToSubscriptions(targets, {
    title: "Hora do almoço 🍽️",
    body: "Você ainda não marcou o almoço de hoje. Toque para marcar.",
    url: "/colaborador/",
    tag: `almoco-${todayKey}`
  });
  const summary = {
    date: todayKey,
    subscriptions: subs.length,
    people: new Set(subs.map((sub) => sub.employeeId)).size,
    alreadyAnswered: alreadyAnswered.size,
    dayOff: dayOff.size,
    targets: targets.length,
    ...outcome
  };
  console.log(`[push] lembrete: ${JSON.stringify(summary)}`);
  await recordRun(summary);
  return { ...outcome, targets: targets.length, skipped: false as const };
}

export function startLunchReminderScheduler() {
  cron.schedule("10 0 * * *", () => {
    void openCurrentCycle().catch((error) => console.error("[ciclo] erro na abertura automática:", error));
  }, { timezone: "America/Sao_Paulo" });
  cron.schedule("30 14 * * *", () => {
    void sendLunchReminders().catch((error) => console.error("[push] erro no agendador:", error));
  }, { timezone: "America/Sao_Paulo" });
}
