import React from "react";
import ReactDOM from "react-dom/client";
import { registerSW } from "virtual:pwa-register";
import App from "./App";
import { applyTheme, resolveInitialTheme } from "./hooks/useTheme";
import "./index.css";

// Aplica o tema salvo/sistema no boot (antes do render) para cobrir o portal.
applyTheme(resolveInitialTheme());

// Service worker do PWA: com autoUpdate, a versão nova é aplicada sozinha e a
// tela recarrega quando o novo SW assume (plano 004, Etapa 6).
const updateSW = registerSW({
  immediate: true,
  onNeedRefresh() {
    void updateSW(true);
  }
});

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
