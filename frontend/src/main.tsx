import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./research-layout.css";
import "./club-ledger.css";
import "./comparison-ledger.css";
import "./profile-ledger.css";
import "./explorer.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
