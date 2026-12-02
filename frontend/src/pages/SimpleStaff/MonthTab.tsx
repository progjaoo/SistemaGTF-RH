// Mês: ciclo Aberto -> Em conferência -> Fechado.
// Gestora: checklist + "Enviar para o financeiro".
// Financeiro (e RH/Admin): "Aprovar e fechar" ou "Devolver com apontamentos".
import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, Download, LockOpen, Send, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { ApiError } from "../../api";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { StatusChip } from "../../components/simple/StatusChip";
import { RestaurantWeeksCard } from "../../components/simple/RestaurantWeeksCard";
import {
  brDate, brDateTime, brl, CYCLE_LABEL, dayLabel, shiftMonth, simpleApi,
  type ChecklistItem, type CycleStatus, type MarkStatus, type MonthListItem, type MonthSummary
} from "../../simpleApi";

type Mode = "manager" | "finance";
type Navigate = (tab: "today" | "disputes" | "people") => void;

const STATUS_STYLE: Record<CycleStatus, string> = {
  OPEN: "border-line bg-paper text-muted",
  REVIEW: "border-gold-deep/50 bg-cream text-[#7a5d00] dark:text-gold",
  CLOSED: "border-teal/30 bg-teal-bg text-teal-ink dark:text-teal-hover"
};

const NO_ANSWER_REASONS = ["Não veio trabalhar", "Folga / férias", "Avisou pessoalmente", "Conferido com o restaurante"];

