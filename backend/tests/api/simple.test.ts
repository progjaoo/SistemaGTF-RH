// API: modo simples (colaborador marca, gestora confere, financeiro baixa).
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "../../src/lib/prisma.js";
import { app } from "../../src/server.js";
import { todayKey } from "../../src/services/simple-mode.js";
import { cleanup, createUser } from "../helpers.js";

const TAG = "simple";
const ids = { userIds: [] as string[], employeeIds: [] as string[] };
let gestoraToken = "";
let financeiroToken = "";
let cltId = "";
let pjId = "";
let cltPortal = "";
let pjPortal = "";
const today = todayKey();
const month = today.slice(0, 7);

async function login(email: string) {
  return (await request(app).post("/api/auth/login").send({ email, password: "senha-teste" })).body.token as string;
}

async function portalLogin(employeeId: string, code: string) {
  return (await request(app).post("/api/employee-portal/login").send({ employeeId, code })).body.token as string;
}

beforeAll(async () => {
  await prisma.appSettings.upsert({ where: { id: 1 }, update: { cltPrice: 8.5, pjPrice: 12.5, basketValue: null, cycleStartDay: 1 }, create: { id: 1 } });
  const gestora = await createUser(`${TAG}-gestora`, "GESTORA");
  const financeiro = await createUser(`${TAG}-fin`, "FINANCEIRO");
  ids.userIds.push(gestora.id, financeiro.id);
  gestoraToken = await login(gestora.email);
  financeiroToken = await login(financeiro.email);

  const clt = await request(app).post("/api/simples/employees").set("Authorization", `Bearer ${gestoraToken}`)
    .send({ name: "Ana CLT Simples", contractType: "CLT", scheduleType: "MON_SUN" });
  const pj = await request(app).post("/api/simples/employees").set("Authorization", `Bearer ${gestoraToken}`)
    .send({ name: "Bruno PJ Simples", contractType: "PJ", scheduleType: "MON_SUN" });
  expect(clt.status).toBe(201);
  expect(clt.body.code).toMatch(/^\d{6}$/);
  cltId = clt.body.employee.id;
  pjId = pj.body.employee.id;
  ids.employeeIds.push(cltId, pjId);
  cltPortal = await portalLogin(cltId, clt.body.code);
  pjPortal = await portalLogin(pjId, pj.body.code);
});

afterAll(async () => {
  await prisma.mealDispute.deleteMany({ where: { employeeId: { in: ids.employeeIds } } });
  await prisma.monthCycleVersion.deleteMany({});
  await prisma.monthCycle.deleteMany({});
  await cleanup(ids);
});

describe("colaborador", () => {
  it("marca PEGUEI hoje e vê o desconto CLT de R$ 8,50", async () => {
    const mark = await request(app).post("/api/simples/me/mark").set("Authorization", `Bearer ${cltPortal}`)
      .send({ date: today, status: "PEGUEI" });
    expect(mark.status).toBe(200);
    const me = await request(app).get("/api/simples/me").set("Authorization", `Bearer ${cltPortal}`);
    expect(me.body.today.status).toBe("PEGUEI");
    expect(me.body.unitPrice).toBe(8.5);
    expect(me.body.totals.amount).toBe(8.5);
    expect(me.body.totals.balance).toBeNull();
  });

  it("pode trocar a própria marcação no mesmo dia", async () => {
    await request(app).post("/api/simples/me/mark").set("Authorization", `Bearer ${cltPortal}`)
      .send({ date: today, status: "NAO_PEGUEI" });
    const me = await request(app).get("/api/simples/me").set("Authorization", `Bearer ${cltPortal}`);
    expect(me.body.today.status).toBe("NAO_PEGUEI");
    expect(me.body.totals.amount).toBe(0);
    await request(app).post("/api/simples/me/mark").set("Authorization", `Bearer ${cltPortal}`)
      .send({ date: today, status: "PEGUEI" });
  });

  it("dia passado exige motivo e dia futuro é recusado", async () => {
    const past = await request(app).post("/api/simples/me/mark").set("Authorization", `Bearer ${pjPortal}`)
      .send({ date: "2020-03-10", status: "PEGUEI" });
    expect(past.status).toBe(422);
    const future = await request(app).post("/api/simples/me/mark").set("Authorization", `Bearer ${pjPortal}`)
      .send({ date: "2099-01-01", status: "PEGUEI" });
    expect(future.status).toBe(422);
  });

  it("PJ é descontado R$ 12,50", async () => {
    await request(app).post("/api/simples/me/mark").set("Authorization", `Bearer ${pjPortal}`)
      .send({ date: today, status: "PEGUEI" });
    const me = await request(app).get("/api/simples/me").set("Authorization", `Bearer ${pjPortal}`);
    expect(me.body.totals.amount).toBe(12.5);
  });
});

