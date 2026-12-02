// Alternância de pagamento ao restaurante (plano 005).
//
// Os colaboradores são descontados TODAS as semanas. A empresa paga o
// restaurante só nas semanas "sim"; a semana "não" compensa o 1º mês do
// contrato. Semana = segunda a domingo. A primeira semana "sim" é a da
// segunda-feira `startDate`; daí alterna sim/não sem reiniciar no mês.
// Cada dia pertence ao ciclo do mês dele; a semana mantém o sim/não.
import { roundCurrency } from "./calculations.js";

const DAY = 86_400_000;

export type AlternationConfig = {
  enabled: boolean;
  startDate: string | null; // "AAAA-MM-DD", segunda-feira
};

export type WeekOverride = { paysRestaurant: boolean; reason: string; createdByName?: string | null };

function toDate(key: string) {
  return new Date(`${key}T00:00:00.000Z`);
}

function toKey(date: Date) {
  return date.toISOString().slice(0, 10);
}

export function isMonday(dateKey: string) {
  return toDate(dateKey).getUTCDay() === 1;
}

export function weekStartOf(dateKey: string) {
  const date = toDate(dateKey);
  const offset = (date.getUTCDay() + 6) % 7; // segunda = 0
  return toKey(new Date(date.getTime() - offset * DAY));
}

export function addDays(dateKey: string, days: number) {
  return toKey(new Date(toDate(dateKey).getTime() + days * DAY));
}

// Regra padrão (sem exceção) para a semana que começa em `weekStart`.
export function defaultPays(weekStart: string, config: AlternationConfig) {
  if (!config.enabled || !config.startDate) return true;
  const start = weekStartOf(config.startDate);
  if (weekStart < start) return true; // antes do acordo: tudo pago
  const weeks = Math.round((toDate(weekStart).getTime() - toDate(start).getTime()) / (7 * DAY));
  return weeks % 2 === 0;
}

export function paysRestaurant(weekStart: string, config: AlternationConfig, overrides: Map<string, WeekOverride>) {
  const override = config.enabled ? overrides.get(weekStart) : undefined;
  return override ? override.paysRestaurant : defaultPays(weekStart, config);
}

export type RestaurantWeek = {
  weekStart: string;
  weekEnd: string;
  from: string; // primeiro dia da semana dentro do mês
  to: string; // último dia da semana dentro do mês
  paysRestaurant: boolean;
  override: { reason: string; by: string | null } | null;
  meals: number;
  discounted: number;
  toRestaurant: number;
};

// `dailyAmounts`: por dia do ciclo, almoços pegos e valor descontado.
export function buildRestaurantWeeks(
  cycleStart: string,
  cycleEnd: string,
  dailyAmounts: Map<string, { meals: number; amount: number }>,
  config: AlternationConfig,
  overrides: Map<string, WeekOverride>
) {
  const weeks: RestaurantWeek[] = [];
  for (let day = cycleStart; day <= cycleEnd; day = addDays(day, 1)) {
    const weekStart = weekStartOf(day);
    let week = weeks[weeks.length - 1];
    if (!week || week.weekStart !== weekStart) {
      const pays = paysRestaurant(weekStart, config, overrides);
      const override = config.enabled ? overrides.get(weekStart) : undefined;
      week = {
        weekStart,
        weekEnd: addDays(weekStart, 6),
        from: day,
        to: day,
        paysRestaurant: pays,
        override: override ? { reason: override.reason, by: override.createdByName ?? null } : null,
        meals: 0,
        discounted: 0,
        toRestaurant: 0
      };
      weeks.push(week);
    }
    week.to = day;
    const totals = dailyAmounts.get(day);
    if (totals) {
      week.meals += totals.meals;
      week.discounted = roundCurrency(week.discounted + totals.amount);
    }
  }
  for (const week of weeks) week.toRestaurant = week.paysRestaurant ? week.discounted : 0;

  const discounted = roundCurrency(weeks.reduce((sum, week) => sum + week.discounted, 0));
  const toRestaurant = roundCurrency(weeks.reduce((sum, week) => sum + week.toRestaurant, 0));
  return { weeks, totals: { discounted, toRestaurant, compensation: roundCurrency(discounted - toRestaurant) } };
}
