import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { App } from "./App";
import { initLanguage, LanguageRoot, pendingLanguage } from "./i18n";
import { savedLanguage } from "./lib/languagePreference";
import "./index.css";

// The app's language has to be loaded before anything renders - every
// screen reads its text through i18n's t().
// A language picked on the sign-in screen this visit wins; otherwise the
// one saved on the profile.
void (async () => {
  await initLanguage(pendingLanguage() ?? (await savedLanguage()));
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <BrowserRouter>
        <LanguageRoot>
          <App />
        </LanguageRoot>
      </BrowserRouter>
    </StrictMode>,
  );
})();