describe("gestora", () => {
  it("vê o dia com as três colunas", async () => {
    const day = await request(app).get("/api/simples/day").set("Authorization", `Bearer ${gestoraToken}`);
    expect(day.status).toBe(200);
    const ana = day.body.rows.find((row: { employeeId: string }) => row.employeeId === cltId);
    expect(ana.status).toBe("PEGUEI");
  });

  it("correção exige motivo, fica visível e trava a marcação do colaborador", async () => {
    const noReason = await request(app).post("/api/simples/day/mark").set("Authorization", `Bearer ${gestoraToken}`)
      .send({ employeeId: pjId, date: today, status: "NAO_PEGUEI", reason: "" });
    expect(noReason.status).toBe(422);

    const ok = await request(app).post("/api/simples/day/mark").set("Authorization", `Bearer ${gestoraToken}`)
      .send({ employeeId: pjId, date: today, status: "NAO_PEGUEI", reason: "Restaurante confirmou que não retirou" });
    expect(ok.status).toBe(200);

    const me = await request(app).get("/api/simples/me").set("Authorization", `Bearer ${pjPortal}`);
    const day = me.body.days.find((item: { date: string }) => item.date === today);
    expect(day.status).toBe("NAO_PEGUEI");
    expect(day.managerEdit.reason).toBe("Restaurante confirmou que não retirou");
    expect(day.managerEdit.previousStatus).toBe("PEGUEI");

    const blocked = await request(app).post("/api/simples/me/mark").set("Authorization", `Bearer ${pjPortal}`)
      .send({ date: today, status: "PEGUEI" });
    expect(blocked.status).toBe(409);
  });

  it("contestação do colaborador chega à gestora e é respondida", async () => {
    const opened = await request(app).post("/api/simples/me/disputes").set("Authorization", `Bearer ${pjPortal}`)
      .send({ date: today, message: "Eu peguei sim, tenho o comprovante" });
    expect(opened.status).toBe(201);
    const list = await request(app).get("/api/simples/disputes").set("Authorization", `Bearer ${gestoraToken}`);
    expect(list.body.disputes.some((item: { id: string }) => item.id === opened.body.dispute.id)).toBe(true);
    const resolved = await request(app).post(`/api/simples/disputes/${opened.body.dispute.id}/resolve`)
      .set("Authorization", `Bearer ${gestoraToken}`).send({ response: "Conferido, ajustado." });
    expect(resolved.status).toBe(200);
  });
});

describe("mês e financeiro", () => {
  it("cesta configurada mostra saldo", async () => {
    const put = await request(app).put("/api/simples/settings").set("Authorization", `Bearer ${gestoraToken}`)
      .send({ cltPrice: 8.5, pjPrice: 12.5, basketValue: 300 });
    expect(put.status).toBe(200);
    const summary = await request(app).get(`/api/simples/month?month=${month}`).set("Authorization", `Bearer ${financeiroToken}`);
    const ana = summary.body.rows.find((row: { employeeId: string }) => row.employeeId === cltId);
    expect(ana.amount).toBe(8.5);
    expect(ana.balance).toBe(291.5);
  });

  it("financeiro não altera nada", async () => {
    const res = await request(app).post("/api/simples/day/mark").set("Authorization", `Bearer ${financeiroToken}`)
      .send({ employeeId: cltId, date: today, status: "NAO_PEGUEI", reason: "teste" });
    expect(res.status).toBe(403);
  });

  it("fechamento antigo de 1 passo foi desativado (410)", async () => {
    const res = await request(app).post("/api/simples/month/close").set("Authorization", `Bearer ${gestoraToken}`).send({ month });
    expect(res.status).toBe(410);
  });
});
