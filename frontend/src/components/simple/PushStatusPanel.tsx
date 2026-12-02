// Situação dos lembretes (gestora): quem ativou e o resultado dos últimos envios.
import { useEffect, useState } from "react";
import { simpleApi } from "../../simpleApi";

type Status = Awaited<ReturnType<typeof simpleApi.pushStatus>>;

function describe(run: Status["runs"][number]) {
  if (run.skipped) {
    return run.reason === "month-locked" ? "não enviado: mês em conferência ou fechado" : "não enviado: lembretes não configurados no servidor";
  }
  const failed = Array.isArray(run.failed) ? run.failed.length : 0;
  const parts = [`${run.sent ?? 0} enviado(s) para ${run.targets ?? 0} pendente(s)`];
  if (run.alreadyAnswered) parts.push(`${run.alreadyAnswered} já tinham marcado`);
  if (run.dayOff) parts.push(`${run.dayOff} de folga`);
  if (run.removed) parts.push(`${run.removed} inscrição(ões) vencida(s) removida(s)`);
  if (failed) parts.push(`${failed} falha(s)`);
  return parts.join(" · ");
}

export function PushStatusPanel({ token }: { token: string }) {
  const [status, setStatus] = useState<Status | null>(null);
  useEffect(() => {
    simpleApi.pushStatus(token).then(setStatus).catch(() => setStatus(null));
  }, [token]);
  if (!status) return null;

  return (
    <section className="grid max-w-[520px] gap-2 rounded-xl border border-line bg-surface p-5">
      <h2 className="font-display text-lg font-bold">Lembretes das 14:30</h2>
      {!status.configured && <p className="text-sm font-bold text-danger-ink">As chaves de notificação não estão configuradas no servidor.</p>}
      <p className="text-sm text-muted">
        {status.people} pessoa(s) com o lembrete ativo ({status.subscriptions} aparelho(s)). O aviso só vai para quem ainda não marcou o almoço do dia.
      </p>
      <ul className="grid gap-1 text-sm">
        {status.runs.length === 0 && <li className="text-muted">Nenhum envio registrado ainda.</li>}
        {status.runs.map((run) => (
          <li key={run.at}>
            <strong>{new Date(run.at).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}</strong>: {describe(run)}
          </li>
        ))}
      </ul>
    </section>
  );
}
