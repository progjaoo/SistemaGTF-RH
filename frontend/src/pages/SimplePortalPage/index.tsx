// Portal do colaborador (modo simples): dois botões e o extrato do mês.
import { useCallback, useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, LogOut, MessageSquareWarning, Utensils, UtensilsCrossed } from "lucide-react";
import { toast } from "sonner";
import { api } from "../../api";
import { AccessCodeStep } from "../../components/employee-portal/AccessCodeStep";
import { NameSearch } from "../../components/employee-portal/NameSearch";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import logoGtf from "../../images/logogtf.png";
import type { EmployeePortalSearchResult } from "../../types";
import { brl, dayLabel, shiftMonth, simpleApi, type DayStatus, type MarkStatus, type MyMonth } from "../../simpleApi";
import { StatusChip } from "../../components/simple/StatusChip";
import { InstallAppCard } from "../../components/simple/InstallAppCard";
import { PushReminderToggle } from "../../components/employee-portal/PushReminderToggle";
import { isIOS, isStandalone, useOnline } from "../../hooks/usePwaInstall";
import { WifiOff } from "lucide-react";

const TOKEN_KEY = "gtf-portal-token";
const EMPLOYEE_KEY = "gtf-portal-employee";

type Step = "search" | "code" | "home";

function loadSession(): { token: string; employee: EmployeePortalSearchResult } | null {
  try {
    for (const store of [localStorage, sessionStorage]) {
      const token = store.getItem(TOKEN_KEY);
      const raw = store.getItem(EMPLOYEE_KEY);
      if (token && raw) return { token, employee: JSON.parse(raw) as EmployeePortalSearchResult };
    }
  } catch {
    /* armazenamento indisponível: segue sem sessão */
  }
  return null;
}

function clearStoredSession() {
  try {
    for (const store of [localStorage, sessionStorage]) {
      store.removeItem(TOKEN_KEY);
      store.removeItem(EMPLOYEE_KEY);
    }
  } catch {
    /* ignora */
  }
}

type DayDialog =
  | { kind: "late"; date: string; status: MarkStatus }
  | { kind: "dispute"; date: string };

