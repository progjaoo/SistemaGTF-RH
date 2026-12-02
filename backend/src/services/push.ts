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

// Lembrete do modo simples: só para quem trabalha hoje, ainda não respondeu
// e com o mês aberto. No máximo um por pessoa por dia (tag com a data).
export async function sendLunchReminders(todayKey = formatDateKeyInSaoPaulo()) {
  if (!config.vapidPublicKey || !config.vapidPrivateKey) {
    console.log(`[push] sem chaves VAPID, lembrete pulado.`);
    return { sent: 0, skipped: true as const, reason: "no-vapid" };
  }
  const { month } = await openCurrentCycle(todayKey);
  if (await isMonthLocked(month)) {
    console.log(`[push] mês ${month} não está aberto, lembrete pulado.`);
    return { sent: 0, skipped: true as const, reason: "month-locked" };
  }

  const today = parseDate(todayKey);
  const subs = await prisma.pushSubscription.findMany({
    where: { employee: { status: EmployeeStatus.ACTIVE } },
    include: { employee: { include: { mealRecords: { where: { date: today } } } } }
  });
  const targets = subs.filter((sub) =>
    isExpectedDay(sub.employee, today) && dayStatusOf(sub.employee.mealRecords[0]) === "SEM_RESPOSTA"
  );

  const payload = JSON.stringify({
    title: "Hora do almoço 🍽️",
    body: "Você ainda não marcou o almoço de hoje. Toque para marcar.",
    url: "/colaborador/",
    tag: `almoco-${todayKey}`
  });
  let sent = 0;
  for (const sub of targets) {
    try {
      await webpush.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, payload);
      sent++;
    } catch (error) {
      // 404/410 = inscrição morta → limpa para não tentar de novo.
      const statusCode = (error as { statusCode?: number }).statusCode;
      if (statusCode === 404 || statusCode === 410) {
        await prisma.pushSubscription.deleteMany({ where: { endpoint: sub.endpoint } });
      } else {
        console.error(`[push] falha ao enviar para ${sub.endpoint}:`, error);
      }
    }
  }
  console.log(`[push] lembrete enviado para ${sent}/${targets.length} (inscritos: ${subs.length}).`);
  return { sent, targets: targets.length, skipped: false as const };
}

export function startLunchReminderScheduler() {
  cron.schedule("10 0 * * *", () => {
    void openCurrentCycle().catch((error) => console.error("[ciclo] erro na abertura automática:", error));
  }, { timezone: "America/Sao_Paulo" });
  cron.schedule("30 14 * * *", () => {
    void sendLunchReminders().catch((error) => console.error("[push] erro no agendador:", error));
  }, { timezone: "America/Sao_Paulo" });
}
