// API: ciclo do mês — abertura automática e fechamento em duas etapas
// (gestora envia, financeiro aprova ou devolve; reabrir cria nova versão).
import request from "supertest";
import ExcelJS from "exceljs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "../../src/lib/prisma.js";
import { app } from "../../src/server.js";
import { hashSnapshot } from "../../src/services/simple-mode.js";
import { cleanup, createUser, d } from "../helpers.js";

const TAG = "ciclo";
const MONTH = "2020-03"; // mês passado e encerrado
const ids = { userIds: [] as string[], employeeIds: [] as string[] };
let gestora = "";
let gestoraId = "";
let financeiro = "";
let rh = "";
let admin = "";
let cltId = "";
let pjId = "";
let pendingId = "";

const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
async function login(email: string) {
  return (await request(app).post("/api/auth/login").send({ email, password: "senha-teste" })).body.token as string;
}
const mark = (employeeId: string, date: string, status = "PEGUEI", reason = "Conferido com o restaurante") =>
  request(app).post("/api/simples/day/mark").set(auth(gestora)).send({ employeeId, date, status, reason });

beforeAll(async () => {
  await prisma.appSettings.upsert({ where: { id: 1 }, update: { cltPrice: 8.5, pjPrice: 12.5, basketValue: null, cycleStartDay: 1 }, create: { id: 1 } });
  const users = await Promise.all([
    createUser(`${TAG}-gestora`, "GESTORA"),
    createUser(`${TAG}-fin`, "FINANCEIRO"),
    createUser(`${TAG}-rh`, "RH"),
    createUser(`${TAG}-admin`, "ADMIN")
  ]);
  ids.userIds.push(...users.map((user) => user.id));
  gestoraId = users[0].id;
  [gestora, financeiro, rh, admin] = await Promise.all(users.map((user) => login(user.email)));

  const clt = await request(app).post("/api/simples/employees").set(auth(gestora)).send({ name: "Ciclo CLT", contractType: "CLT", registration: "1001" });
  const pj = await request(app).post("/api/simples/employees").set(auth(gestora)).send({ name: "Ciclo PJ", contractType: "PJ" });
  cltId = clt.body.employee.id;
  pjId = pj.body.employee.id;
  // Funcionário antigo: admitido antes do mês, sem tipo confirmado e sem marcações.
  const pending = await prisma.employee.create({
    data: { name: "Ciclo Pendente", scheduleType: "MON_FRI", admissionDate: d("2020-01-01") }
  });
  pendingId = pending.id;
  ids.employeeIds.push(cltId, pjId, pendingId);

  await mark(cltId, "2020-03-02");
  await mark(cltId, "2020-03-03", "NAO_PEGUEI");
  await mark(pjId, "2020-03-02");
  await mark(pjId, "2020-03-03");
});

afterAll(async () => {
  await prisma.mealDispute.deleteMany({ where: { employeeId: { in: ids.employeeIds } } });
  await prisma.monthCycleVersion.deleteMany({});
  await prisma.monthCycle.deleteMany({});
  await cleanup(ids);
});

describe("abertura automática", () => {
  it("o mês atual é criado no primeiro acesso, sem ninguém clicar", async () => {
    const res = await request(app).get("/api/simples/month").set(auth(gestora));
    expect(res.status).toBe(200);
    expect(res.body.cycle.status).toBe("OPEN");
    const cycle = await prisma.monthCycle.findUnique({ where: { month: res.body.month } });
    expect(cycle?.status).toBe("OPEN");
  });
});

