// Lembrete das 14:30 no portal: ativa/desativa, se reinscreve sozinho quando o
// celular perde a inscrição e permite enviar uma notificação de teste.
import { useEffect, useState } from "react";
import { Bell, BellOff, Send } from "lucide-react";
import { api } from "../../api";
import { simpleApi } from "../../simpleApi";
import { pushSupported, subscribeForLunchReminders, unsubscribeFromLunchReminders } from "../../utils/push";

type State = "unsupported" | "off" | "on" | "blocked" | "busy" | "nosw";

function withTimeout<T>(promise: Promise<T>, ms: number) {
  return Promise.race([promise, new Promise<never>((_, reject) => setTimeout(() => reject(new Error("timeout")), ms))]);
}

export function PushReminderToggle({ employeeId, portalToken }: { employeeId: string; portalToken: string }) {
  const [state, setState] = useState<State>("off");
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  async function registerOnServer() {
    const { publicKey } = await api.pushVapidKey(portalToken, employeeId);
    const json = await subscribeForLunchReminders(publicKey);
    await api.pushSubscribe(portalToken, employeeId, json);
  }

  useEffect(() => {
    let ignore = false;
    (async () => {
      if (!pushSupported()) { if (!ignore) setState("unsupported"); return; }
      if (Notification.permission === "denied") { if (!ignore) setState("blocked"); return; }
      let registration: ServiceWorkerRegistration;
      try {
        registration = await withTimeout(navigator.serviceWorker.ready, 8000);
      } catch {
        if (!ignore) setState("nosw");
        return;
      }
      const existing = await registration.pushManager.getSubscription();
      if (existing) {
        // Reenvia ao servidor (idempotente): garante que a inscrição deste
        // aparelho continua registrada mesmo se tiver sido apagada lá.
        await api.pushSubscribe(portalToken, employeeId, existing.toJSON() as { endpoint: string; keys: { p256dh: string; auth: string } }).catch(() => {});
        if (!ignore) setState("on");
        return;
      }
      if (Notification.permission === "granted") {
        // Permissão dada, mas o sistema descartou a inscrição (comum no iPhone):
        // refaz sozinho, sem pedir nada de novo.
        try {
          await registerOnServer();
          if (!ignore) setState("on");
          return;
        } catch {
          /* segue como desligado */
        }
      }
      if (!ignore) setState("off");
    })();
    return () => { ignore = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [employeeId, portalToken]);

  async function enable() {
    setState("busy");
    setResult(null);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") { setState(permission === "denied" ? "blocked" : "off"); return; }
      await registerOnServer();
      setState("on");
      setResult({ ok: true, text: "Lembrete ativado. Toque em \"Testar\" para conferir se chega." });
    } catch {
      setState("off");
      setResult({ ok: false, text: "Não foi possível ativar. Tente de novo com o app aberto pela tela de início." });
    }
  }

  async function disable() {
    setState("busy");
    setResult(null);
    try {
      const endpoint = await unsubscribeFromLunchReminders();
      if (endpoint) await api.pushUnsubscribe(portalToken, employeeId, endpoint).catch(() => {});
      setState("off");
    } catch { setState("on"); }
  }

  async function test() {
    setTesting(true);
    setResult(null);
    try {
      const outcome = await simpleApi.pushTest(portalToken);
      if (outcome.sent > 0) {
        setResult({ ok: true, text: "Notificação enviada. Ela deve aparecer em alguns segundos." });
      } else {
        // Nenhuma entrega: a inscrição deste aparelho estava inválida. Refaz.
        await registerOnServer().catch(() => {});
        setResult({ ok: false, text: "O aparelho não recebeu. Refizemos a inscrição; toque em \"Testar\" de novo." });
      }
    } catch (error) {
      setResult({ ok: false, text: error instanceof Error ? error.message : "Não foi possível testar agora." });
    } finally {
      setTesting(false);
    }
  }

  if (state === "unsupported") return null;
  if (state === "nosw") {
    return <p className="text-[0.82rem] font-bold text-muted">Os lembretes precisam do app instalado. Abra pelo ícone GTF Almoço.</p>;
  }
  if (state === "blocked") {
    return <p className="text-[0.82rem] font-bold text-muted">Lembretes bloqueados. Libere as notificações do app nas configurações do celular para receber o aviso das 14:30.</p>;
  }
  return (
    <div className="grid w-full gap-2">
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => void (state === "on" ? disable() : enable())} disabled={state === "busy"}
          className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-line bg-surface px-3 text-sm font-bold text-teal-deep disabled:opacity-60 dark:text-teal-hover">
          {state === "on" ? <><BellOff size={16} /> Desligar lembrete</> : <><Bell size={16} /> {state === "busy" ? "Ativando..." : "Me lembrar às 14:30 se eu não marcar"}</>}
        </button>
        {state === "on" && (
          <button type="button" onClick={() => void test()} disabled={testing}
            className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-line bg-surface px-3 text-sm font-bold text-ink disabled:opacity-60">
            <Send size={16} /> {testing ? "Enviando..." : "Testar notificação"}
          </button>
        )}
      </div>
      {state === "on" && !result && (
        <p className="text-xs text-muted">Ativo. O aviso só chega se às 14:30 você ainda não tiver marcado o almoço.</p>
      )}
      {result && (
        <p role="status" className={`text-xs font-bold ${result.ok ? "text-[#1d7a45] dark:text-success" : "text-danger-ink"}`}>{result.text}</p>
      )}
    </div>
  );
}
