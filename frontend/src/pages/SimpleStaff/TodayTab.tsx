// Gestora: conferência do dia em três grupos. Ela só precisa agir em "Sem resposta".
import { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, ClipboardList, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { StatusChip } from "../../components/simple/StatusChip";
import { RestaurantReportDialog } from "../../components/simple/RestaurantReportDialog";
import { brl, dayLabel, shiftDay, simpleApi, type DayStatus, type DayView, type MarkStatus } from "../../simpleApi";

const QUICK_REASONS = ["Avisou pessoalmente", "Avisou no WhatsApp", "Conferido com o restaurante", "Marcou errado"];

type Row = DayView["rows"][number];

export function TodayTab({
  token, today, onOpenDisputes, onOpenMonth
}: {
  token: string;
  today: string;
  onOpenDisputes: () => void;
  onOpenMonth: (month: string) => void;
}) {
  const [date, setDate] = useState(today);
  const [data, setData] = useState<DayView | null>(null);
  const [loading, setLoading] = useState(false);
  const [editing, setEditing] = useState<{ row: Row; status: MarkStatus } | null>(null);
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      setData(await simpleApi.day(token, date));
    } catch (error) {
      if (!silent) toast.error(error instanceof Error ? error.message : "Não foi possível carregar o dia.");
    } finally {
      if (!silent) setLoading(false);
    }
  }, [date, token]);

  useEffect(() => {
    void load();
    // Atualiza sozinho enquanto a tela está aberta (sem precisar recarregar).
    const timer = window.setInterval(() => void load(true), 30_000);
    return () => window.clearInterval(timer);
  }, [load]);

  const groups = useMemo(() => {
    const rows = data?.rows ?? [];
    return {
      SEM_RESPOSTA: rows.filter((row) => row.status === "SEM_RESPOSTA"),
      PEGUEI: rows.filter((row) => row.status === "PEGUEI"),
      NAO_PEGUEI: rows.filter((row) => row.status === "NAO_PEGUEI")
    } satisfies Record<DayStatus, Row[]>;
  }, [data]);

  async function save() {
    if (!editing) return;
    if (reason.trim().length < 3) {
      toast.error("Informe o motivo.");
      return;
    }
    setSaving(true);
    try {
      await simpleApi.managerMark(token, editing.row.employeeId, date, editing.status, reason.trim());
      toast.success(`${editing.row.name.split(" ")[0]}: ${editing.status === "PEGUEI" ? "pegou" : "não pegou"}.`);
      setEditing(null);
      await load(true);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível salvar.");
    } finally {
      setSaving(false);
    }
  }

  const locked = Boolean(data?.closed || data?.isFuture);

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1">
          <Button variant="outline" size="icon" aria-label="Dia anterior" onClick={() => setDate(shiftDay(date, -1))}><ChevronLeft /></Button>
          <div className="min-w-[190px] px-2 text-center">
            <p className="font-display text-xl font-bold capitalize">{dayLabel(date)}</p>
            <p className="text-xs font-bold uppercase text-muted">{date === today ? "Hoje" : date < today ? "Dia anterior" : "Dia futuro"}</p>
          </div>
          <Button variant="outline" size="icon" aria-label="Próximo dia" disabled={date >= today} onClick={() => setDate(shiftDay(date, 1))}><ChevronRight /></Button>
          {date !== today && <Button variant="ghost" size="sm" onClick={() => setDate(today)}>Voltar para hoje</Button>}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={() => setReportOpen(true)} disabled={!data || data.isFuture}>
            <ClipboardList size={15} /> Lista do restaurante
          </Button>
          <Button variant="outline" size="sm" onClick={() => load()} disabled={loading}>
            <RefreshCw size={15} className={loading ? "animate-spin" : ""} /> Atualizar
          </Button>
        </div>
      </div>

      {data && data.openDisputes > 0 && (
        <button
          type="button"
          onClick={onOpenDisputes}
          className="flex items-center justify-between gap-3 rounded-xl border border-danger/30 bg-danger/5 p-4 text-left font-bold text-danger-ink"
        >
          <span>{data.openDisputes} colaborador(es) disseram que algo está errado.</span>
          <span className="underline">Ver e responder</span>
        </button>
      )}

      {data?.pendingCycles.map((cycle) => (
        <button
          key={cycle.month}
          type="button"
          onClick={() => onOpenMonth(cycle.month)}
          className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4 text-left font-bold ${
            cycle.returnNote || cycle.overdue ? "border-danger/30 bg-danger/5 text-danger-ink" : "border-gold-deep/50 bg-cream"
          }`}
        >
          <span>
            {cycle.status === "REVIEW"
              ? `${cycle.label} está em conferência com o financeiro.`
              : cycle.returnNote
              ? `${cycle.label} foi devolvido: ${cycle.returnNote}`
              : `${cycle.label} ainda não foi enviado ao financeiro${cycle.overdue ? " (prazo vencido)" : ` (prazo ${cycle.dueDate.split("-").reverse().join("/")})`}.`}
          </span>
          <span className="underline">Abrir o mês</span>
        </button>
      ))}

      {data?.closed && (
        <p className="rounded-xl border border-line bg-paper p-3 text-sm font-bold text-muted">
          {data.cycleStatus === "REVIEW"
            ? "Este mês está em conferência com o financeiro. Para alterar, peça para o financeiro devolver."
            : "Este mês está fechado. Para alterar, peça ao RH para reabrir."}
        </p>
      )}

      <div className="grid grid-cols-3 gap-3 max-[640px]:gap-2">
        <Counter label="Sem resposta" value={data?.counts.noAnswer} tone="warn" />
        <Counter label="Pegaram" value={data?.counts.taken} tone="yes" />
        <Counter label="Não pegaram" value={data?.counts.notTaken} tone="no" />
      </div>

      <Group
        title="Sem resposta"
        hint={groups.SEM_RESPOSTA.length ? "Cobre a pessoa ou marque por ela (com motivo)." : "Todo mundo respondeu."}
        rows={groups.SEM_RESPOSTA}
        locked={locked}
        onEdit={(row, status) => { setReason(""); setEditing({ row, status }); }}
        emphasize
      />
      <Group title="Pegaram" rows={groups.PEGUEI} locked={locked} onEdit={(row, status) => { setReason(""); setEditing({ row, status }); }} />
      <Group title="Não pegaram" rows={groups.NAO_PEGUEI} locked={locked} onEdit={(row, status) => { setReason(""); setEditing({ row, status }); }} />

      {data && (
        <RestaurantReportDialog
          open={reportOpen}
          onOpenChange={setReportOpen}
          date={data.date}
          names={groups.PEGUEI.map((row) => row.name)}
          notTakenNames={groups.NAO_PEGUEI.map((row) => row.name)}
          noAnswer={groups.SEM_RESPOSTA.length}
          isToday={data.date === today}
        />
      )}

      <Dialog open={editing !== null} onOpenChange={(open) => { if (!open) setEditing(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {editing?.row.name}: {editing?.status === "PEGUEI" ? "pegou" : "não pegou"}
            </DialogTitle>
            <DialogDescription>
              O colaborador vai ver esta alteração e o motivo no portal dele.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-wrap gap-2">
            {QUICK_REASONS.map((item) => (
              <button
                key={item}
                type="button"
                onClick={() => setReason(item)}
                className={`rounded-full border px-3 py-1.5 text-sm font-bold ${reason === item ? "border-teal bg-teal-bg text-teal-deep" : "border-line text-muted"}`}
              >
                {item}
              </button>
            ))}
          </div>
          <textarea
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            rows={3}
            maxLength={300}
            placeholder="Motivo"
            className="w-full rounded-lg border border-line bg-surface p-3 focus:border-teal focus:outline-none"
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditing(null)}>Cancelar</Button>
            <Button onClick={save} disabled={saving}>{saving ? "Salvando…" : "Confirmar"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Counter({ label, value, tone }: { label: string; value?: number; tone: "warn" | "yes" | "no" }) {
  const styles = {
    warn: "border-gold-deep/50 bg-cream text-[#7a5d00] dark:text-gold",
    yes: "border-success/30 bg-success/10 text-[#1d7a45] dark:text-success",
    no: "border-coral/30 bg-coral/10 text-coral-deep"
  }[tone];
  return (
    <div className={`rounded-xl border p-4 max-[640px]:p-3 ${styles}`}>
      <p className="font-display text-3xl font-bold leading-none">{value ?? "–"}</p>
      <p className="mt-1 text-xs font-bold uppercase">{label}</p>
    </div>
  );
}

function Group({
  title, hint, rows, locked, onEdit, emphasize
}: {
  title: string;
  hint?: string;
  rows: Row[];
  locked: boolean;
  onEdit: (row: Row, status: MarkStatus) => void;
  emphasize?: boolean;
}) {
  if (!emphasize && rows.length === 0) return null;
  return (
    <section className={`rounded-xl border bg-surface p-4 ${emphasize ? "border-gold-deep/50" : "border-line"}`}>
      <div className="mb-2 flex items-baseline justify-between gap-3">
        <h2 className="font-display text-lg font-bold">{title} <span className="text-muted">({rows.length})</span></h2>
        {hint && <p className="text-sm text-muted">{hint}</p>}
      </div>
      <ul className="divide-y divide-line">
        {rows.map((row) => (
          <li key={row.employeeId} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
            <div className="min-w-0">
              <p className="font-bold">
                {row.name} <span className="ml-1 rounded bg-paper px-1.5 py-0.5 text-xs text-muted">{row.contractType}</span>
              </p>
              <p className="text-xs text-muted">
                {row.managerEdit
                  ? `Ajustado por ${row.managerEdit.by ?? "gestora"}: ${row.managerEdit.reason}`
                  : row.markedAt
                  ? `Marcou às ${new Date(row.markedAt).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" })}${row.note ? ` · “${row.note}”` : ""}`
                  : "Ainda não marcou"}
                {row.amount > 0 && ` · ${brl(row.amount)}`}
              </p>
            </div>
            {!locked && (
              <div className="flex gap-2">
                {row.status !== "PEGUEI" && (
                  <Button size="sm" variant="outline" onClick={() => onEdit(row, "PEGUEI")}>Pegou</Button>
                )}
                {row.status !== "NAO_PEGUEI" && (
                  <Button size="sm" variant="outline" onClick={() => onEdit(row, "NAO_PEGUEI")}>Não pegou</Button>
                )}
              </div>
            )}
            {locked && <StatusChip status={row.status} />}
          </li>
        ))}
      </ul>
    </section>
  );
}
