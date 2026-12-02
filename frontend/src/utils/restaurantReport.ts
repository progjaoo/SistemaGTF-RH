// Lista do restaurante: quem pegou o almoço no dia, para colar no grupo de
// WhatsApp. Só nomes e quantidade — nunca valores, tipo de contrato ou saldo.

const WEEKDAYS = ["domingo", "segunda-feira", "terça-feira", "quarta-feira", "quinta-feira", "sexta-feira", "sábado"];

export function fullDayLabel(dateKey: string) {
  const [year, month, day] = dateKey.split("-").map(Number);
  const weekday = WEEKDAYS[new Date(Date.UTC(year, month - 1, day)).getUTCDay()];
  return `${weekday}, ${String(day).padStart(2, "0")}/${String(month).padStart(2, "0")}/${year}`;
}

export function buildRestaurantReport(dateKey: string, names: string[]) {
  const sorted = [...new Set(names.map((name) => name.trim()).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, "pt-BR", { sensitivity: "base" }));

  const lines = [
    `*Almoços de ${fullDayLabel(dateKey)}* 🍽️`,
    sorted.length === 1 ? "1 pessoa pegou o almoço:" : `${sorted.length} pessoas pegaram o almoço:`,
    "",
    ...sorted.map((name, index) => `${index + 1}. ${name}`)
  ];
  if (sorted.length === 0) lines.push("Ninguém marcou que pegou o almoço neste dia.");
  lines.push("", "_Lista do Controle de Almoços – Grupo GTF_");
  return lines.join("\n");
}

export function whatsappShareUrl(text: string) {
  // Abre o WhatsApp (app ou web) para escolher o grupo; o texto já vai pronto.
  return `https://api.whatsapp.com/send?text=${encodeURIComponent(text)}`;
}
