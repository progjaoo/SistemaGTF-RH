// Quadro do restaurante no fechamento (plano 005): semanas sim/não e totais.
import { useState } from "react";
import { Repeat } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { brDate, brl, simpleApi, type RestaurantBlock, type RestaurantWeek } from "../../simpleApi";

export function RestaurantWeeksCard({
  token, restaurant, canEdit, onChanged
}: {
  token: string;
  restaurant: RestaurantBlock;
  canEdit: boolean;
  onChanged: () => void;
}) {
  const [editing, setEditing] = useState<RestaurantWeek | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  async function invert() {
    if (!editing) return;
    if (reason.trim().length < 3) {
      toast.error("Informe o motivo.");
      return;
    }
    setBusy(true);
    try {
      await simpleApi.setRestaurantWeek(token, editing.weekStart, !editing.paysRestaurant, reason.trim());
      toast.success("Semana ajustada.");
      setEditing(null);
      onChanged();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível ajustar.");
    } finally {
      setBusy(false);
    }
  }

  async function clearOverride(week: RestaurantWeek) {
    setBusy(true);
    try {
      await simpleApi.clearRestaurantWeek(token, week.weekStart);
      toast.success("Exceção removida; a semana voltou à ordem normal.");
      onChanged();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível remover.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="grid gap-3 rounded-xl border border-line bg-surface p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-display text-lg font-bold">{restaurant.name}</h2>
        <p className="text-sm text-muted">
          {restaurant.enabled
            ? `Semanas alternadas desde ${brDate(restaurant.startDate ?? "")}. Colaboradores descontados todas as semanas.`
            : "Alternância desligada: todas as semanas são pagas ao restaurante."}
        </p>
      </div>

      <div className="grid grid-cols-3 gap-2 max-[640px]:grid-cols-1">
        <Total label="Descontado dos colaboradores" value={brl(restaurant.totals.discounted)} />
        <Total label={`A pagar ao ${restaurant.name}`} value={brl(restaurant.totals.toRestaurant)} strong />
        {restaurant.enabled && <Total label="Compensação do 1º mês" value={brl(restaurant.totals.compensation)} />}
      </div>
      {restaurant.enabled && (
        <p className="text-sm text-muted">
          Compensado até agora: <strong className="text-ink">{brl(restaurant.accumulated)}</strong>
          {restaurant.remaining !== null && <> · falta: <strong className="text-ink">{brl(restaurant.remaining)}</strong></>}
        </p>
      )}

      <ul className="divide-y divide-line">
        {restaurant.weeks.map((week) => (
          <li key={week.weekStart} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
            <div className="min-w-0">
              <p className="font-bold">
                {brDate(week.from)} a {brDate(week.to)}
                <span className={`ml-2 rounded-full border px-2 py-0.5 text-xs font-bold uppercase ${
                  week.paysRestaurant
                    ? "border-success/30 bg-success/15 text-[#1d7a45] dark:text-success"
                    : "border-coral/30 bg-coral/15 text-coral-deep"
                }`}>
                  {week.paysRestaurant ? "paga" : "não paga"}
                </span>
              </p>
              <p className="text-xs text-muted">
                {week.meals} almoço(s) · descontado {brl(week.discounted)} · ao restaurante {brl(week.toRestaurant)}
                {week.override && ` · exceção: ${week.override.reason}`}
              </p>
            </div>
            {canEdit && restaurant.enabled && (
              <div className="flex gap-2">
                {week.override && (
                  <Button size="sm" variant="ghost" disabled={busy} onClick={() => clearOverride(week)}>Desfazer exceção</Button>
                )}
                <Button size="sm" variant="outline" onClick={() => { setReason(""); setEditing(week); }}>
                  <Repeat size={14} /> Inverter
                </Button>
              </div>
            )}
          </li>
        ))}
      </ul>

      <Dialog open={editing !== null} onOpenChange={(open) => { if (!open) setEditing(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              Semana de {editing && brDate(editing.weekStart)}: {editing?.paysRestaurant ? "não pagar" : "pagar"} ao restaurante?
            </DialogTitle>
            <DialogDescription>
              Vale só para esta semana (a semana inteira, mesmo que passe para o outro mês). As próximas continuam na ordem normal.
            </DialogDescription>
          </DialogHeader>
          <textarea
            rows={3}
            maxLength={300}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            placeholder="Motivo (ex.: feriado, acordo com o restaurante)"
            className="w-full rounded-lg border border-line bg-surface p-3 focus:border-teal focus:outline-none"
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditing(null)}>Cancelar</Button>
            <Button onClick={invert} disabled={busy}>{busy ? "Salvando…" : "Confirmar"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}

function Total({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={`rounded-lg border p-3 ${strong ? "border-teal/30 bg-teal-bg text-teal-ink dark:text-teal-hover" : "border-line bg-paper"}`}>
      <p className="text-xs font-bold uppercase opacity-80">{label}</p>
      <p className="mt-1 font-display text-xl font-bold tabular-nums">{value}</p>
    </div>
  );
}
