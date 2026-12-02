// API: endpoint do Vercel Cron (serverless) — PLAN-014.
import request from "supertest";
import { afterAll, describe, expect, it } from "vitest";
import { app } from "../../src/server.js";

describe("POST /api/cron/push-reminders", () => {
  afterAll(() => {
    delete process.env.CRON_SECRET;
  });

  it("401 sem segredo configurado", async () => {
    delete process.env.CRON_SECRET;
    const res = await request(app).post("/api/cron/push-reminders").send({});
    expect(res.status).toBe(401);
  });

  it("401 com token errado", async () => {
    process.env.CRON_SECRET = "segredo-cron-teste";
    const res = await request(app).post("/api/cron/push-reminders")
      .set("Authorization", "Bearer errado").send({});
    expect(res.status).toBe(401);
  });

  it("200 com token certo (sem VAPID em teste → skipped)", async () => {
    process.env.CRON_SECRET = "segredo-cron-teste";
    const res = await request(app).post("/api/cron/push-reminders")
      .set("Authorization", "Bearer segredo-cron-teste").send({});
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
  });
});

describe("Vercel Cron usa GET", () => {
  afterAll(() => {
    delete process.env.CRON_SECRET;
  });

  it("GET /push-reminders: 401 sem segredo e 200 com segredo", async () => {
    process.env.CRON_SECRET = "segredo-cron-teste";
    expect((await request(app).get("/api/cron/push-reminders")).status).toBe(401);
    const ok = await request(app).get("/api/cron/push-reminders").set("Authorization", "Bearer segredo-cron-teste");
    expect(ok.status).toBe(200);
  });

  it("GET /month-open abre o mês atual uma vez só (idempotente)", async () => {
    process.env.CRON_SECRET = "segredo-cron-teste";
    const first = await request(app).get("/api/cron/month-open").set("Authorization", "Bearer segredo-cron-teste");
    expect(first.status).toBe(200);
    const second = await request(app).get("/api/cron/month-open").set("Authorization", "Bearer segredo-cron-teste");
    expect(second.status).toBe(200);
    expect(second.body.created).toBe(false);
    expect(second.body.month).toBe(first.body.month);
  });
});
