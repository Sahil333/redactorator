import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/atkinson-hyperlegible-next";
import { AccountGate } from "./account/AccountGate";
import { App } from "./App";
import "./styles.css";
import { startTheme } from "./theme";
import { canRunHere, UnsupportedBrowser } from "./UnsupportedBrowser";

startTheme();

const root = document.getElementById("root");
if (root === null) throw new Error("index.html has no #root element");

createRoot(root).render(
  <StrictMode>
    {canRunHere() ? (
      <AccountGate>
        <App />
      </AccountGate>
    ) : (
      <UnsupportedBrowser />
    )}
  </StrictMode>,
);
