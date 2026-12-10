import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./shell/App";
import { prepareApp } from "./shell/boot";
import "./styles/tokens.css";
import "./ui/ui.css";
import "./presentation/presentation.css";
import "./themes/fx/fx.css";

async function start() {
  // A demo build ("vite --mode demo") runs in a browser against an in-memory backend; the
  // import is dropped from normal builds.
  if (import.meta.env.MODE === "demo") await import("./demo/mockBackend").then((m) => m.installMockBackend());
  const props = await prepareApp();
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <App {...props} />
    </StrictMode>,
  );
}

void start();
