import { describe, expect, it } from "vitest";
import { formatDate } from "../../src/lib/dates.js";
import { monthBounds, monthLabel, monthOf, recordAmount } from "../../src/services/simple-mode.js";

describe("ciclo mensal do modo simples", () => {
  it("mês do calendário quando o ciclo começa no dia 1", () => {
    expect(monthOf("2026-11-26")).toBe("2026-11");
    const { startDate, endDate } = monthBounds("2026-02");
    expect(formatDate(startDate)).toBe("2026-02-01");
    expect(formatDate(endDate)).toBe("2026-02-28");
    expect(monthLabel("2026-11")).toBe("Novembro/2026");
  });

  it("ciclo 06 a 05: dia 05 ainda pertence ao ciclo anterior", () => {
    expect(monthOf("2026-12-05", 6)).toBe("2026-11");
    expect(monthOf("2026-12-06", 6)).toBe("2026-12");
    expect(monthOf("2026-01-03", 6)).toBe("2025-12");
    const { startDate, endDate } = monthBounds("2026-11", 6);
    expect(formatDate(startDate)).toBe("2026-11-06");
    expect(formatDate(endDate)).toBe("2026-12-05");
    expect(monthLabel("2026-11", 6)).toBe("Novembro/2026 (06/11 a 05/12)");
  });
});

describe("valor do almoço", () => {
  it("só PEGUEI é descontado e o valor congelado prevalece", () => {
    expect(recordAmount({ confirmationStatus: "PEGUEI", quantity: 1, unitPrice: null }, 8.5)).toBe(8.5);
    expect(recordAmount({ confirmationStatus: "NAO_PEGUEI", quantity: 1, unitPrice: null }, 8.5)).toBe(0);
    expect(recordAmount({ confirmationStatus: "PENDING", quantity: 1, unitPrice: null }, 12.5)).toBe(0);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect(recordAmount({ confirmationStatus: "PEGUEI", quantity: 1, unitPrice: 10 as any }, 12.5)).toBe(10);
  });
});
