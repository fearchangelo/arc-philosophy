import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { AppleSignInCanceled, APPLE_SIGNIN_AVAILABLE, signInWithApple } from "../lib/apple-auth";
import { navigateAfterSignIn } from "../lib/auth";
import { t } from "../i18n";

// "Sign in with Apple" in the iOS app (lib/apple-auth.ts); renders nothing
// elsewhere. Apple's white-with-outline button style is what .btn outline
// already looks like, with Apple's logo in front as its guidelines ask.
export function AppleSignInButton({ onError }: { onError: (message: string | null) => void }) {
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  if (!APPLE_SIGNIN_AVAILABLE) return null;

  async function handleClick() {
    onError(null);
    setBusy(true);
    try {
      await signInWithApple();
      await navigateAfterSignIn(navigate);
    } catch (err) {
      if (!(err instanceof AppleSignInCanceled)) {
        onError(err instanceof Error ? err.message : t("auth.couldNotStartSignIn"));
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <button className="btn outline" type="button" onClick={handleClick} disabled={busy}>
      <svg width="14" height="17" viewBox="0 0 814 1000" aria-hidden="true" fill="currentColor">
        <path d="M788 341c-6 4-108 62-108 190 0 149 131 201 135 203-1 3-21 72-69 142-43 62-88 124-156 124s-86-40-164-40c-77 0-104 41-166 41s-106-57-156-127C46 792 0 666 0 546c0-193 125-295 249-295 66 0 121 43 162 43 39 0 101-46 176-46 29 0 131 3 201 93zM554 159c31-37 53-88 53-139 0-7-1-14-2-20-50 2-110 34-146 76-28 32-55 83-55 135 0 8 1 16 2 18 3 1 8 2 13 2 45 0 102-30 135-72z" />
      </svg>
      {t("auth.signInWithApple")}
    </button>
  );
}
