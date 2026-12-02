// Configurações: valores CLT/PJ, cesta e dia de início do ciclo.
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { simpleApi } from "../../simpleApi";
import { PushStatusPanel } from "../../components/simple/PushStatusPanel";

function toInput(value: number | null) {
  return value === null ? "" : value.toFixed(2).replace(".", ",");
}

function parseMoney(value: string): number | null {
  const clean = value.trim().replace(/[R$\s]/g, "").replace(/\./g, "").replace(",", ".");
  if (clean === "") return null;
  const number = Number(clean);
  return Number.isFinite(number) ? number : NaN;
}

export function SettingsTab({ token }: { token: string }) {
  const [clt, setClt] = useState("");
  const [pj, setPj] = useState("");
  const [basket, setBasket] = useState("");
  const [cycleStartDay, setCycleStartDay] = useState(1);
  const [closeDueDays, setCloseDueDays] = useState(3);
  const [restaurantName, setRestaurantName] = useState("Cafu Gourmet");
  const [alternationEnabled, setAlternationEnabled] = useState(false);
  const [alternationStartDate, setAlternationStartDate] = useState("");
  const [compensationTarget, setCompensationTarget] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    simpleApi.settings(token)
      .then(({ settings }) => {
        setClt(toInput(settings.cltPrice));
        setPj(toInput(settings.pjPrice));
        setBasket(toInput(settings.basketValue));
        setCycleStartDay(settings.cycleStartDay);
        setCloseDueDays(settings.closeDueDays);
        setRestaurantName(settings.restaurantName);
        setAlternationEnabled(settings.alternationEnabled);
        setAlternationStartDate(settings.alternationStartDate ?? "");
        setCompensationTarget(toInput(settings.compensationTarget));
      })
      .catch((error) => toast.error(error.message));
  }, [token]);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    const cltPrice = parseMoney(clt);
    const pjPrice = parseMoney(pj);
    const basketValue = parseMoney(basket);
    if (cltPrice === null || pjPrice === null || Number.isNaN(cltPrice) || Number.isNaN(pjPrice) || Number.isNaN(basketValue)) {
      toast.error("Confira os valores (use vírgula para centavos).");
      return;
    }
    setSaving(true);
    try {
      const target = parseMoney(compensationTarget);
      if (Number.isNaN(target)) {
        toast.error("Confira o valor a compensar.");
        return;
      }
      if (alternationEnabled && !isMondayKey(alternationStartDate)) {
        toast.error("A primeira semana paga ao restaurante precisa começar numa segunda-feira.");
        return;
      }
      await simpleApi.saveSettings(token, {
        cltPrice, pjPrice, basketValue, cycleStartDay, closeDueDays,
        restaurantName: restaurantName.trim() || "Cafu Gourmet",
        alternationEnabled,
        alternationStartDate: alternationStartDate || null,
        compensationTarget: target
      });
      toast.success("Configurações salvas. Valem para as próximas marcações.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível salvar.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="grid min-w-0 gap-4">
    <form onSubmit={save} className="grid min-w-0 max-w-[520px] gap-4 rounded-xl border border-line bg-surface p-5">
      <Money label="Desconto por almoço — CLT" value={clt} onChange={setClt} />
      <Money label="Desconto por almoço — PJ" value={pj} onChange={setPj} />
      <Money
        label="Valor da cesta (opcional)"
        value={basket}
        onChange={setBasket}
        hint="Deixe em branco enquanto não souber. Quando preencher, o saldo aparece para todos."
      />
      <label className="grid gap-1 text-sm font-bold text-muted">
        O mês de fechamento começa no dia
        <select
          value={cycleStartDay}
          onChange={(event) => setCycleStartDay(Number(event.target.value))}
          className="min-h-10 w-full min-w-0 rounded-lg border border-line bg-surface px-3 text-base text-ink"
        >
          {Array.from({ length: 28 }, (_, index) => index + 1).map((day) => (
            <option key={day} value={day}>
              {day === 1 ? "1 (mês do calendário)" : `${day} (vai do dia ${day} ao dia ${day - 1} do mês seguinte)`}
            </option>
          ))}
        </select>
        <span className="font-normal">Troque só antes de começar um mês novo, para não misturar os períodos.</span>
      </label>
      <label className="grid gap-1 text-sm font-bold text-muted">
        Prazo para enviar o mês ao financeiro
        <select
          value={closeDueDays}
          onChange={(event) => setCloseDueDays(Number(event.target.value))}
          className="min-h-10 w-full min-w-0 rounded-lg border border-line bg-surface px-3 text-base text-ink"
        >
          {[0, 1, 2, 3, 4, 5, 7, 10].map((days) => (
            <option key={days} value={days}>{days === 0 ? "No último dia do mês" : `Até ${days} dia(s) depois do fim do mês`}</option>
          ))}
        </select>
        <span className="font-normal">Passado o prazo, aparece um aviso para a gestora. Não bloqueia nada.</span>
      </label>
      <fieldset className="grid min-w-0 gap-3 rounded-xl border border-line p-4">
        <legend className="px-1 font-display text-lg font-bold">Pagamento ao restaurante</legend>
        <p className="text-sm text-muted">
          Os colaboradores são descontados <strong>todas as semanas</strong>. Com a alternância ligada, a empresa paga o
          restaurante só nas semanas <strong>sim</strong>; a semana <strong>não</strong> compensa o 1º mês do contrato.
        </p>
        <label className="grid gap-1 text-sm font-bold text-muted">
          Restaurante
          <input
            value={restaurantName}
            onChange={(event) => setRestaurantName(event.target.value)}
            maxLength={60}
            className="min-h-10 rounded-lg border border-line bg-surface px-3 text-base font-normal text-ink focus:border-teal focus:outline-none"
          />
        </label>
        <label className="flex items-center gap-2 text-sm font-bold text-muted">
          <input type="checkbox" checked={alternationEnabled} onChange={(event) => setAlternationEnabled(event.target.checked)} className="h-4 w-4 accent-teal-deep" />
          Pagar o restaurante em semanas alternadas (1 sim, 1 não)
        </label>
        {alternationEnabled && (
          <>
            <label className="grid gap-1 text-sm font-bold text-muted">
              Segunda-feira da primeira semana paga ("sim")
              <input
                type="date"
                value={alternationStartDate}
                onChange={(event) => setAlternationStartDate(event.target.value)}
                className="min-h-10 w-48 rounded-lg border border-line bg-surface px-3 text-base font-normal text-ink focus:border-teal focus:outline-none"
              />
              {alternationStartDate && !isMondayKey(alternationStartDate) && (
                <span className="font-bold text-danger-ink">Escolha uma segunda-feira.</span>
              )}
            </label>
            <Money
              label="Valor total a compensar (opcional)"
              value={compensationTarget}
              onChange={setCompensationTarget}
              hint="Se informar, o fechamento mostra quanto falta compensar."
            />
            {isMondayKey(alternationStartDate) && (
              <div className="rounded-lg bg-paper p-3 text-sm">
                <p className="font-bold">Próximas semanas</p>
                <ul className="mt-1 grid gap-0.5">
                  {upcomingWeeks(alternationStartDate).map((week) => (
                    <li key={week.start}>
                      {week.label}: {week.pays ? <strong className="text-[#1d7a45] dark:text-success">paga</strong> : <strong className="text-coral-deep">não paga (compensação)</strong>}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}
      </fieldset>
      <p className="text-sm text-muted">Mudar um valor não altera dias já marcados: cada almoço guarda o valor do dia em que foi marcado.</p>
      <div><Button type="submit" disabled={saving}>{saving ? "Salvando…" : "Salvar"}</Button></div>
    </form>
    <PushStatusPanel token={token} />
    </div>
  );
}

function Money({ label, value, onChange, hint }: { label: string; value: string; onChange: (value: string) => void; hint?: string }) {
  return (
    <label className="grid gap-1 text-sm font-bold text-muted">
      {label}
      <div className="flex items-center gap-2">
        <span className="text-base text-ink">R$</span>
        <input
          inputMode="decimal"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder="0,00"
          className="min-h-10 w-40 rounded-lg border border-line bg-surface px-3 text-base font-normal text-ink focus:border-teal focus:outline-none"
        />
      </div>
      {hint && <span className="font-normal">{hint}</span>}
    </label>
  );
}

function isMondayKey(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && new Date(`${value}T00:00:00Z`).getUTCDay() === 1;
}

// Prévia das próximas 6 semanas a partir da semana atual (mesma regra do servidor).
function upcomingWeeks(startDate: string) {
  const day = 86_400_000;
  const today = new Date();
  const todayUtc = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  const monday = todayUtc - ((new Date(todayUtc).getUTCDay() + 6) % 7) * day;
  const start = Date.parse(`${startDate}T00:00:00Z`);
  const fmt = (ms: number) => new Date(ms).toISOString().slice(5, 10).split("-").reverse().join("/");
  return Array.from({ length: 6 }, (_, index) => {
    const weekStart = monday + index * 7 * day;
    const weeks = Math.round((weekStart - start) / (7 * day));
    return { start: weekStart, label: `${fmt(weekStart)} a ${fmt(weekStart + 6 * day)}`, pays: weekStart < start || weeks % 2 === 0 };
  });
}
