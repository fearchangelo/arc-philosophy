import { useEffect, useId, useRef, useState, type InputHTMLAttributes } from "react";
import { t } from "../i18n";
import { LineIcon } from "./LineIcon";

// A password field with the standard show/hide toggle: an eye button
// inside the field, labeled for screen readers, hidden by default and
// hidden again on submit (so the browser's password manager sees a
// password field, and it isn't left on screen). Each field toggles on
// its own - showing the password doesn't reveal its confirmation.
export function PasswordInput(props: Omit<InputHTMLAttributes<HTMLInputElement>, "type">) {
  const [visible, setVisible] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const id = useId();

  useEffect(() => {
    const form = input.current?.form;
    if (!form) return;
    const hide = () => setVisible(false);
    form.addEventListener("submit", hide);
    return () => form.removeEventListener("submit", hide);
  }, []);

  return (
    <span className="password-field">
      <input
        {...props}
        id={props.id ?? id}
        ref={input}
        type={visible ? "text" : "password"}
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
      />
      <button
        type="button"
        className="password-toggle"
        aria-label={visible ? t("auth.hidePassword") : t("auth.showPassword")}
        aria-pressed={visible}
        aria-controls={props.id ?? id}
        // Keep focus (and the caret) in the field when toggling by mouse.
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setVisible((v) => !v)}
      >
        <LineIcon name={visible ? "eyeOff" : "eye"} />
      </button>
    </span>
  );
}
