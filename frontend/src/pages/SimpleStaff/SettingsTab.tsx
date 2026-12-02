// Configurações: valores CLT/PJ, cesta e dia de início do ciclo.
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { simpleApi } from "../../simpleApi";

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
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    simpleApi.settings(token)
      .then(({ settings }) => {
        setClt(toInput(settings.cltPrice));
        setPj(toInput(settings.pjPrice));
        setBasket(toInput(settings.basketValue));
        setCycleStartDay(settings.cycleStartDay);
        setCloseDueDays(settings.closeDueDays);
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
      await simpleApi.saveSettings(token, { cltPrice, pjPrice, basketValue, cycleStartDay, closeDueDays });
      toast.success("Configurações salvas. Valem para as próximas marcações.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível salvar.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={save} className="grid max-w-[520px] gap-4 rounded-xl border border-line bg-surface p-5">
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
          className="min-h-10 rounded-lg border border-line bg-surface px-3 text-base text-ink"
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
          className="min-h-10 rounded-lg border border-line bg-surface px-3 text-base text-ink"
        >
          {[0, 1, 2, 3, 4, 5, 7, 10].map((days) => (
            <option key={days} value={days}>{days === 0 ? "No último dia do mês" : `Até ${days} dia(s) depois do fim do mês`}</option>
          ))}
        </select>
        <span className="font-normal">Passado o prazo, aparece um aviso para a gestora. Não bloqueia nada.</span>
      </label>
      <p className="text-sm text-muted">Mudar um valor não altera dias já marcados: cada almoço guarda o valor do dia em que foi marcado.</p>
      <div><Button type="submit" disabled={saving}>{saving ? "Salvando…" : "Salvar"}</Button></div>
    </form>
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
