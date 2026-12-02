// Cliente da API do modo simples (/api/simples).
import { API_BASE, ApiError } from "./api";

export type ContractType = "CLT" | "PJ";
export type DayStatus = "PEGUEI" | "NAO_PEGUEI" | "SEM_RESPOSTA";
export type MarkStatus = Exclude<DayStatus, "SEM_RESPOSTA">;

export type ManagerEdit = {
  at: string;
  by: string | null;
  reason: string | null;
  previousStatus?: "PENDING" | "PEGUEI" | "NAO_PEGUEI" | null;
};

export type CycleStatus = "OPEN" | "REVIEW" | "CLOSED";

export type MyMonth = {
  employee: { id: string; name: string; contractType: ContractType };
  month: string;
  currentMonth: string;
  label: string;
  cycleStatus: CycleStatus;
  closed: boolean;
  unitPrice: number;
  basketValue: number | null;
  today: { date: string; status: DayStatus; lockedByManager: boolean; locked: boolean };
  totals: { taken: number; notTaken: number; noAnswer: number; amount: number; balance: number | null };
  days: Array<{
    date: string;
    status: DayStatus;
    amount: number;
    note: string | null;
    markedAt: string | null;
    managerEdit: ManagerEdit | null;
    dispute: { id: string; status: "OPEN" | "RESOLVED"; message: string; response: string | null } | null;
  }>;
};

export type PendingCycle = {
  month: string;
  label: string;
  status: CycleStatus;
  dueDate: string;
  overdue: boolean;
  returnNote: string | null;
};

export type DayView = {
  date: string;
  isFuture: boolean;
  cycleStatus: CycleStatus;
  closed: boolean;
  openDisputes: number;
  pendingCycles: PendingCycle[];
  counts: { taken: number; notTaken: number; noAnswer: number };
  rows: Array<{
    employeeId: string;
    name: string;
    contractType: ContractType;
    expected: boolean;
    status: DayStatus;
    note: string | null;
    markedAt: string | null;
    managerEdit: ManagerEdit | null;
    amount: number;
  }>;
};

export type Settings = {
  cltPrice: number;
  pjPrice: number;
  basketValue: number | null;
  cycleStartDay: number;
  closeDueDays: number;
  restaurantName: string;
  alternationEnabled: boolean;
  alternationStartDate: string | null;
  compensationTarget: number | null;
  updatedAt: string;
};

export type RestaurantWeek = {
  weekStart: string;
  weekEnd: string;
  from: string;
  to: string;
  paysRestaurant: boolean;
  override: { reason: string; by: string | null } | null;
  meals: number;
  discounted: number;
  toRestaurant: number;
};

export type RestaurantBlock = {
  name: string;
  enabled: boolean;
  startDate: string | null;
  weeks: RestaurantWeek[];
  totals: { discounted: number; toRestaurant: number; compensation: number };
  accumulated: number;
  target: number | null;
  remaining: number | null;
};

export type MonthRow = {
  employeeId: string;
  name: string;
  registration: string | null;
  contractType: ContractType;
  contractConfirmed: boolean;
  active: boolean;
  taken: number;
  notTaken: number;
  noAnswer: number;
  unitPrice: number;
  prices: number[];
  amount: number;
  basketValue: number | null;
  balance: number | null;
  admittedInMonth: boolean;
  terminatedInMonth: boolean;
};

export type ChecklistItem = { code: string; label: string; people: Array<{ employeeId?: string; name: string; dates?: string[] }> };

