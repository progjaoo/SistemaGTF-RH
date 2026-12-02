// API: alternância de pagamento ao restaurante no relatório do mês (plano 005).
import request from "supertest";
import ExcelJS from "exceljs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "../../src/lib/prisma.js";
import { app } from "../../src/server.js";
import { cleanup, createUser } from "../helpers.js";

const MONTH = "2020-06"; // 01/06/2020 é segunda-feira
const ids = { userIds: [] as string[], employeeIds: [] as string[] };
let gestora = "";
let financeiro = "";
let cltId = "";
const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
const login = async (email: string) =>
  (await request(app).post("/api/auth/login").send({ email, password: "senha-teste" })).body.token as string;
const settings = (extra: Record<string, unknown>) =>
  request(app).put("/api/simples/settings").set(auth(gestora)).send({ cltPrice: 8.5, pjPrice: 12.5, basketValue: null, ...extra });

beforeAll(async () => {
  await prisma.appSettings.upsert({ where: { id: 1 }, update: { cycleStartDay: 1, alternationEnabled: false, alternationStartDate: null }, create: { id: 1 } });
  const g = await createUser("rest-gestora", "GESTORA");
  const f = await createUser("rest-fin", "FINANCEIRO");
  ids.userIds.push(g.id, f.id);
  gestora = await login(g.email);
  financeiro = await login(f.email);
  const clt = await request(app).post("/api/simples/employees").set(auth(gestora)).send({ name: "Rest CLT", contractType: "CLT" });
  cltId = clt.body.employee.id;
  ids.employeeIds.push(cltId);
  // sim: 01/06, 15/06, 29/06 · não: 08/06, 22/06
  for (const date of ["2020-06-02", "2020-06-09", "2020-06-10", "2020-06-16", "2020-06-30"]) {
    await request(app).post("/api/simples/day/mark").set(auth(gestora))
      .send({ employeeId: cltId, date, status: "PEGUEI", reason: "Teste restaurante" });
  }
});

afterAll(async () => {
  await prisma.restaurantWeekOverride.deleteMany({});
  await prisma.appSettings.update({ where: { id: 1 }, data: { alternationEnabled: false, alternationStartDate: null, compensationTarget: null } });
  await cleanup(ids);
});

describe("configuração", () => {
  it("exige segunda-feira e só gestão altera", async () => {
    expect((await settings({ alternationEnabled: true, alternationStartDate: "2020-06-02" })).status).toBe(422);
    expect((await request(app).put("/api/simples/settings").set(auth(financeiro)).send({ cltPrice: 8.5, pjPrice: 12.5, basketValue: null })).status).toBe(403);
    const ok = await settings({ alternationEnabled: true, alternationStartDate: "2020-06-01", compensationTarget: 100 });
    expect(ok.status).toBe(200);
    expect(ok.body.settings.alternationStartDate).toBe("2020-06-01");
  });
});

describe("relatório do mês", () => {
  it("descontado toda semana; restaurante só nas semanas sim", async () => {
    const month = (await request(app).get(`/api/simples/month?month=${MONTH}`).set(auth(financeiro))).body;
    expect(month.totals.amount).toBe(42.5);
    expect(month.restaurant.totals).toEqual({ discounted: 42.5, toRestaurant: 25.5, compensation: 17 });
    expect(month.restaurant.weeks.map((week: { paysRestaurant: boolean }) => week.paysRestaurant)).toEqual([true, false, true, false, true]);
    expect(month.restaurant.accumulated).toBe(17);
    expect(month.restaurant.remaining).toBe(83);
  });

  it("exceção com motivo inverte uma semana; financeiro não cria exceção", async () => {
    expect((await request(app).put("/api/simples/restaurant-weeks/2020-06-15").set(auth(financeiro)).send({ paysRestaurant: false, reason: "x feriado" })).status).toBe(403);
    expect((await request(app).put("/api/simples/restaurant-weeks/2020-06-16").set(auth(gestora)).send({ paysRestaurant: false, reason: "Feriado" })).status).toBe(422);
    const ok = await request(app).put("/api/simples/restaurant-weeks/2020-06-15").set(auth(gestora)).send({ paysRestaurant: false, reason: "Acordo com o restaurante" });
    expect(ok.status).toBe(200);
    const month = (await request(app).get(`/api/simples/month?month=${MONTH}`).set(auth(gestora))).body;
    expect(month.restaurant.totals).toEqual({ discounted: 42.5, toRestaurant: 17, compensation: 25.5 });
    expect(month.restaurant.weeks[2].override.reason).toBe("Acordo com o restaurante");
    await request(app).delete("/api/simples/restaurant-weeks/2020-06-15").set(auth(gestora));
  });

  it("planilha tem a aba do restaurante, sem nomes, e totais coerentes", async () => {
    const res = await request(app).get(`/api/simples/month/export?month=${MONTH}`).set(auth(financeiro))
      .buffer(true).parse((response, callback) => {
        const chunks: Buffer[] = [];
        response.on("data", (chunk: Buffer) => chunks.push(chunk));
        response.on("end", () => callback(null, Buffer.concat(chunks)));
      });
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(res.body as Buffer);
    const sheet = workbook.getWorksheet("Restaurante (semanas)")!;
    const text: string[] = [];
    sheet.eachRow((row) => text.push(row.values!.toString()));
    expect(text.join("\n")).not.toContain("Rest CLT");
    expect(text.join("\n")).toContain("NÃO");
    const resumo: string[] = [];
    workbook.getWorksheet("Resumo")!.eachRow((row) => resumo.push(row.getCell(1).text));
    expect(resumo).toContain("A pagar ao Cafu Gourmet (semanas sim)");
  });

  it("aprovado congela a regra: mudar a configuração depois não altera", async () => {
    await prisma.employee.update({ where: { id: cltId }, data: { contractConfirmedAt: new Date() } });
    expect((await request(app).post("/api/simples/month/send").set(auth(gestora)).send({ month: MONTH })).status).toBe(200);
    expect((await request(app).post("/api/simples/month/approve").set(auth(financeiro)).send({ month: MONTH })).status).toBe(200);
    await settings({ alternationEnabled: false });
    const month = (await request(app).get(`/api/simples/month?month=${MONTH}`).set(auth(financeiro))).body;
    expect(month.restaurant.totals.toRestaurant).toBe(25.5);
    await prisma.monthCycleVersion.deleteMany({ where: { month: MONTH } });
    await prisma.monthCycle.deleteMany({ where: { month: MONTH } });
  });
});
