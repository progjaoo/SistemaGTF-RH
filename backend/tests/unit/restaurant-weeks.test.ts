import { describe, expect, it } from "vitest";
import { buildRestaurantWeeks, defaultPays, isMonday, paysRestaurant, weekStartOf, type WeekOverride } from "../../src/services/restaurant-weeks.js";

const on = { enabled: true, startDate: "2026-11-02" }; // segunda-feira
const none = new Map<string, WeekOverride>();

describe("semanas do restaurante", () => {
  it("semana começa na segunda-feira", () => {
    expect(weekStartOf("2026-12-02")).toBe("2026-11-30"); // quarta -> segunda
    expect(weekStartOf("2026-12-06")).toBe("2026-11-30"); // domingo -> segunda anterior
    expect(isMonday("2026-11-30")).toBe(true);
    expect(isMonday("2026-12-01")).toBe(false);
  });

  it("alterna sim/não a partir da data, sem reiniciar no mês", () => {
    expect(defaultPays("2026-11-02", on)).toBe(true);
    expect(defaultPays("2026-11-09", on)).toBe(false);
    expect(defaultPays("2026-11-16", on)).toBe(true);
    expect(defaultPays("2026-11-30", on)).toBe(true); // 4 semanas depois
    expect(defaultPays("2026-12-07", on)).toBe(false);
  });

  it("antes da data de início e com alternância desligada, tudo é pago", () => {
    expect(defaultPays("2026-10-26", on)).toBe(true);
    expect(defaultPays("2026-11-09", { enabled: false, startDate: "2026-11-02" })).toBe(true);
  });

  it("exceção inverte só aquela semana", () => {
    const overrides = new Map<string, WeekOverride>([["2026-11-16", { paysRestaurant: false, reason: "Feriado" }]]);
    expect(paysRestaurant("2026-11-16", on, overrides)).toBe(false);
    expect(paysRestaurant("2026-11-23", on, overrides)).toBe(false); // segue a ordem original
    expect(paysRestaurant("2026-11-30", on, overrides)).toBe(true);
  });

  it("semana na virada do mês: cada dia no seu mês, mesma classificação", () => {
    const daily = new Map([
      ["2026-11-30", { meals: 2, amount: 17 }],
      ["2026-12-01", { meals: 1, amount: 12.5 }]
    ]);
    const nov = buildRestaurantWeeks("2026-11-01", "2026-11-30", daily, on, none);
    const dec = buildRestaurantWeeks("2026-12-01", "2026-12-31", daily, on, none);
    const novLast = nov.weeks[nov.weeks.length - 1];
    expect(novLast).toMatchObject({ weekStart: "2026-11-30", from: "2026-11-30", to: "2026-11-30", paysRestaurant: true, discounted: 17 });
    expect(dec.weeks[0]).toMatchObject({ weekStart: "2026-11-30", from: "2026-12-01", to: "2026-12-06", paysRestaurant: true, discounted: 12.5 });
    expect(nov.weeks[0]).toMatchObject({ weekStart: "2026-10-26", from: "2026-11-01" }); // domingo 01/11 é da semana anterior
    expect(nov.weeks.length).toBe(6);
  });

  it("totais: a pagar só semanas sim; compensação é a diferença", () => {
    const daily = new Map([
      ["2026-11-03", { meals: 1, amount: 8.5 }],   // sim
      ["2026-11-10", { meals: 2, amount: 21 }],    // não
      ["2026-11-17", { meals: 1, amount: 12.5 }]   // sim
    ]);
    const result = buildRestaurantWeeks("2026-11-01", "2026-11-30", daily, on, none);
    expect(result.totals).toEqual({ discounted: 42, toRestaurant: 21, compensation: 21 });
  });

  it("ciclo 06 a 05 funciona igual", () => {
    const result = buildRestaurantWeeks("2026-11-06", "2026-12-05", new Map(), on, none);
    expect(result.weeks[0]).toMatchObject({ weekStart: "2026-11-02", from: "2026-11-06" });
    expect(result.weeks[result.weeks.length - 1]).toMatchObject({ weekStart: "2026-11-30", to: "2026-12-05" });
  });
});
