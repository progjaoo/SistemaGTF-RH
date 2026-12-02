// Funcionários: nome, CLT/PJ e código de acesso. Só o essencial.
import { useCallback, useEffect, useState } from "react";
import { KeyRound, Printer, UserPlus } from "lucide-react";
import QRCode from "qrcode";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { simpleApi, type ContractType, type SimpleEmployee } from "../../simpleApi";

const ACCESS_LABEL = { none: "Sem código", pending: "Código entregue, nunca entrou", active: "Usando o portal" };

export function PeopleTab({ token }: { token: string }) {
  const [employees, setEmployees] = useState<SimpleEmployee[]>([]);
  const [name, setName] = useState("");
  const [contractType, setContractType] = useState<ContractType>("CLT");
  const [weekend, setWeekend] = useState(false);
  const [registration, setRegistration] = useState("");
  const [issued, setIssued] = useState<{ name: string; code: string } | null>(null);
  const [qr, setQr] = useState("");
  const portalUrl = `${window.location.origin}/colaborador/`;

  useEffect(() => {
    if (!issued) return;
    QRCode.toDataURL(portalUrl, { margin: 1, width: 320, color: { dark: "#145e59", light: "#ffffff" } })
      .then(setQr)
      .catch(() => setQr(""));
  }, [issued, portalUrl]);

  // Cartão para imprimir e entregar: nome, QR, código e como instalar.
  function printCard() {
    if (!issued) return;
    const popup = window.open("", "_blank", "width=480,height=640");
    if (!popup) {
      toast.error("O navegador bloqueou a janela de impressão.");
      return;
    }
    const escape = (value: string) => value.replace(/[&<>"]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[char]!));
    popup.document.write(`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Acesso ao almoço</title>
<style>body{font-family:system-ui,sans-serif;margin:24px;color:#20262c}.card{border:2px dashed #1E8C86;border-radius:16px;padding:20px;max-width:360px;margin:auto;text-align:center}
h1{font-size:20px;margin:0 0 4px}.code{font-size:34px;font-weight:700;letter-spacing:.3em;color:#145e59;margin:10px 0}img{width:200px;height:200px}
ol{text-align:left;font-size:13px;padding-left:18px}small{color:#68717c;word-break:break-all}</style></head><body><div class="card">
<h1>Controle de Almoços</h1><div>${escape(issued.name)}</div>${qr ? `<img src="${qr}" alt="QR code do portal">` : ""}
<small>${escape(portalUrl)}</small><div>Seu código:</div><div class="code">${escape(issued.code)}</div>
<ol><li>Aponte a câmera para o QR code.</li><li><b>Android:</b> toque em <b>Instalar app</b>. <b>iPhone:</b> no Safari, Compartilhar → <b>Adicionar à Tela de Início</b>.</li>
<li>Abra pelo ícone <b>GTF Almoço</b>, procure seu nome e digite o código.</li></ol></div>
<script>window.onload=function(){window.print()}</script></body></html>`);
    popup.document.close();
  }
  const [showInactive, setShowInactive] = useState(false);

  const load = useCallback(async () => {
    try {
      setEmployees((await simpleApi.employees(token)).employees);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível carregar.");
    }
  }, [token]);

  useEffect(() => { void load(); }, [load]);

  async function create(event: React.FormEvent) {
    event.preventDefault();
    try {
      const result = await simpleApi.createEmployee(token, {
        name, contractType, scheduleType: weekend ? "MON_SUN" : "MON_FRI", registration: registration.trim() || null
      });
      setIssued({ name: result.employee.name, code: result.code });
      setName("");
      setRegistration("");
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível cadastrar.");
    }
  }

  async function update(id: string, payload: Parameters<typeof simpleApi.updateEmployee>[2]) {
    try {
      const result = await simpleApi.updateEmployee(token, id, payload);
      await load();
      toast.success(result.repriced ? `Salvo. ${result.repriced} almoço(s) de meses abertos recalculado(s) com o novo valor.` : "Salvo.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível salvar.");
    }
  }

  async function newCode(employee: SimpleEmployee) {
    try {
      const result = await simpleApi.newCode(token, employee.id);
      setIssued({ name: result.employeeName, code: result.code });
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível gerar o código.");
    }
  }

  const visible = employees.filter((employee) => showInactive || employee.status === "ACTIVE");

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <form onSubmit={create} className="grid gap-3 rounded-xl border border-line bg-surface p-4 sm:grid-cols-[1fr_auto_auto_auto_auto] sm:items-end">
        <label className="grid gap-1 text-sm font-bold text-muted">
          Nome do novo funcionário
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            required
            minLength={2}
            className="min-h-10 rounded-lg border border-line bg-surface px-3 text-base font-normal text-ink focus:border-teal focus:outline-none"
          />
        </label>
        <label className="grid gap-1 text-sm font-bold text-muted">
          Matrícula (opcional)
          <input
            value={registration}
            onChange={(event) => setRegistration(event.target.value)}
            maxLength={30}
            className="min-h-10 w-32 rounded-lg border border-line bg-surface px-3 text-base font-normal text-ink focus:border-teal focus:outline-none"
          />
        </label>
        <label className="grid gap-1 text-sm font-bold text-muted">
          Tipo
          <select
            value={contractType}
            onChange={(event) => setContractType(event.target.value as ContractType)}
            className="min-h-10 rounded-lg border border-line bg-surface px-3 text-base text-ink"
          >
            <option value="CLT">CLT</option>
            <option value="PJ">PJ</option>
          </select>
        </label>
        <label className="flex min-h-10 items-center gap-2 text-sm font-bold text-muted">
          <input type="checkbox" checked={weekend} onChange={(event) => setWeekend(event.target.checked)} className="h-4 w-4 accent-teal-deep" />
          Trabalha fim de semana
        </label>
        <Button type="submit"><UserPlus size={16} /> Cadastrar</Button>
      </form>

      {employees.some((employee) => employee.status === "ACTIVE" && !employee.contractConfirmed) && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-gold-deep/50 bg-cream p-4">
          <p className="text-sm font-bold">
            {employees.filter((employee) => employee.status === "ACTIVE" && !employee.contractConfirmed).length} funcionário(s) com o tipo CLT/PJ ainda não confirmado.
            Confira a coluna Tipo antes de confirmar.
          </p>
          <Button
            size="sm"
            onClick={() => simpleApi.confirmContracts(token, employees.filter((employee) => employee.status === "ACTIVE" && !employee.contractConfirmed).map((employee) => employee.id))
              .then(load).then(() => toast.success("Tipos confirmados.")).catch((e) => toast.error(e.message))}
          >
            Conferi, confirmar todos
          </Button>
        </div>
      )}

      <label className="flex items-center gap-2 text-sm font-bold text-muted">
        <input type="checkbox" checked={showInactive} onChange={(event) => setShowInactive(event.target.checked)} className="h-4 w-4 accent-teal-deep" />
        Mostrar desligados
      </label>

      <section className="relative overflow-x-auto rounded-xl border border-line bg-surface">
        <table className="w-full min-w-[760px] border-collapse text-left">
          <thead>
            <tr className="border-b border-line text-xs uppercase text-muted">
              <th className="px-3 py-3">Nome</th>
              <th className="px-3 py-3">Matrícula</th>
              <th className="px-3 py-3">Tipo</th>
              <th className="px-3 py-3">Portal</th>
              <th className="px-3 py-3 text-right">Ações</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((employee) => (
              <tr key={employee.id} className={`border-b border-line last:border-0 ${employee.status === "INACTIVE" ? "opacity-60" : ""}`}>
                <td className="px-3 py-2.5 font-bold">{employee.name}</td>
                <td className="px-3 py-2.5">
                  <input
                    aria-label={`Matrícula de ${employee.name}`}
                    defaultValue={employee.registration ?? ""}
                    maxLength={30}
                    onBlur={(event) => {
                      const value = event.target.value.trim();
                      if (value !== (employee.registration ?? "")) void update(employee.id, { registration: value || null });
                    }}
                    className="min-h-9 w-24 rounded-lg border border-line bg-surface px-2"
                  />
                </td>
                <td className="px-3 py-2.5">
                  <select
                    aria-label={`Tipo de contrato de ${employee.name}`}
                    value={employee.contractType}
                    onChange={(event) => update(employee.id, { contractType: event.target.value as ContractType })}
                    className="min-h-9 rounded-lg border border-line bg-surface px-2"
                  >
                    <option value="CLT">CLT</option>
                    <option value="PJ">PJ</option>
                  </select>
                  {!employee.contractConfirmed && employee.status === "ACTIVE" && (
                    <button
                      type="button"
                      onClick={() => simpleApi.confirmContracts(token, [employee.id]).then(load).then(() => toast.success("Tipo confirmado.")).catch((e) => toast.error(e.message))}
                      className="ml-2 rounded-full border border-gold-deep/50 bg-cream px-2 py-1 text-xs font-bold"
                      title="O tipo de contrato precisa ser confirmado antes de enviar o mês"
                    >
                      Confirmar
                    </button>
                  )}
                </td>
                <td className="px-3 py-2.5 text-sm text-muted">{ACCESS_LABEL[employee.portalAccess]}</td>
                <td className="px-3 py-2.5">
                  <div className="flex justify-end gap-2">
                    <Button size="sm" variant="outline" onClick={() => newCode(employee)}>
                      <KeyRound size={14} /> {employee.portalAccess === "none" ? "Gerar código" : "Novo código"}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => update(employee.id, { status: employee.status === "ACTIVE" ? "INACTIVE" : "ACTIVE" })}
                    >
                      {employee.status === "ACTIVE" ? "Desligar" : "Reativar"}
                    </Button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <Dialog open={issued !== null} onOpenChange={(open) => { if (!open) setIssued(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Código de {issued?.name}</DialogTitle>
            <DialogDescription>
              Entregue este código para a pessoa. Ele não aparece de novo; se perder, gere outro.
            </DialogDescription>
          </DialogHeader>
          <p className="rounded-xl bg-teal-bg py-5 text-center font-display text-4xl font-bold tracking-[0.3em] text-teal-ink dark:text-teal-hover">{issued?.code}</p>
          <div className="flex items-center gap-4">
            {qr && <img src={qr} alt="QR code do portal do colaborador" className="h-32 w-32 rounded-lg border border-line" />}
            <p className="text-sm text-muted">
              A pessoa aponta a câmera para o QR code (ou abre <strong className="break-all">{portalUrl}</strong>), instala o app, procura o nome e digita o código.
            </p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={printCard}><Printer size={16} /> Imprimir cartão</Button>
            <Button onClick={() => setIssued(null)}>Pronto</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
