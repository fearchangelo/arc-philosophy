import { useState } from "react";
import { getLanguage, LANGUAGES, t, type Language } from "../i18n";
import { chooseLanguage } from "../lib/languagePreference";

// The app language: a globe + current language button (below Sign in with
// Google on the sign-in screen, and on the Profile card) that opens a
// "Language" sheet - one card per language, Confirm to apply. Applying
// saves it to the profile (lib/languagePreference.ts) and remounts the
// app in the new language (i18n's LanguageRoot).
export function LanguagePicker() {
  const current = getLanguage();
  const [open, setOpen] = useState(false);
  const [choice, setChoice] = useState<Language>(current);
  const currentName = LANGUAGES.find((l) => l.code === current)!.name;

  function close() {
    setOpen(false);
    setChoice(current);
  }

  return (
    <>
      <button
        type="button"
        className="language-button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
      >
        <svg className="language-globe" viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="12" cy="12" r="9" />
          <path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z" />
        </svg>
        <span className="language-name">{currentName}</span>
        <svg className="language-chevron" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M6 9l6 6 6-6" />
        </svg>
      </button>

      {open && (
        <div className="modal-backdrop" onClick={close}>
          <div
            className="modal-card language-sheet"
            role="dialog"
            aria-modal="true"
            aria-labelledby="language-sheet-title"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 id="language-sheet-title">{t("language.title")}</h3>
            <div
              className="language-options"
              role="radiogroup"
              aria-labelledby="language-sheet-title"
            >
              {LANGUAGES.map((l) => (
                <label
                  key={l.code}
                  className={`language-option${choice === l.code ? " selected" : ""}`}
                >
                  <input
                    type="radio"
                    name="language"
                    value={l.code}
                    checked={choice === l.code}
                    onChange={() => setChoice(l.code)}
                  />
                  <span lang={l.code}>
                    {l.name} {l.flags}
                  </span>
                </label>
              ))}
            </div>
            <button
              type="button"
              className="btn"
              onClick={() => {
                setOpen(false);
                void chooseLanguage(choice);
              }}
            >
              {t("common.confirm")}
            </button>
          </div>
        </div>
      )}
    </>
  );
}
