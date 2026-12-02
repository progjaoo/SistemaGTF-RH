import { Router, type Request, type Response } from "express";
import { sendLunchReminders } from "../services/push.js";
import { openCurrentCycle } from "../services/simple-mode.js";

export const cronRouter = Router();

// Disparados pelo Vercel Cron, que chama com **GET** e envia
// `Authorization: Bearer <CRON_SECRET>`. POST continua aceito para disparo
// manual. Sem CRON_SECRET configurado, tudo é recusado.
function authorized(req: Request, res: Response) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.get("authorization") !== `Bearer ${secret}`) {
    res.status(401).json({ message: "Não autorizado." });
    return false;
  }
  return true;
}

async function pushReminders(req: Request, res: Response) {
  if (!authorized(req, res)) return;
  const result = await sendLunchReminders();
  res.json({ ok: true, ...result });
}

// Abertura automática do mês (00:10 de São Paulo). Idempotente.
async function monthOpen(req: Request, res: Response) {
  if (!authorized(req, res)) return;
  const result = await openCurrentCycle();
  res.json({ ok: true, ...result });
}

const wrap = (handler: (req: Request, res: Response) => Promise<void>) =>
  (req: Request, res: Response, next: (error?: unknown) => void) => { handler(req, res).catch(next); };

cronRouter.get("/push-reminders", wrap(pushReminders));
cronRouter.post("/push-reminders", wrap(pushReminders));
cronRouter.get("/month-open", wrap(monthOpen));
cronRouter.post("/month-open", wrap(monthOpen));