export default function SimplePortalPage() {
  const initial = loadSession();
  const [step, setStep] = useState<Step>(initial ? "home" : "search");
  const [token, setToken] = useState(initial?.token ?? "");
  const [employee, setEmployee] = useState<EmployeePortalSearchResult | null>(initial?.employee ?? null);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<EmployeePortalSearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState("");
  const [checkingCode, setCheckingCode] = useState(false);
  const [codeError, setCodeError] = useState("");

  const [month, setMonth] = useState<string | undefined>(undefined);
  const [data, setData] = useState<MyMonth | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [dialog, setDialog] = useState<DayDialog | null>(null);
  const [dialogText, setDialogText] = useState("");
  const online = useOnline();

  const logout = useCallback((message?: string) => {
    clearStoredSession();
    setToken("");
    setEmployee(null);
    setData(null);
    setStep("search");
    if (message) setSearchError(message);
  }, []);

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      setData(await simpleApi.me(token, month));
    } catch (error) {
      if (error instanceof Error && /expirada|autenticado|inválida|inativo/i.test(error.message)) {
        logout("Sua sessão expirou. Entre de novo.");
      } else {
        toast.error(error instanceof Error ? error.message : "Não foi possível carregar seus almoços.");
      }
    } finally {
      setLoading(false);
    }
  }, [logout, month, token]);

  useEffect(() => {
    if (step === "home") void load();
  }, [load, step]);

  async function search() {
    setSearching(true);
    setSearchError("");
    setResults([]);
    try {
      const response = await api.employeePortalSearch(query);
      if (response.employees.length === 0) setSearchError("Nenhum nome encontrado. Procure a gestora.");
      setResults(response.employees);
    } catch (error) {
      setSearchError(error instanceof Error ? error.message : "Não foi possível buscar.");
    } finally {
      setSearching(false);
    }
  }

  async function submitCode(code: string, remember: boolean) {
    if (!employee) return;
    setCheckingCode(true);
    setCodeError("");
    try {
      const response = await api.employeePortalLogin(employee.id, code, remember);
      try {
        const store = remember ? localStorage : sessionStorage;
        store.setItem(TOKEN_KEY, response.token);
        store.setItem(EMPLOYEE_KEY, JSON.stringify(response.employee));
      } catch {
        /* sem armazenamento: sessão só nesta aba */
      }
      setToken(response.token);
      setEmployee({ ...employee, ...response.employee });
      setStep("home");
    } catch (error) {
      setCodeError(error instanceof Error ? error.message : "Código inválido.");
    } finally {
      setCheckingCode(false);
    }
  }

  async function mark(date: string, status: MarkStatus, note?: string) {
    setSaving(true);
    try {
      await simpleApi.mark(token, date, status, note);
      toast.success(status === "PEGUEI" ? "Anotado: você pegou o almoço." : "Anotado: você não pegou o almoço.");
      await load();
      return true;
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível salvar.");
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function submitDialog() {
    if (!dialog) return;
    const text = dialogText.trim();
    if (text.length < 3) {
      toast.error(dialog.kind === "late" ? "Escreva o motivo." : "Explique o que está errado.");
      return;
    }
    if (dialog.kind === "late") {
      if (await mark(dialog.date, dialog.status, text)) setDialog(null);
      return;
    }
    setSaving(true);
    try {
      await simpleApi.dispute(token, dialog.date, text);
      toast.success("Enviado para a gestora. A resposta aparece aqui.");
      setDialog(null);
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível enviar.");
    } finally {
      setSaving(false);
    }
  }

  if (step !== "home" || !employee) {
    return (
      <main className="grid min-h-[100dvh] content-start justify-items-center gap-6 px-4 py-8 pt-[max(2rem,env(safe-area-inset-top))]">
        <img src={logoGtf} alt="Grupo GTF" className="h-14 w-auto" />
        <div className="w-[min(520px,100%)]"><InstallAppCard beforeLogin /></div>
        {step === "code" && employee ? (
          <AccessCodeStep
            employee={employee}
            loading={checkingCode}
            error={codeError}
            onSubmit={submitCode}
            onBack={() => { setStep("search"); setCodeError(""); }}
          />
        ) : (
          <NameSearch
            query={query}
            results={results}
            loading={searching}
            error={searchError}
            onQueryChange={setQuery}
            onSearch={search}
            onSelect={(selected) => {
              setResults([]);
              if (!selected.hasAccess) {
                setSearchError("Você ainda não tem código de acesso. Peça para a gestora.");
                return;
              }
              setEmployee(selected);
              setCodeError("");
              setStep("code");
            }}
          />
        )}
      </main>
    );
  }

  const isCurrentMonth = !data || data.month === data.currentMonth;
  const todayStatus: DayStatus = data?.today.status ?? "SEM_RESPOSTA";
  const todayLocked = Boolean(data?.today.locked || data?.today.lockedByManager || !online);

  return (
    <main className="mx-auto grid w-full max-w-[560px] gap-4 px-4 pb-[max(2.5rem,env(safe-area-inset-bottom))] pt-[max(1.25rem,env(safe-area-inset-top))]">
      <header className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <img src={logoGtf} alt="Grupo GTF" className="h-10 w-auto shrink-0" />
          <div className="min-w-0">
            <p className="truncate font-display text-lg font-bold leading-tight">Olá, {employee.name.split(" ")[0]}</p>
            {data && (
              <p className="text-sm text-muted">
                {data.employee.contractType} · {brl(data.unitPrice)} por almoço
              </p>
            )}
          </div>
        </div>
        <Button variant="outline" size="sm" onClick={() => logout()} aria-label="Sair">
          <LogOut size={16} /> Sair
        </Button>
      </header>

      {!online && (
        <p role="status" className="flex items-center gap-2 rounded-xl border border-danger/30 bg-danger/5 p-3 text-sm font-bold text-danger-ink">
          <WifiOff size={16} /> Sem internet: conecte para marcar o almoço.
        </p>
      )}

      <InstallAppCard />

      {/* Hoje */}
      <section className="rounded-2xl border border-line bg-surface p-5 shadow-[0_18px_48px_rgb(32_38_44/0.08)]">
        <p className="text-sm font-bold uppercase tracking-wide text-muted">
          Hoje · {data ? dayLabel(data.today.date) : "…"}
        </p>
        <h1 className="mt-1 font-display text-[1.6rem] font-bold leading-tight">Você pegou o almoço?</h1>

        <div className="mt-4 grid grid-cols-2 gap-3">
          <BigChoice
            active={todayStatus === "PEGUEI"}
            tone="yes"
            disabled={saving || todayLocked || !data}
            onClick={() => data && mark(data.today.date, "PEGUEI")}
            icon={<Utensils size={28} />}
            label="PEGUEI"
          />
          <BigChoice
            active={todayStatus === "NAO_PEGUEI"}
            tone="no"
            disabled={saving || todayLocked || !data}
            onClick={() => data && mark(data.today.date, "NAO_PEGUEI")}
            icon={<UtensilsCrossed size={28} />}
            label="NÃO PEGUEI"
          />
        </div>

        <p className="mt-3 text-center text-sm text-muted" aria-live="polite">
          {!online
            ? "Sem internet. Assim que conectar, é só tocar."
            : data?.today.locked
            ? "O mês está em conferência ou fechado: não dá mais para alterar. Se algo estiver errado, use “Isso está errado”."
            : data?.today.lockedByManager
            ? "A gestora ajustou o dia de hoje. Veja o motivo abaixo."
            : todayStatus === "SEM_RESPOSTA"
            ? "Toque em uma opção. Dá para trocar até o fim do dia."
            : "Marcou errado? É só tocar na outra opção."}
        </p>
      </section>

      {data && (
        <section className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-line bg-surface p-4">
          {isIOS() && !isStandalone() ? (
            <p className="text-sm text-muted">No iPhone, os lembretes funcionam com o app instalado na tela de início (iOS 16.4 ou mais novo).</p>
          ) : (
            <PushReminderToggle employeeId={data.employee.id} portalToken={token} />
          )}
        </section>
      )}

      {/* Resumo do mês */}
      <section className="rounded-2xl border border-line bg-surface p-5">
        <div className="flex items-center justify-between gap-2">
          <Button variant="ghost" size="icon" aria-label="Mês anterior" onClick={() => data && setMonth(shiftMonth(data.month, -1))}>
            <ChevronLeft />
          </Button>
          <div className="text-center">
            <p className="font-display text-lg font-bold">{data?.label ?? "…"}</p>
            {data?.cycleStatus === "REVIEW" && <span className="text-xs font-bold uppercase text-[#7a5d00] dark:text-gold">Em conferência pelo financeiro</span>}
            {data?.cycleStatus === "CLOSED" && <span className="text-xs font-bold uppercase text-teal-deep dark:text-teal-hover">Fechado</span>}
          </div>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Próximo mês"
            disabled={isCurrentMonth}
            onClick={() => data && setMonth(shiftMonth(data.month, 1))}
          >
            <ChevronRight />
          </Button>
        </div>

        {data && (
          <div className="mt-4 grid gap-3">
            <div className="grid grid-cols-3 gap-2 text-center">
              <Stat label="Peguei" value={String(data.totals.taken)} />
              <Stat label="Não peguei" value={String(data.totals.notTaken)} />
              <Stat label="Sem resposta" value={String(data.totals.noAnswer)} warn={data.totals.noAnswer > 0} />
            </div>
            <div className="rounded-xl bg-teal-bg p-4">
              <div className="flex items-baseline justify-between gap-3">
                <span className="font-bold text-teal-ink dark:text-teal-hover">Total descontado</span>
                <span className="font-display text-2xl font-bold text-teal-ink dark:text-teal-hover">{brl(data.totals.amount)}</span>
              </div>
              <p className="mt-1 text-sm text-teal-ink/80 dark:text-teal-hover/80">
                {data.totals.taken} almoço(s) × {brl(data.unitPrice)}
              </p>
              {data.totals.balance !== null && data.basketValue !== null && (
                <div className="mt-3 flex items-baseline justify-between gap-3 border-t border-teal/20 pt-3">
                  <span className="font-bold text-teal-ink dark:text-teal-hover">Saldo da cesta</span>
                  <span className="font-display text-xl font-bold text-teal-ink dark:text-teal-hover">
                    {brl(data.totals.balance)} <span className="text-sm font-normal">de {brl(data.basketValue)}</span>
                  </span>
                </div>
              )}
            </div>
          </div>
        )}
      </section>

      {/* Extrato dia a dia */}
      <section className="grid gap-2">
        <h2 className="px-1 font-display text-lg font-bold">Dia a dia</h2>
        {loading && !data && <p className="px-1 text-muted">Carregando…</p>}
        {data && data.days.length === 0 && (
          <p className="rounded-xl border border-dashed border-line p-5 text-center text-muted">Nenhum dia neste mês ainda.</p>
        )}
        {data?.days.map((day) => {
          const isToday = day.date === data.today.date;
          const canLateMark = !data.closed && !isToday && day.status === "SEM_RESPOSTA" && !day.managerEdit;
          return (
            <article key={day.date} className="rounded-xl border border-line bg-surface p-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="font-bold capitalize">{dayLabel(day.date)}{isToday ? " (hoje)" : ""}</p>
                  {day.amount > 0 && <p className="text-sm text-muted">Descontado {brl(day.amount)}</p>}
                </div>
                <StatusChip status={day.status} />
              </div>

              {day.note && <p className="mt-2 text-sm text-muted">Seu comentário: “{day.note}”</p>}

              {day.managerEdit && (
                <div className="mt-3 rounded-lg border border-gold-deep/40 bg-cream p-3 text-sm">
                  <p className="font-bold">Ajustado por {day.managerEdit.by ?? "gestora"}</p>
                  <p className="mt-0.5">Motivo: {day.managerEdit.reason}</p>
                </div>
              )}

              {day.dispute && (
                <div className="mt-3 rounded-lg border border-line bg-paper p-3 text-sm">
                  <p><span className="font-bold">Você disse:</span> {day.dispute.message}</p>
                  <p className="mt-1">
                    <span className="font-bold">Gestora:</span>{" "}
                    {day.dispute.response ?? <span className="text-muted">aguardando resposta</span>}
                  </p>
                </div>
              )}

              <div className="mt-3 flex flex-wrap gap-2">
                {canLateMark && (
                  <>
                    <Button size="sm" variant="outline" onClick={() => { setDialogText(""); setDialog({ kind: "late", date: day.date, status: "PEGUEI" }); }}>
                      Peguei
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => { setDialogText(""); setDialog({ kind: "late", date: day.date, status: "NAO_PEGUEI" }); }}>
                      Não peguei
                    </Button>
                  </>
                )}
                {!day.dispute && (
                  <Button size="sm" variant="ghost" className="text-danger-ink" onClick={() => { setDialogText(""); setDialog({ kind: "dispute", date: day.date }); }}>
                    <MessageSquareWarning size={15} /> Isso está errado
                  </Button>
                )}
              </div>
            </article>
          );
        })}
      </section>

      <Dialog open={dialog !== null} onOpenChange={(open) => { if (!open) setDialog(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {dialog?.kind === "dispute"
                ? "O que está errado?"
                : dialog?.status === "PEGUEI" ? "Marcar que peguei" : "Marcar que não peguei"}
            </DialogTitle>
            <DialogDescription>
              {dialog && <span className="capitalize">{dayLabel(dialog.date)}</span>}
              {dialog?.kind === "dispute"
                ? ". A gestora recebe sua mensagem e responde aqui."
                : ". Este dia já passou, por isso precisamos do motivo."}
            </DialogDescription>
          </DialogHeader>
          <textarea
            value={dialogText}
            onChange={(event) => setDialogText(event.target.value)}
            maxLength={500}
            rows={4}
            autoFocus
            placeholder={dialog?.kind === "dispute" ? "Ex.: eu peguei o almoço, mas aparece que não." : "Ex.: esqueci de marcar no dia."}
            className="w-full rounded-lg border border-line bg-surface p-3 text-ink focus:border-teal focus:outline-none"
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialog(null)}>Cancelar</Button>
            <Button onClick={submitDialog} disabled={saving}>{saving ? "Enviando…" : "Enviar"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </main>
  );
}

function BigChoice({
  active, tone, disabled, onClick, icon, label
}: {
  active: boolean;
  tone: "yes" | "no";
  disabled: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
}) {
  const palette = tone === "yes"
    ? active ? "border-success bg-success text-white" : "border-success/40 bg-surface text-[#1d7a45] dark:text-success hover:bg-success/10"
    : active ? "border-coral-deep bg-coral-deep text-white" : "border-coral/40 bg-surface text-coral-deep hover:bg-coral/10";
  return (
    <button
      type="button"
      aria-pressed={active}
      disabled={disabled}
      onClick={onClick}
      className={`grid min-h-[110px] place-items-center gap-1 rounded-2xl border-2 p-3 font-display text-lg font-bold transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${palette}`}
    >
      {icon}
      {label}
    </button>
  );
}

function Stat({ label, value, warn }: { label: string; value: string; warn?: boolean }) {
  return (
    <div className={`rounded-xl border p-3 ${warn ? "border-gold-deep/50 bg-cream" : "border-line bg-paper"}`}>
      <p className="font-display text-2xl font-bold">{value}</p>
      <p className="text-xs font-bold uppercase text-muted">{label}</p>
    </div>
  );
}
