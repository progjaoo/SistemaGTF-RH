// Lista do restaurante para colar no grupo de WhatsApp: quem pegou e quem
// não pegou no dia. Só nomes e quantidade — nunca valores, contrato ou saldo.

const WEEKDAYS = ["domingo", "segunda-feira", "terça-feira", "quarta-feira", "quinta-feira", "sexta-feira", "sábado"];

export function fullDayLabel(dateKey: string) {
  const [year, month, day] = dateKey.split("-").map(Number);
  const weekday = WEEKDAYS[new Date(Date.UTC(year, month - 1, day)).getUTCDay()];
  return `${weekday}, ${String(day).padStart(2, "0")}/${String(month).padStart(2, "0")}/${year}`;
}

function sortNames(names: string[]) {
  return [...new Set(names.map((name) => name.trim()).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, "pt-BR", { sensitivity: "base" }));
}

export function buildRestaurantReport(dateKey: string, names: string[], notTakenNames: string[] = []) {
  const taken = sortNames(names);
  const notTaken = sortNames(notTakenNames).filter((name) => !taken.includes(name));

  const lines = [
    `*Almoços de ${fullDayLabel(dateKey)}* 🍽️`,
    "",
    `✅ *Pegaram (${taken.length})*`,
    ...(taken.length ? taken.map((name, index) => `${index + 1}. ${name}`) : ["Ninguém marcou que pegou o almoço neste dia."])
  ];
  if (notTaken.length) {
    lines.push("", `❌ *Não pegaram (${notTaken.length})*`, ...notTaken.map((name, index) => `${index + 1}. ${name}`));
  }
  lines.push("", "_Lista do Controle de Almoços – Grupo GTF_");
  return lines.join("\n");
}

export function whatsappShareUrl(text: string) {
  // Abre o WhatsApp (app ou web) para escolher o grupo; o texto já vai pronto.
  return `https://api.whatsapp.com/send?text=${encodeURIComponent(text)}`;
}