describe("checklist antes de enviar", () => {
  it("bloqueia com dias sem resposta e contrato não confirmado, listando as pessoas", async () => {
    const res = await request(app).post("/api/simples/month/send").set(auth(gestora)).send({ month: MONTH });
    expect(res.status).toBe(409);
    const codes = res.body.checklist.blockers.map((item: { code: string }) => item.code);
    expect(codes).toContain("NO_ANSWER");
    expect(codes).toContain("CONTRACT_UNCONFIRMED");
    const noAnswer = res.body.checklist.blockers.find((item: { code: string }) => item.code === "NO_ANSWER");
    expect(noAnswer.people[0].name).toBe("Ciclo Pendente");
    expect(noAnswer.people[0].dates.length).toBe(22); // dias úteis de março/2020
  });

  it("mês que ainda não terminou não pode ser enviado", async () => {
    const current = (await request(app).get("/api/simples/month").set(auth(gestora))).body;
    const codes = current.checklist.blockers.map((item: { code: string }) => item.code);
    if (current.endDate > new Date().toISOString().slice(0, 10)) expect(codes).toContain("MONTH_NOT_ENDED");
  });

  it("resolver em lote + confirmar contrato libera o envio", async () => {
    const summary = (await request(app).get(`/api/simples/month?month=${MONTH}`).set(auth(gestora))).body;
    const dates: string[] = summary.checklist.blockers.find((item: { code: string }) => item.code === "NO_ANSWER").people[0].dates;
    const batch = await request(app).post("/api/simples/day/mark-batch").set(auth(gestora))
      .send({ items: dates.map((date) => ({ employeeId: pendingId, date })), status: "NAO_PEGUEI", reason: "Não veio trabalhar (afastado)" });
    expect(batch.body.done).toBe(22);
    const confirm = await request(app).post("/api/simples/employees/confirm-contracts").set(auth(gestora)).send({ ids: [pendingId] });
    expect(confirm.body.count).toBe(1);
    const after = (await request(app).get(`/api/simples/month?month=${MONTH}`).set(auth(gestora))).body;
    expect(after.checklist.ok).toBe(true);
    expect(after.checklist.warnings.map((item: { code: string }) => item.code)).toContain("ZERO_MEALS");
  });
});

describe("tipo de contrato corrigido", () => {
  it("recalcula os almoços de meses abertos e não mexe em mês fechado", async () => {
    const fix = await request(app).post("/api/simples/employees").set(auth(gestora)).send({ name: "Ciclo Errado", contractType: "CLT" });
    ids.employeeIds.push(fix.body.employee.id);
    await mark(fix.body.employee.id, "2020-03-05");
    const res = await request(app).put(`/api/simples/employees/${fix.body.employee.id}`).set(auth(gestora)).send({ contractType: "PJ" });
    expect(res.body.repriced).toBe(1);
    const record = await prisma.mealRecord.findFirstOrThrow({ where: { employeeId: fix.body.employee.id } });
    expect(Number(record.unitPrice)).toBe(12.5);
    // Volta ao estado anterior para não alterar os totais dos próximos testes.
    await prisma.mealRecord.deleteMany({ where: { employeeId: fix.body.employee.id } });
    await prisma.employee.update({ where: { id: fix.body.employee.id }, data: { status: "INACTIVE" } });
  });
});