export type MonthSummary = {
  month: string;
  currentMonth: string;
  label: string;
  startDate: string;
  endDate: string;
  ended: boolean;
  settings: { cltPrice: number; pjPrice: number; basketValue: number | null; cycleStartDay: number };
  days: string[];
  rows: MonthRow[];
  totals: { employees: number; taken: number; notTaken: number; noAnswer: number; amount: number; clt: number; pj: number };
  detail: Record<string, Record<string, { status: DayStatus; amount: number; expected: boolean }>>;
  restaurant?: RestaurantBlock;
  adjustments: Array<{ date: string; employeeId: string; name: string; from: string | null; to: string; reason: string | null; by: string | null; at: string }>;
  disputes: Array<{ date: string; name: string; message: string; status: "OPEN" | "RESOLVED"; response: string | null; resolvedBy: string | null }>;
  cycle: {
    status: CycleStatus;
    version: number;
    sentAt: string | null;
    sentByName: string | null;
    returnedAt: string | null;
    returnedByName: string | null;
    returnNote: string | null;
    dueDate: string;
    overdue: boolean;
  };
  approval: { version: number; approvedAt: string; approvedByName: string | null; sentByName: string | null; hash: string; selfApproved: boolean } | null;
  versions: Array<{
    version: number;
    approvedAt: string;
    approvedByName: string | null;
    sentByName: string | null;
    hash: string;
    selfApproved: boolean;
    reopenedAt: string | null;
    reopenedByName: string | null;
    reopenReason: string | null;
  }>;
  checklist: { ok: boolean; blockers: ChecklistItem[]; warnings: ChecklistItem[] } | null;
};

export type MonthListItem = {
  month: string;
  label: string;
  status: CycleStatus;
  version: number;
  sentAt: string | null;
  sentByName: string | null;
  approvedAt: string | null;
  approvedByName: string | null;
  dueDate: string;
};

export type Dispute = {
  id: string;
  employeeId: string;
  employeeName: string;
  date: string;
  message: string;
  status: "OPEN" | "RESOLVED";
  response: string | null;
  createdAt: string;
  resolvedAt: string | null;
  resolvedBy: string | null;
};

export type SimpleEmployee = {
  id: string;
  name: string;
  status: "ACTIVE" | "INACTIVE";
  contractType: ContractType;
  contractConfirmed: boolean;
  registration: string | null;
  scheduleType: "MON_FRI" | "MON_SUN" | "CUSTOM";
  portalAccess: "none" | "pending" | "active";
  lastPortalAccessAt: string | null;
};

async function call<T>(path: string, token: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set("Content-Type", "application/json");
  headers.set("Authorization", `Bearer ${token}`);
  const response = await fetch(`${API_BASE}/simples${path}`, { ...init, headers });
  if (!response.ok) {
    const body = await response.json().catch(() => ({ message: "Erro ao comunicar com o servidor." }));
    throw new ApiError(body.message ?? "Erro ao comunicar com o servidor.", response.status, body);
  }
  return response.json() as Promise<T>;
}

const post = (body: unknown): RequestInit => ({ method: "POST", body: JSON.stringify(body) });
const put = (body: unknown): RequestInit => ({ method: "PUT", body: JSON.stringify(body) });

