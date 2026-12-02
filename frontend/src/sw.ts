/// <reference lib="webworker" />
import { clientsClaim } from "workbox-core";
import { cleanupOutdatedCaches, createHandlerBoundToURL, precacheAndRoute } from "workbox-precaching";
import { NavigationRoute, registerRoute } from "workbox-routing";

declare const self: ServiceWorkerGlobalScope;

// Atualização automática (plano 004, D5): a versão nova assume na hora.
self.skipWaiting();
clientsClaim();

precacheAndRoute(self.__WB_MANIFEST);
cleanupOutdatedCaches();

// Sem internet, qualquer tela do app abre a partir do index.html em cache
// (o portal mostra o aviso "Sem internet"). A API nunca entra aqui.
registerRoute(new NavigationRoute(createHandlerBoundToURL("index.html"), { denylist: [/\/api\//] }));

// API nunca cacheada (regra que existia no generateSW; no modo
// injectManifest ela precisa ser explícita): só documentos do portal.
registerRoute(
  ({ url }) => url.pathname.includes("/api/"),
  async ({ request }) => fetch(request)
);

self.addEventListener("push", (event) => {
  // Nunca falhar aqui: no iPhone, um push recebido sem notificação exibida
  // faz o sistema cancelar a inscrição. Mensagem ilegível vira o texto padrão.
  let data: { title?: string; body?: string; tag?: string; url?: string } = {};
  try {
    data = event.data?.json() ?? {};
  } catch {
    data = { body: event.data?.text() || undefined };
  }
  event.waitUntil(
    self.registration.showNotification(data.title ?? "Hora do almoço 🍽️", {
      body: data.body ?? "Marque se você pegou ou não pegou o almoço de hoje.",
      icon: "pwa-192.png",
      badge: "pwa-192.png",
      vibrate: [200, 100, 200],
      tag: data.tag ?? "lunch-reminder",
      renotify: true,
      data: { url: data.url ?? "/colaborador/" }
    } as NotificationOptions)
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = (event.notification.data as { url?: string } | undefined)?.url ?? "/colaborador/";
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const client of windows) {
        if ("focus" in client) {
          await client.focus();
          if ("navigate" in client) await (client as WindowClient).navigate(url);
          return;
        }
      }
      await self.clients.openWindow(url);
    })()
  );
});