export function MonthTab({
  token, mode, canApprove, canReopen, onNavigate, initialMonth
}: {
  initialMonth?: string;
  token: string;
  mode: Mode;
  canApprove: boolean;
  canReopen: boolean;
  onNavigate?: Navigate;
}) {
  const [month, setMonth] = useState<string | undefined>(initialMonth);
  const [data, setData] = useState<MonthSummary | null>(null);
  const [months, setMonths] = useState<MonthListItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [dialog, setDialog] = useState<null | "send" | "approve" | "return" | "reopen">(null);
  const [text, setText] = useState("");
  const [resolve, setResolve] = useState<ChecklistItem["people"][number] | null>(null);
  const [resolveStatus, setResolveStatus] = useState<MarkStatus>("NAO_PEGUEI");
  const [expanded, setExpanded] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      // Financeiro abre direto no mês que espera a conferência dele.
      if (mode === "finance" && !month) {
        const list = (await simpleApi.months(token)).months;
        setMonths(list);
        const review = list.find((item) => item.status === "REVIEW");
        if (review) {
          setMonth(review.month);
          return;
        }
      }
      const summary = await simpleApi.month(token, month);
      setData(summary);
      if (mode === "finance") setMonths((await simpleApi.months(token)).months);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível carregar o mês.");
    }
  }, [mode, month, token]);

  useEffect(() => { void load(); }, [load]);

  async function run(action: () => Promise<MonthSummary>, success: string) {
    setBusy(true);
    try {
      setData(await action());
      toast.success(success);
      setDialog(null);
      setText("");
      if (mode === "finance") setMonths((await simpleApi.months(token)).months);
    } catch (error) {
      if (error instanceof ApiError && error.status === 409 && (error.body as { checklist?: unknown })?.checklist) {
        toast.error("Ainda há pendências. Veja a lista \"Antes de enviar\".");
        await load();
        setDialog(null);
      } else {
        toast.error(error instanceof Error ? error.message : "Não foi possível concluir.");
      }
    } finally {
      setBusy(false);
    }
  }

  async function resolveNoAnswer() {
    if (!resolve?.employeeId || !resolve.dates?.length) return;
    if (text.trim().length < 3) {
      toast.error("Informe o motivo.");
      return;
    }
    setBusy(true);
    try {
      const result = await simpleApi.managerMarkBatch(
        token,
        resolve.dates.map((date) => ({ employeeId: resolve.employeeId!, date })),
        resolveStatus,
        text.trim()
      );
      toast.success(`${result.done} dia(s) resolvido(s) para ${resolve.name}.`);
      setResolve(null);
      setText("");
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível resolver.");
    } finally {
      setBusy(false);
    }
  }

  async function confirmContracts(item: ChecklistItem) {
    const ids = item.people.map((person) => person.employeeId).filter((id): id is string => Boolean(id));
    setBusy(true);
    try {
      await simpleApi.confirmContracts(token, ids);
      toast.success("Tipos de contrato confirmados.");
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível confirmar.");
    } finally {
      setBusy(false);
    }
  }

  const status = data?.cycle.status ?? "OPEN";
  const hasBasket = data?.settings.basketValue !== null && data?.settings.basketValue !== undefined;

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      {mode === "finance" && months.length > 0 && (
        <nav aria-label="Meses" className="flex gap-2 overflow-x-auto pb-1">
          {months.map((item) => (
            <button
              key={item.month}
              type="button"
              onClick={() => setMonth(item.month)}
              className={`shrink-0 rounded-xl border px-3 py-2 text-left text-sm ${data?.month === item.month ? "border-teal-deep ring-2 ring-teal/30" : "border-line"} bg-surface`}
            >
              <span className="block font-bold">{item.label}</span>
              <span className={`mt-1 inline-block rounded-full border px-2 py-0.5 text-[0.7rem] font-bold uppercase ${STATUS_STYLE[item.status]}`}>
                {item.status === "REVIEW" ? "Para conferir" : CYCLE_LABEL[item.status]}{item.status === "CLOSED" ? ` v${item.version}` : ""}
              </span>
            </button>
          ))}
        </nav>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1">
          <Button variant="outline" size="icon" aria-label="Mês anterior" onClick={() => data && setMonth(shiftMonth(data.month, -1))}><ChevronLeft /></Button>
          <div className="min-w-[200px] px-2 text-center">
            <p className="font-display text-xl font-bold">{data?.label ?? "…"}</p>
            <span className={`mt-1 inline-block rounded-full border px-2.5 py-0.5 text-xs font-bold uppercase ${STATUS_STYLE[status]}`}>
              {CYCLE_LABEL[status]}{status === "CLOSED" && data?.approval ? ` · v${data.approval.version}` : ""}
            </span>
          </div>
          <Button
            variant="outline"
            size="icon"
            aria-label="Próximo mês"
            disabled={!data || data.month >= data.currentMonth}
            onClick={() => data && setMonth(shiftMonth(data.month, 1))}
          >
            <ChevronRight />
          </Button>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => data && simpleApi.downloadMonth(token, data.month).catch((e) => toast.error(e.message))}>
            <Download size={16} /> {status === "CLOSED" ? "Baixar planilha aprovada" : "Baixar prévia"}
          </Button>
          {mode === "manager" && status === "OPEN" && (
            <Button onClick={() => setDialog("send")} disabled={!data?.checklist?.ok}>
              <Send size={16} /> Enviar para o financeiro
            </Button>
          )}
          {canApprove && status === "REVIEW" && (
            <>
              <Button variant="outline" onClick={() => { setText(""); setDialog("return"); }}><Undo2 size={16} /> Devolver</Button>
              <Button onClick={() => setDialog("approve")}><CheckCircle2 size={16} /> Aprovar e fechar</Button>
            </>
          )}
          {canReopen && status === "CLOSED" && (
            <Button variant="outline" onClick={() => { setText(""); setDialog("reopen"); }}><LockOpen size={16} /> Reabrir</Button>
          )}
        </div>
      </div>

      {/* Situação do ciclo */}
      {data && status === "OPEN" && data.cycle.returnNote && (
        <div className="rounded-xl border border-danger/30 bg-danger/5 p-4">
          <p className="font-bold text-danger-ink">Devolvido por {data.cycle.returnedByName ?? "—"} em {brDateTime(data.cycle.returnedAt)}</p>
          <p className="mt-1">{data.cycle.returnNote}</p>
        </div>
      )}
      {data && status === "REVIEW" && (
        <div className="rounded-xl border border-gold-deep/50 bg-cream p-4">
          <p className="font-bold">
            {mode === "finance" || canApprove ? "Confira os valores e aprove ou devolva." : "Aguardando a conferência do financeiro."}
          </p>
          <p className="mt-1 text-sm text-muted">
            Enviado por {data.cycle.sentByName ?? "—"} em {brDateTime(data.cycle.sentAt)}. Enquanto estiver em conferência, ninguém altera as marcações deste mês.
          </p>
        </div>
      )}
      {data?.approval && status === "CLOSED" && (
        <div className="rounded-xl border border-teal/30 bg-teal-bg p-4 text-teal-ink dark:text-teal-hover">
          <p className="font-bold">
            Aprovado por {data.approval.approvedByName ?? "—"} em {brDateTime(data.approval.approvedAt)} · enviado por {data.approval.sentByName ?? "—"}
          </p>
          <p className="mt-1 text-sm">
            Versão {data.approval.version} · código de conferência <code className="font-bold">{data.approval.hash.slice(0, 12)}</code>
            {data.approval.selfApproved && " · enviado e aprovado pela mesma pessoa"}
          </p>
        </div>
      )}
      {data && status === "OPEN" && data.cycle.overdue && (
        <p className="rounded-xl border border-gold-deep/50 bg-cream p-3 text-sm font-bold">
          O prazo para enviar ao financeiro era {brDate(data.cycle.dueDate)}.
        </p>
      )}

      {/* Checklist (só gestora, mês aberto) */}
      {mode === "manager" && status === "OPEN" && data?.checklist && (
        <section className="rounded-xl border border-line bg-surface p-4">
          <h2 className="font-display text-lg font-bold">Antes de enviar</h2>
          {data.checklist.ok ? (
            <p className="mt-1 flex items-center gap-2 font-bold text-[#1d7a45] dark:text-success"><CheckCircle2 size={18} /> Tudo certo. Pode enviar para o financeiro.</p>
          ) : (
            <p className="mt-1 text-sm text-muted">Resolva cada item abaixo para liberar o envio.</p>
          )}
          <ul className="mt-3 grid gap-3">
            {data.checklist.blockers.map((item) => (
              <li key={item.code} className="rounded-lg border border-danger/30 bg-danger/5 p-3">
                <p className="flex items-center gap-2 font-bold text-danger-ink"><AlertTriangle size={16} /> {item.label}</p>
                {item.people.length > 0 && (
                  <ul className="mt-2 grid gap-1.5">
                    {item.people.map((person) => (
                      <li key={`${item.code}-${person.employeeId ?? person.name}-${person.dates?.[0] ?? ""}`} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                        <span>
                          <strong>{person.name}</strong>
                          {person.dates && ` · ${person.dates.length} dia(s): ${person.dates.slice(0, 6).map(brDate).join(", ")}${person.dates.length > 6 ? "…" : ""}`}
                        </span>
                        {item.code === "NO_ANSWER" && (
                          <Button size="sm" variant="outline" onClick={() => { setText(""); setResolveStatus("NAO_PEGUEI"); setResolve(person); }}>Resolver</Button>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
                {item.code === "OPEN_DISPUTES" && onNavigate && (
                  <Button size="sm" variant="outline" className="mt-2" onClick={() => onNavigate("disputes")}>Responder contestações</Button>
                )}
                {item.code === "CONTRACT_UNCONFIRMED" && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    <Button size="sm" onClick={() => confirmContracts(item)} disabled={busy}>Os tipos acima estão certos</Button>
                    {onNavigate && <Button size="sm" variant="outline" onClick={() => onNavigate("people")}>Corrigir em Funcionários</Button>}
                  </div>
                )}
              </li>
            ))}
            {data.checklist.warnings.map((item) => (
              <li key={item.code} className="rounded-lg border border-line bg-paper p-3 text-sm">
                <p className="font-bold">Atenção: {item.label}</p>
                <p className="mt-1 text-muted">{item.people.map((person) => person.name).join(", ")}</p>
              </li>
            ))}
          </ul>
        </section>
      )}

      {data && (
        <div className="grid grid-cols-4 gap-3 max-[760px]:grid-cols-2">
          <Kpi label="Total descontado" value={brl(data.totals.amount)} strong />
          <Kpi label="Total CLT" value={brl(data.totals.clt)} />
          <Kpi label="Total PJ" value={brl(data.totals.pj)} />
          <Kpi label="Funcionários" value={String(data.totals.employees)} />
        </div>
      )}

      {data?.restaurant && (
        <RestaurantWeeksCard
          token={token}
          restaurant={data.restaurant}
          canEdit={mode === "manager" && status === "OPEN"}
          onChanged={() => void load()}
        />
      )}

      <section className="relative overflow-x-auto rounded-xl border border-line bg-surface">
        <table className="w-full min-w-[680px] border-collapse text-left">
          <thead>
            <tr className="border-b border-line text-xs uppercase text-muted">
              <th className="px-3 py-3">Nome</th>
              <th className="px-3 py-3">Tipo</th>
              <th className="px-3 py-3 text-right">Peguei</th>
              <th className="px-3 py-3 text-right">Não peguei</th>
              <th className="px-3 py-3 text-right">Sem resp.</th>
              <th className="px-3 py-3 text-right">Desconto</th>
              {hasBasket && <th className="px-3 py-3 text-right">Saldo cesta</th>}
              <th className="w-8 px-3 py-3"><span className="sr-only">Detalhe</span></th>
            </tr>
          </thead>
          <tbody>
            {data?.rows.map((row) => {
              const open = expanded === row.employeeId;
              const cells = data.detail[row.employeeId] ?? {};
              return (
                <FragmentRow key={row.employeeId}>
                  <tr
                    className="cursor-pointer border-b border-line hover:bg-paper"
                    onClick={() => setExpanded(open ? null : row.employeeId)}
                  >
                    <td className="px-3 py-2.5">
                      <span className="font-bold">{row.name}</span>
                      {row.registration && <span className="ml-2 text-xs text-muted">mat. {row.registration}</span>}
                      {!row.active && <span className="ml-2 text-xs font-bold text-danger-ink">desligado</span>}
                    </td>
                    <td className="px-3 py-2.5">{row.contractType}{!row.contractConfirmed && <span className="ml-1 text-xs font-bold text-danger-ink" title="Tipo não confirmado">?</span>}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{row.taken}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{row.notTaken}</td>
                    <td className={`px-3 py-2.5 text-right tabular-nums ${row.noAnswer ? "font-bold text-[#7a5d00] dark:text-gold" : ""}`}>{row.noAnswer}</td>
                    <td className="px-3 py-2.5 text-right font-bold tabular-nums">{brl(row.amount)}</td>
                    {hasBasket && <td className="px-3 py-2.5 text-right tabular-nums">{row.balance === null ? "–" : brl(row.balance)}</td>}
                    <td className="px-3 py-2.5"><ChevronDown size={16} className={`transition-transform ${open ? "rotate-180" : ""}`} /></td>
                  </tr>
                  {open && (
                    <tr className="border-b border-line bg-paper">
                      <td colSpan={hasBasket ? 8 : 7} className="px-3 py-3">
                        <div className="flex flex-wrap gap-1.5">
                          {Object.keys(cells).length === 0 && <span className="text-sm text-muted">Sem dias neste mês.</span>}
                          {Object.entries(cells).map(([date, cell]) => (
                            <span key={date} className="inline-flex items-center gap-1 rounded-lg border border-line bg-surface px-2 py-1 text-xs">
                              <span className="font-bold">{date.slice(8, 10)}/{date.slice(5, 7)}</span>
                              <StatusChip status={cell.status} />
                            </span>
                          ))}
                        </div>
                      </td>
                    </tr>
                  )}
                </FragmentRow>
              );
            })}
          </tbody>
        </table>
      </section>

      {data && (data.adjustments.length > 0 || data.disputes.length > 0) && (
        <section className="grid gap-3 rounded-xl border border-line bg-surface p-4">
          <h2 className="font-display text-lg font-bold">Ajustes da gestora e contestações</h2>
          {data.adjustments.length > 0 && (
            <ul className="grid gap-1 text-sm">
              {data.adjustments.slice(0, 50).map((item) => (
                <li key={`${item.employeeId}-${item.date}`}>
                  <span className="capitalize">{dayLabel(item.date)}</span> · <strong>{item.name}</strong> · {item.to === "PEGUEI" ? "pegou" : "não pegou"} · “{item.reason}” ({item.by ?? "—"})
                </li>
              ))}
              {data.adjustments.length > 50 && <li className="text-muted">… e mais {data.adjustments.length - 50} na planilha.</li>}
            </ul>
          )}
          {data.disputes.length > 0 && (
            <ul className="grid gap-1 text-sm">
              {data.disputes.map((item, index) => (
                <li key={`${item.name}-${item.date}-${index}`}>
                  <strong>{item.name}</strong> ({brDate(item.date)}): “{item.message}” → {item.response ?? <em>sem resposta</em>}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {data && data.versions.length > 0 && (
        <section className="rounded-xl border border-line bg-surface p-4">
          <h2 className="font-display text-lg font-bold">Versões aprovadas</h2>
          <ul className="mt-2 grid gap-2 text-sm">
            {data.versions.map((version) => (
              <li key={version.version} className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2 last:border-0">
                <span>
                  <strong>v{version.version}</strong> · aprovada por {version.approvedByName ?? "—"} em {brDateTime(version.approvedAt)} · código {version.hash.slice(0, 12)}
                  {version.reopenedAt && <span className="text-muted"> · reaberta por {version.reopenedByName} ({version.reopenReason})</span>}
                </span>
                <Button size="sm" variant="ghost" onClick={() => simpleApi.downloadMonth(token, data.month, version.version).catch((e) => toast.error(e.message))}>
                  <Download size={14} /> Planilha v{version.version}
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Diálogos */}
      <Dialog open={dialog !== null} onOpenChange={(open) => { if (!open) setDialog(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {dialog === "send" && `Enviar ${data?.label} para o financeiro?`}
              {dialog === "approve" && `Aprovar e fechar ${data?.label}?`}
              {dialog === "return" && "Devolver para a gestora"}
              {dialog === "reopen" && `Reabrir ${data?.label}?`}
            </DialogTitle>
            <DialogDescription>
              {dialog === "send" && `Total de ${data ? brl(data.totals.amount) : ""} para ${data?.totals.employees} funcionários. Enquanto o financeiro confere, ninguém altera este mês.`}
              {dialog === "approve" && `O mês fecha com ${data ? brl(data.totals.amount) : ""} (CLT ${data ? brl(data.totals.clt) : ""} · PJ ${data ? brl(data.totals.pj) : ""}) e a planilha fica congelada como versão ${data?.cycle.version}.`}
              {dialog === "return" && "Escreva o que precisa ser corrigido. A gestora vê a mensagem no topo da tela do mês."}
              {dialog === "reopen" && `A versão ${data?.approval?.version} continua guardada. O mês volta a aceitar ajustes e precisará ser enviado e aprovado de novo (versão ${(data?.cycle.version ?? 0) + 1}).`}
            </DialogDescription>
          </DialogHeader>
          {(dialog === "return" || dialog === "reopen") && (
            <textarea
              rows={4}
              maxLength={dialog === "return" ? 1000 : 500}
              value={text}
              onChange={(event) => setText(event.target.value)}
              placeholder={dialog === "return" ? "Ex.: Bruno diz que pegou no dia 12; conferir com o restaurante." : "Motivo da reabertura"}
              className="w-full rounded-lg border border-line bg-surface p-3 focus:border-teal focus:outline-none"
            />
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialog(null)}>Cancelar</Button>
            <Button
              disabled={busy || ((dialog === "return" || dialog === "reopen") && text.trim().length < 5)}
              onClick={() => {
                if (!data) return;
                if (dialog === "send") void run(() => simpleApi.sendMonth(token, data.month), "Enviado para o financeiro.");
                if (dialog === "approve") void run(() => simpleApi.approveMonth(token, data.month), "Mês aprovado e fechado.");
                if (dialog === "return") void run(() => simpleApi.returnMonth(token, data.month, text.trim()), "Devolvido para a gestora.");
                if (dialog === "reopen") void run(() => simpleApi.reopenMonth(token, data.month, text.trim()), "Mês reaberto.");
              }}
            >
              {busy ? "Aguarde…" : dialog === "send" ? "Enviar" : dialog === "approve" ? "Aprovar e fechar" : dialog === "return" ? "Devolver" : "Reabrir"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={resolve !== null} onOpenChange={(open) => { if (!open) setResolve(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Resolver dias sem resposta de {resolve?.name}</DialogTitle>
            <DialogDescription>
              {resolve?.dates?.length} dia(s): {resolve?.dates?.map(brDate).join(", ")}. Cada dia fica registrado com o motivo, e o colaborador vê no portal.
            </DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-2">
            <Button variant={resolveStatus === "NAO_PEGUEI" ? "primary" : "outline"} onClick={() => setResolveStatus("NAO_PEGUEI")}>Não pegou</Button>
            <Button variant={resolveStatus === "PEGUEI" ? "primary" : "outline"} onClick={() => setResolveStatus("PEGUEI")}>Pegou</Button>
          </div>
          <div className="flex flex-wrap gap-2">
            {NO_ANSWER_REASONS.map((reason) => (
              <button
                key={reason}
                type="button"
                onClick={() => setText(reason)}
                className={`rounded-full border px-3 py-1.5 text-sm font-bold ${text === reason ? "border-teal bg-teal-bg text-teal-deep" : "border-line text-muted"}`}
              >
                {reason}
              </button>
            ))}
          </div>
          <textarea
            rows={2}
            maxLength={300}
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder="Motivo"
            className="w-full rounded-lg border border-line bg-surface p-3 focus:border-teal focus:outline-none"
          />
          <p className="text-sm text-muted">Se cada dia tiver um motivo diferente, resolva um por um na aba Hoje.</p>
          <DialogFooter>
            <Button variant="outline" onClick={() => setResolve(null)}>Cancelar</Button>
            <Button onClick={resolveNoAnswer} disabled={busy}>{busy ? "Salvando…" : "Confirmar"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function FragmentRow({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}

function Kpi({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={`rounded-xl border p-4 ${strong ? "border-teal/30 bg-teal-bg text-teal-ink dark:text-teal-hover" : "border-line bg-surface"}`}>
      <p className="text-xs font-bold uppercase opacity-80">{label}</p>
      <p className="mt-1 font-display text-2xl font-bold tabular-nums">{value}</p>
    </div>
  );
}
