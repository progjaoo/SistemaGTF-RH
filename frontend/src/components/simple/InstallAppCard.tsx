// Cartão "Instale o app" do portal: botão no Android, passo a passo no iPhone.
import { useState } from "react";
import { Download, PlusSquare, Share, Smartphone, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { usePwaInstall } from "../../hooks/usePwaInstall";

const DISMISS_KEY = "gtf-install-dismissed-until";

function readDismissed() {
  try {
    return Number(localStorage.getItem(DISMISS_KEY) ?? 0) > Date.now();
  } catch {
    return false;
  }
}

function dismissFor7Days() {
  try {
    localStorage.setItem(DISMISS_KEY, String(Date.now() + 7 * 86_400_000));
  } catch {
    /* sem armazenamento: some só nesta visita */
  }
}

export function InstallAppCard({ beforeLogin = false }: { beforeLogin?: boolean }) {
  const { platform, install } = usePwaInstall();
  const [hidden, setHidden] = useState(readDismissed);

  if (hidden || platform === "installed" || platform === "unsupported") return null;

  return (
    <section
      aria-label="Instalar o app"
      className="relative w-full rounded-2xl border border-teal/30 bg-teal-bg p-4 text-teal-ink dark:text-teal-hover"
    >
      <button
        type="button"
        aria-label="Agora não"
        onClick={() => { dismissFor7Days(); setHidden(true); }}
        className="absolute right-2 top-2 grid h-9 w-9 place-items-center rounded-lg hover:bg-teal/10"
      >
        <X size={18} />
      </button>
      <p className="flex items-center gap-2 pr-8 font-display text-lg font-bold">
        <Smartphone size={20} /> Instale o app no celular
      </p>

      {platform === "prompt" && (
        <>
          <p className="mt-1 text-sm">Fica na tela inicial e abre direto, sem procurar o link.</p>
          <Button className="mt-3 w-full" onClick={() => void install()}>
            <Download size={16} /> Instalar app
          </Button>
        </>
      )}

      {platform === "android-manual" && (
        <p className="mt-1 text-sm">
          Toque no menu do navegador <strong>⋮</strong> e escolha <strong>Instalar app</strong> ou <strong>Adicionar à tela inicial</strong>.
        </p>
      )}

      {platform === "ios-safari" && (
        <ol className="mt-2 grid gap-2 text-sm">
          <Step n={1}>
            Toque em <Share size={15} className="inline align-[-2px]" aria-label="Compartilhar" /> <strong>Compartilhar</strong> (na barra do Safari).
          </Step>
          <Step n={2}>
            Escolha <PlusSquare size={15} className="inline align-[-2px]" aria-hidden /> <strong>Adicionar à Tela de Início</strong>.
          </Step>
          <Step n={3}>
            Abra pelo ícone <strong>GTF Almoço</strong>{beforeLogin ? " e entre com seu código por lá." : "."}
          </Step>
          {beforeLogin && (
            <li className="rounded-lg bg-surface/70 p-2 text-xs text-ink">
              No iPhone, o login feito aqui no Safari não passa para o app. Instale primeiro e entre pelo ícone.
            </li>
          )}
        </ol>
      )}

      {platform === "ios-other" && (
        <p className="mt-1 text-sm">
          No iPhone, só dá para instalar pelo <strong>Safari</strong>. Copie este link e abra no Safari:
          <br />
          <strong className="break-all">{window.location.origin}/colaborador/</strong>
        </p>
      )}
    </section>
  );
}

function Step({ n, children }: { n: number; children: React.ReactNode }) {
  return (
    <li className="flex items-start gap-2">
      <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-teal-deep text-xs font-bold text-white">{n}</span>
      <span className="pt-0.5">{children}</span>
    </li>
  );
}
