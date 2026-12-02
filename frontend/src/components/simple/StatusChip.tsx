import type { DayStatus } from "../../simpleApi";

const STYLES: Record<DayStatus, { label: string; className: string }> = {
  PEGUEI: { label: "Peguei", className: "bg-success/15 text-[#1d7a45] dark:text-success border-success/30" },
  NAO_PEGUEI: { label: "Não peguei", className: "bg-coral/15 text-coral-deep border-coral/30" },
  SEM_RESPOSTA: { label: "Sem resposta", className: "bg-gold-soft/40 text-[#7a5d00] dark:text-gold border-gold-deep/40" }
};

export function StatusChip({ status, labels }: { status: DayStatus; labels?: Partial<Record<DayStatus, string>> }) {
  const style = STYLES[status];
  return (
    <span className={`inline-flex shrink-0 items-center rounded-full border px-3 py-1 text-xs font-bold uppercase ${style.className}`}>
      {labels?.[status] ?? style.label}
    </span>
  );
}
