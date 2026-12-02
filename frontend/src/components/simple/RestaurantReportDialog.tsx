// Janela "Lista para o restaurante": prévia do texto + copiar / WhatsApp.
import { useMemo, useState } from "react";
import { Check, Copy, MessageCircle, Share2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { buildRestaurantReport, fullDayLabel, whatsappShareUrl } from "../../utils/restaurantReport";

export function RestaurantReportDialog({
  open, onOpenChange, date, names, notTakenNames, noAnswer, isToday
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  date: string;
  names: string[];
  notTakenNames: string[];
  noAnswer: number;
  isToday: boolean;
}) {
  const text = useMemo(() => buildRestaurantReport(date, names, notTakenNames), [date, names, notTakenNames]);
  const [copied, setCopied] = useState(false);
  const canShare = typeof navigator !== "undefined" && "share" in navigator && navigator.maxTouchPoints > 0;

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      toast.success("Lista copiada. É só colar no grupo do WhatsApp.");
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      toast.error("Não foi possível copiar. Selecione o texto e copie manualmente.");
    }
  }

  async function share() {
    try {
      await navigator.share({ text });
    } catch {
      /* a pessoa cancelou o compartilhamento */
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Lista para o restaurante</DialogTitle>
          <DialogDescription>
            Quem pegou e quem não pegou o almoço em {fullDayLabel(date)}. Só nomes, sem valores.
          </DialogDescription>
        </DialogHeader>

        {noAnswer > 0 && (
          <p className="rounded-lg border border-gold-deep/50 bg-cream p-3 text-sm font-bold text-[#7a5d00] dark:text-gold">
            {noAnswer} pessoa(s) ainda sem resposta não aparecem na lista.
            {isToday ? " Se possível, resolva na aba Hoje antes de enviar." : ""}
          </p>
        )}

        <pre
          aria-label="Prévia da mensagem"
          className="max-h-[45vh] overflow-auto whitespace-pre-wrap break-words rounded-lg border border-line bg-paper p-3 font-sans text-sm text-ink"
        >
          {text}
        </pre>

        <DialogFooter className="flex-wrap gap-2">
          <Button variant="outline" onClick={copy}>
            {copied ? <Check size={16} /> : <Copy size={16} />} {copied ? "Copiado" : "Copiar texto"}
          </Button>
          {canShare && (
            <Button variant="outline" onClick={share}>
              <Share2 size={16} /> Compartilhar
            </Button>
          )}
          <Button asChild>
            <a href={whatsappShareUrl(text)} target="_blank" rel="noopener noreferrer">
              <MessageCircle size={16} /> Enviar no WhatsApp
            </a>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