export const simpleApi = {
  // Colaborador
  me: (token: string, month?: string) => call<MyMonth>(`/me${month ? `?month=${month}` : ""}`, token),
  pushTest: (token: string) =>
    call<{ devices: number; sent: number; removed: number; failed: Array<{ service: string; statusCode: number | null; message: string }> }>("/me/push-test", token, post({})),
  pushStatus: (token: string) =>
    call<{ configured: boolean; subscriptions: number; people: number; runs: Array<Record<string, unknown> & { at: string }> }>("/push-status", token),
  mark: (token: string, date: string, status: MarkStatus, note?: string) =>
    call<{ ok: true }>("/me/mark", token, post({ date, status, note })),
  dispute: (token: string, date: string, message: string) =>
    call<{ dispute: { id: string } }>("/me/disputes", token, post({ date, message })),

  // Equipe
  day: (token: string, date?: string) => call<DayView>(`/day${date ? `?date=${date}` : ""}`, token),
  managerMark: (token: string, employeeId: string, date: string, status: MarkStatus, reason: string) =>
    call<{ ok: true }>("/day/mark", token, post({ employeeId, date, status, reason })),
  disputes: (token: string, status: "OPEN" | "RESOLVED" = "OPEN") =>
    call<{ disputes: Dispute[] }>(`/disputes?status=${status}`, token),
  resolveDispute: (token: string, id: string, response: string) =>
    call<{ ok: true }>(`/disputes/${id}/resolve`, token, post({ response })),
  month: (token: string, month?: string) => call<MonthSummary>(`/month${month ? `?month=${month}` : ""}`, token),
  setRestaurantWeek: (token: string, weekStart: string, paysRestaurant: boolean, reason: string) =>
    call<{ ok: true }>(`/restaurant-weeks/${weekStart}`, token, put({ paysRestaurant, reason })),
  clearRestaurantWeek: (token: string, weekStart: string) =>
    call<{ ok: true }>(`/restaurant-weeks/${weekStart}`, token, { method: "DELETE" }),
  months: (token: string) => call<{ months: MonthListItem[] }>("/months", token),
  sendMonth: (token: string, month: string) => call<MonthSummary>("/month/send", token, post({ month })),
  approveMonth: (token: string, month: string) => call<MonthSummary>("/month/approve", token, post({ month })),
  returnMonth: (token: string, month: string, note: string) => call<MonthSummary>("/month/return", token, post({ month, note })),
  reopenMonth: (token: string, month: string, reason: string) => call<MonthSummary>("/month/reopen", token, post({ month, reason })),
  managerMarkBatch: (token: string, items: Array<{ employeeId: string; date: string }>, status: MarkStatus, reason: string) =>
    call<{ ok: true; done: number }>("/day/mark-batch", token, post({ items, status, reason })),
  confirmContracts: (token: string, ids: string[]) => call<{ ok: true; count: number }>("/employees/confirm-contracts", token, post({ ids })),
  settings: (token: string) => call<{ settings: Settings }>("/settings", token),
  saveSettings: (token: string, settings: Partial<Omit<Settings, "updatedAt">> & Pick<Settings, "cltPrice" | "pjPrice" | "basketValue">) =>
    call<{ settings: Settings }>("/settings", token, put(settings)),
  employees: (token: string) => call<{ employees: SimpleEmployee[] }>("/employees", token),
  createEmployee: (token: string, payload: { name: string; contractType: ContractType; scheduleType: "MON_FRI" | "MON_SUN"; registration?: string | null }) =>
    call<{ employee: { id: string; name: string }; code: string }>("/employees", token, post(payload)),
  updateEmployee: (token: string, id: string, payload: Partial<{ name: string; contractType: ContractType; status: "ACTIVE" | "INACTIVE"; scheduleType: "MON_FRI" | "MON_SUN"; registration: string | null }>) =>
    call<{ ok: true; repriced: number }>(`/employees/${id}`, token, put(payload)),
  newCode: (token: string, id: string) => call<{ employeeName: string; code: string }>(`/employees/${id}/code`, token, post({})),

  async downloadMonth(token: string, month: string, version?: number) {
    const response = await fetch(`${API_BASE}/simples/month/export?month=${month}${version ? `&version=${version}` : ""}`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    if (!response.ok) throw new Error("Não foi possível gerar a planilha.");
    const blob = await response.blob();
    const disposition = response.headers.get("content-disposition") ?? "";
    const filename = /filename="([^"]+)"/.exec(disposition)?.[1] ?? `almocos-${month}.xlsx`;
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(url);
  }
};

export const brl = (value: number) =>
  value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

export const WEEKDAYS = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];

export function dayLabel(dateKey: string) {
  const [year, month, day] = dateKey.split("-").map(Number);
  const weekday = WEEKDAYS[new Date(Date.UTC(year, month - 1, day)).getUTCDay()];
  return `${weekday}, ${String(day).padStart(2, "0")}/${String(month).padStart(2, "0")}`;
}

export function shiftMonth(month: string, delta: number) {
  const [year, monthNumber] = month.split("-").map(Number);
  const date = new Date(Date.UTC(year, monthNumber - 1 + delta, 1));
  return date.toISOString().slice(0, 7);
}

export function shiftDay(dateKey: string, delta: number) {
  const date = new Date(`${dateKey}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + delta);
  return date.toISOString().slice(0, 10);
}

export const CYCLE_LABEL: Record<CycleStatus, string> = {
  OPEN: "Aberto",
  REVIEW: "Em conferência com o financeiro",
  CLOSED: "Fechado"
};

export function brDate(dateKey: string) {
  return dateKey.split("-").reverse().join("/");
}

export function brDateTime(iso: string | null) {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
}