describe("gestora envia, financeiro devolve, aprova", () => {
  it("financeiro não envia; gestora envia; mês trava para marcações", async () => {
    expect((await request(app).post("/api/simples/month/send").set(auth(financeiro)).send({ month: MONTH })).status).toBe(403);
    const sent = await request(app).post("/api/simples/month/send").set(auth(gestora)).send({ month: MONTH });
    expect(sent.status).toBe(200);
    expect(sent.body.cycle.status).toBe("REVIEW");
    const blocked = await mark(cltId, "2020-03-04");
    expect(blocked.status).toBe(422);
  });

  it("devolver exige apontamento e volta para a gestora", async () => {
    const noNote = await request(app).post("/api/simples/month/return").set(auth(financeiro)).send({ month: MONTH, note: "" });
    expect(noNote.status).toBe(422);
    const back = await request(app).post("/api/simples/month/return").set(auth(financeiro))
      .send({ month: MONTH, note: "Ciclo CLT diz que pegou no dia 03" });
    expect(back.body.cycle.status).toBe("OPEN");
    expect(back.body.cycle.returnNote).toContain("dia 03");
    expect((await mark(cltId, "2020-03-03", "PEGUEI", "Corrigido após conferência do financeiro")).status).toBe(200);
    expect((await request(app).post("/api/simples/month/send").set(auth(gestora)).send({ month: MONTH })).status).toBe(200);
  });

  it("quem enviou não aprova; o financeiro aprova e a versão fica guardada com hash", async () => {
    const self = await request(app).post("/api/simples/month/approve").set(auth(gestora)).send({ month: MONTH });
    expect(self.status).toBe(403);
    const approved = await request(app).post("/api/simples/month/approve").set(auth(financeiro)).send({ month: MONTH });
    expect(approved.status).toBe(200);
    expect(approved.body.cycle.status).toBe("CLOSED");
    expect(approved.body.approval.version).toBe(1);
    expect(approved.body.totals.amount).toBe(42); // CLT 2×8,50 + PJ 2×12,50
    expect(approved.body.totals.clt).toBe(17);
    expect(approved.body.totals.pj).toBe(25);

    const stored = await prisma.monthCycleVersion.findFirstOrThrow({ where: { month: MONTH, version: 1 } });
    expect(hashSnapshot(stored.snapshot)).toBe(stored.snapshotHash);
    expect(stored.sentById).toBe(gestoraId);
  });

  it("planilha aprovada tem 3 abas, soma do dia a dia = resumo e mesmo hash", async () => {
    const res = await request(app).get(`/api/simples/month/export?month=${MONTH}`).set(auth(financeiro))
      .buffer(true).parse((response, callback) => {
        const chunks: Buffer[] = [];
        response.on("data", (chunk: Buffer) => chunks.push(chunk));
        response.on("end", () => callback(null, Buffer.concat(chunks)));
      });
    expect(res.status).toBe(200);
    expect(res.headers["content-disposition"]).toContain("v1");
    const stored = await prisma.monthCycleVersion.findFirstOrThrow({ where: { month: MONTH, version: 1 } });
    expect(res.headers["x-snapshot-hash"]).toBe(stored.snapshotHash);

    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(res.body as Buffer);
    expect(workbook.worksheets.map((sheet) => sheet.name)).toEqual(["Resumo", "Dia a dia", "Ajustes e contestações", "Restaurante (semanas)"]);
    const daily = workbook.getWorksheet("Dia a dia")!;
    let dailySum = 0;
    daily.eachRow((row, index) => {
      if (index <= 2) return;
      const last = row.getCell(row.cellCount).value;
      if (typeof last === "number") dailySum += last;
    });
    expect(dailySum).toBe(42);
    const summaryText = workbook.getWorksheet("Resumo")!.getRow(2).getCell(1).text;
    expect(summaryText).toContain("APROVADO");
    expect(summaryText).toContain("versão 1");
  });

  it("financeiro não reabre; RH reabre com motivo e a v1 continua guardada", async () => {
    expect((await request(app).post("/api/simples/month/reopen").set(auth(financeiro)).send({ month: MONTH, reason: "teste" })).status).toBe(403);
    const reopened = await request(app).post("/api/simples/month/reopen").set(auth(rh))
      .send({ month: MONTH, reason: "Restaurante enviou nota com divergência" });
    expect(reopened.status).toBe(200);
    expect(reopened.body.cycle.status).toBe("OPEN");
    expect(reopened.body.cycle.version).toBe(2);
    expect(reopened.body.versions[0].reopenReason).toContain("divergência");
    const v1 = await request(app).get(`/api/simples/month/export?month=${MONTH}&version=1`).set(auth(financeiro));
    expect(v1.status).toBe(200);
  });

  it("contestação nova com o mês em conferência devolve o mês automaticamente", async () => {
    expect((await request(app).post("/api/simples/month/send").set(auth(gestora)).send({ month: MONTH })).status).toBe(200);
    const code = (await request(app).post(`/api/simples/employees/${cltId}/code`).set(auth(gestora))).body.code;
    const portal = (await request(app).post("/api/employee-portal/login").send({ employeeId: cltId, code })).body.token;
    const dispute = await request(app).post("/api/simples/me/disputes").set(auth(portal))
      .send({ date: "2020-03-02", message: "Esse dia eu não peguei" });
    expect(dispute.status).toBe(201);
    const cycle = await prisma.monthCycle.findUniqueOrThrow({ where: { month: MONTH } });
    expect(cycle.status).toBe("OPEN");
    expect(cycle.returnNote).toContain("contestação nova");
  });

  it("admin pode enviar e aprovar sozinho, mas fica marcado", async () => {
    await prisma.mealDispute.updateMany({ where: { employeeId: cltId }, data: { status: "RESOLVED", response: "ok" } });
    expect((await request(app).post("/api/simples/month/send").set(auth(admin)).send({ month: MONTH })).status).toBe(200);
    const approved = await request(app).post("/api/simples/month/approve").set(auth(admin)).send({ month: MONTH });
    expect(approved.status).toBe(200);
    expect(approved.body.approval.selfApproved).toBe(true);
    expect(approved.body.approval.version).toBe(2);
  });
});
