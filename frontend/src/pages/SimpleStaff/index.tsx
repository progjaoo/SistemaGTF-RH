// Painel simples da equipe. Gestora: Hoje / Mês / Contestações / Funcionários /
// Configurações. Financeiro: só Mês (leitura + planilha).
import { useCallback, useEffect, useState } from "react";
import { LogOut, Settings2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import logoGtf from "../../images/logogtf.png";
import type { Session } from "../../types";
import { dateKeyInSaoPaulo } from "../../utils/date";
import { simpleApi } from "../../simpleApi";
import { DisputesTab } from "./DisputesTab";
import { MonthTab } from "./MonthTab";
import { PeopleTab } from "./PeopleTab";
import { SettingsTab } from "./SettingsTab";
import { TodayTab } from "./TodayTab";

type TabId = "today" | "month" | "disputes" | "people" | "settings";

export default function SimpleStaffApp({
  session, onLogout, onAdvanced
}: {
  session: Session;
  onLogout: () => void;
  onAdvanced?: () => void;
}) {
  const role = session.user.role;
  const isFinance = role === "FINANCEIRO";
  const [tab, setTab] = useState<TabId>(isFinance ? "month" : "today");
  const [openDisputes, setOpenDisputes] = useState(0);
  const [monthToOpen, setMonthToOpen] = useState<string | undefined>(undefined);
  const today = dateKeyInSaoPaulo();

  const refreshDisputes = useCallback(() => {
    if (isFinance) return;
    simpleApi.disputes(session.token, "OPEN")
      .then(({ disputes }) => setOpenDisputes(disputes.length))
      .catch(() => undefined);
  }, [isFinance, session.token]);

  useEffect(() => { refreshDisputes(); }, [refreshDisputes, tab]);

  const tabs: Array<{ id: TabId; label: string; badge?: number }> = isFinance
    ? [{ id: "month", label: "Fechamento do mês" }]
    : [
        { id: "today", label: "Hoje" },
        { id: "month", label: "Mês" },
        { id: "disputes", label: "Contestações", badge: openDisputes },
        { id: "people", label: "Funcionários" },
        { id: "settings", label: "Configurações" }
      ];

  return (
    <div className="min-h-[100dvh]">
      <header className="sticky top-0 z-10 border-b border-line bg-surface/95 backdrop-blur">
        <div className="mx-auto flex max-w-[1100px] items-center justify-between gap-3 px-4 py-3">
          <div className="flex min-w-0 items-center gap-3">
            <img src={logoGtf} alt="Grupo GTF" className="h-9 w-auto" />
            <div className="min-w-0">
              <p className="truncate font-display text-lg font-bold leading-tight">Controle de Almoços</p>
              <p className="truncate text-xs text-muted">{session.user.name} · {isFinance ? "Financeiro" : role === "GESTORA" ? "Gestora" : role}</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {onAdvanced && (
              <Button variant="ghost" size="sm" onClick={onAdvanced} title="Telas completas do sistema antigo">
                <Settings2 size={15} /> <span className="max-sm:hidden">Modo completo</span>
              </Button>
            )}
            <Button variant="outline" size="sm" onClick={onLogout}><LogOut size={15} /> Sair</Button>
          </div>
        </div>
        {tabs.length > 1 && (
          <nav className="mx-auto flex max-w-[1100px] gap-1 overflow-x-auto px-4" aria-label="Seções">
            {tabs.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                aria-current={tab === item.id ? "page" : undefined}
                className={`relative shrink-0 border-b-[3px] px-3 py-2.5 text-sm font-bold transition-colors ${
                  tab === item.id ? "border-teal-deep text-teal-deep" : "border-transparent text-muted hover:text-ink"
                }`}
              >
                {item.label}
                {item.badge ? (
                  <span className="ml-1.5 rounded-full bg-danger px-1.5 py-0.5 text-[0.7rem] text-white">{item.badge}</span>
                ) : null}
              </button>
            ))}
          </nav>
        )}
      </header>

      <main className="mx-auto max-w-[1100px] px-4 py-5">
        {tab === "today" && (
          <TodayTab token={session.token} today={today} onOpenDisputes={() => setTab("disputes")} onOpenMonth={(month) => { setMonthToOpen(month); setTab("month"); }} />
        )}
        {tab === "month" && (
          <MonthTab
            key={monthToOpen ?? "current"}
            initialMonth={monthToOpen}
            token={session.token}
            mode={isFinance ? "finance" : "manager"}
            canApprove={isFinance || role === "RH" || role === "ADMIN"}
            canReopen={role === "RH" || role === "ADMIN"}
            onNavigate={isFinance ? undefined : (target) => setTab(target)}
          />
        )}
        {tab === "disputes" && <DisputesTab token={session.token} onChanged={refreshDisputes} />}
        {tab === "people" && <PeopleTab token={session.token} />}
        {tab === "settings" && <SettingsTab token={session.token} />}
      </main>
    </div>
  );
}
