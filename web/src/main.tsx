import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { App } from "./App";
import { initLanguage, LanguageRoot } from "./i18n";
import "./index.css";

// The app's language has to be loaded before anything renders - every
// screen reads its text through i18n's t().
void initLanguage().then(() => {
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <BrowserRouter>
        <LanguageRoot>
          <App />
        </LanguageRoot>
      </BrowserRouter>
    </StrictMode>,
  );
});
