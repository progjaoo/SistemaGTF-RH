// Contestações ("Isso está errado") abertas pelos colaboradores.
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { dayLabel, simpleApi, type Dispute } from "../../simpleApi";

export function DisputesTab({ token, onChanged }: { token: string; onChanged: () => void }) {
  const [status, setStatus] = useState<"OPEN" | "RESOLVED">("OPEN");
  const [items, setItems] = useState<Dispute[]>([]);
  const [answers, setAnswers] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    try {
      setItems((await simpleApi.disputes(token, status)).disputes);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível carregar.");
    }
  }, [status, token]);

  useEffect(() => { void load(); }, [load]);

  async function resolve(id: string) {
    const response = (answers[id] ?? "").trim();
    if (response.length < 2) {
      toast.error("Escreva uma resposta para o colaborador.");
      return;
    }
    try {
      await simpleApi.resolveDispute(token, id, response);
      toast.success("Resposta enviada.");
      await load();
      onChanged();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível responder.");
    }
  }

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <div className="flex gap-2">
        <Button variant={status === "OPEN" ? "primary" : "outline"} size="sm" onClick={() => setStatus("OPEN")}>Abertas</Button>
        <Button variant={status === "RESOLVED" ? "primary" : "outline"} size="sm" onClick={() => setStatus("RESOLVED")}>Respondidas</Button>
      </div>
      {items.length === 0 && (
        <p className="rounded-xl border border-dashed border-line p-6 text-center text-muted">
          {status === "OPEN" ? "Nenhuma contestação aberta." : "Nada respondido ainda."}
        </p>
      )}
      {items.map((item) => (
        <article key={item.id} className="grid gap-3 rounded-xl border border-line bg-surface p-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="font-bold">{item.employeeName}</p>
            <p className="text-sm capitalize text-muted">{dayLabel(item.date)}</p>
          </div>
          <p>“{item.message}”</p>
          {item.status === "OPEN" ? (
            <>
              <textarea
                rows={2}
                maxLength={500}
                value={answers[item.id] ?? ""}
                onChange={(event) => setAnswers((current) => ({ ...current, [item.id]: event.target.value }))}
                placeholder="Resposta para o colaborador. Se precisar corrigir o dia, use a aba Hoje."
                className="w-full rounded-lg border border-line bg-surface p-3 focus:border-teal focus:outline-none"
              />
              <div><Button size="sm" onClick={() => resolve(item.id)}>Responder</Button></div>
            </>
          ) : (
            <p className="text-sm"><span className="font-bold">Resposta ({item.resolvedBy}):</span> {item.response}</p>
          )}
        </article>
      ))}
    </div>
  );
}
