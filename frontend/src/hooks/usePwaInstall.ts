// Detecta como o portal pode ser instalado neste aparelho (plano 004, Etapa 3).
//   installed      -> já está aberto como app (tela inicial)
//   prompt         -> Android/Chrome/Edge oferecem o botão "Instalar"
//   ios-safari     -> iPhone/iPad no Safari: instruções "Compartilhar → Adicionar à Tela de Início"
//   ios-other      -> iPhone em Chrome/Instagram/etc.: precisa abrir no Safari para instalar
//   android-manual -> Android sem o evento (ex.: Samsung Internet): menu do navegador
//   unsupported    -> desktop sem suporte: não mostrar nada
import { useCallback, useEffect, useState } from "react";

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

export type InstallPlatform = "installed" | "prompt" | "ios-safari" | "ios-other" | "android-manual" | "unsupported";

export function isStandalone() {
  if (typeof window === "undefined") return false;
  const nav = navigator as Navigator & { standalone?: boolean };
  return window.matchMedia?.("(display-mode: standalone)").matches || nav.standalone === true;
}

export function isIOS() {
  const ua = navigator.userAgent;
  return /iPad|iPhone|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

function isIOSSafari() {
  const ua = navigator.userAgent;
  return isIOS() && /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS|Instagram|FBAN|FBAV|Line\/|GSA\/|WhatsApp/.test(ua);
}

// O evento pode disparar antes do React montar: guardamos o primeiro.
let earlyPrompt: BeforeInstallPromptEvent | null = null;
if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    earlyPrompt = event as BeforeInstallPromptEvent;
  });
}

export function usePwaInstall() {
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(earlyPrompt);
  const [installed, setInstalled] = useState(isStandalone);

  useEffect(() => {
    const onPrompt = (event: Event) => {
      event.preventDefault();
      earlyPrompt = event as BeforeInstallPromptEvent;
      setDeferred(earlyPrompt);
    };
    const onInstalled = () => {
      earlyPrompt = null;
      setDeferred(null);
      setInstalled(true);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    const media = window.matchMedia?.("(display-mode: standalone)");
    const onMedia = () => setInstalled(isStandalone());
    media?.addEventListener?.("change", onMedia);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
      media?.removeEventListener?.("change", onMedia);
    };
  }, []);

  const install = useCallback(async () => {
    if (!deferred) return false;
    await deferred.prompt();
    const choice = await deferred.userChoice.catch(() => ({ outcome: "dismissed" as const }));
    earlyPrompt = null;
    setDeferred(null);
    return choice.outcome === "accepted";
  }, [deferred]);

  let platform: InstallPlatform;
  if (installed) platform = "installed";
  else if (deferred) platform = "prompt";
  else if (isIOSSafari()) platform = "ios-safari";
  else if (isIOS()) platform = "ios-other";
  else if (/Android/i.test(navigator.userAgent)) platform = "android-manual";
  else platform = "unsupported";

  return { platform, install };
}

export function useOnline() {
  const [online, setOnline] = useState(() => (typeof navigator === "undefined" ? true : navigator.onLine));
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, []);
  return online;
}
