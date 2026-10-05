import { Fragment, useEffect, useState, type ReactNode } from "react";
import { en, type MessageKey, type Messages } from "./locales/en";

// The app's UI language - one of the seven below, picked on the sign-in
// screen or the Profile card (LanguagePicker.tsx). It's saved on the
// user's profile, not on the device (lib/languagePreference.ts); before
// they've picked one it follows a shared link's /<lang>/ prefix (see
// share.ts) or the browser's languages, falling back to English. Plain module state rather than React context: changing it
// remounts the whole app (LanguageRoot below), so every t() call - in a
// component, a helper or a formatter - picks up the new language without
// each needing a hook.

export type Language = "de" | "en" | "es" | "fr" | "pt" | "ja" | "zh-Hant";

export const LANGUAGES: Array<{ code: Language; name: string; flags: string; locale: string }> = [
  { code: "de", name: "Deutsch", flags: "🇩🇪", locale: "de-DE" },
  { code: "en", name: "English", flags: "🇺🇸🇬🇧", locale: "en-US" },
  { code: "es", name: "Español", flags: "🇪🇸", locale: "es-ES" },
  { code: "fr", name: "Français", flags: "🇫🇷", locale: "fr-FR" },
  { code: "pt", name: "Português", flags: "🇧🇷", locale: "pt-BR" },
  { code: "ja", name: "日本語", flags: "🇯🇵", locale: "ja-JP" },
  { code: "zh-Hant", name: "繁體中文", flags: "🇹🇼🇭🇰", locale: "zh-Hant-TW" },
];

// English ships in the main bundle; every other language is its own
// chunk, fetched only when it's the one in use (initLanguage/setLanguage) -
// so nobody downloads six languages they don't read.
const LOADERS: Record<Exclude<Language, "en">, () => Promise<Messages>> = {
  de: () => import("./locales/de").then((m) => m.de),
  es: () => import("./locales/es").then((m) => m.es),
  fr: () => import("./locales/fr").then((m) => m.fr),
  pt: () => import("./locales/pt").then((m) => m.pt),
  ja: () => import("./locales/ja").then((m) => m.ja),
  "zh-Hant": () => import("./locales/zh-Hant").then((m) => m.zhHant),
};

const loaded: Partial<Record<Language, Messages>> = { en };

async function ensureLoaded(lang: Language): Promise<boolean> {
  if (loaded[lang]) return true;
  try {
    loaded[lang] = await LOADERS[lang as Exclude<Language, "en">]();
    return true;
  } catch {
    // Offline, or a stale deploy's chunk is gone - stay on what we have.
    return false;
  }
}

// A language picked while signed out - kept for this tab only, so it
// survives the sign-in redirect and lands on the profile right after
// (lib/languagePreference.ts). Not a lasting device setting.
const PENDING_KEY = "philosophy.pending_language";

export function isLanguage(value: string | null | undefined): value is Language {
  return LANGUAGES.some((l) => l.code === value);
}

export function pendingLanguage(): Language | null {
  try {
    const v = sessionStorage.getItem(PENDING_KEY);
    return isLanguage(v) ? v : null;
  } catch {
    return null;
  }
}

export function setPendingLanguage(lang: Language | null): void {
  try {
    if (lang) sessionStorage.setItem(PENDING_KEY, lang);
    else sessionStorage.removeItem(PENDING_KEY);
  } catch {
    // Not kept - the choice still applies for this page.
  }
}

// "pt-PT" -> pt, "zh-TW"/"zh-HK"/"zh-Hant" -> zh-Hant. Simplified
// Chinese isn't offered, so plain "zh"/"zh-CN" stays unmatched.
function fromBrowserTag(tag: string): Language | null {
  const lower = tag.toLowerCase();
  if (/^zh-(hant|tw|hk|mo)/.test(lower)) return "zh-Hant";
  const base = lower.split("-")[0];
  return isLanguage(base) && base !== "zh-Hant" ? base : null;
}

// A shared link's language - /pt/chapters/... (share.ts).
export function languageFromPath(pathname: string): Language | null {
  const first = pathname.split("/")[1];
  return isLanguage(first) && first !== "en" ? first : null;
}

function detectLanguage(): Language {
  const pending = pendingLanguage();
  if (pending) return pending;
  const fromLink = languageFromPath(window.location.pathname);
  if (fromLink) return fromLink;
  for (const tag of navigator.languages ?? [navigator.language]) {
    const match = tag && fromBrowserTag(tag);
    if (match) return match;
  }
  return "en";
}

let current: Language = "en";
const listeners = new Set<(lang: Language) => void>();

// Run once before the first render (main.tsx) with the profile's saved
// language, if any: picks the language and loads its strings, falling
// back to English if they can't be fetched.
export async function initLanguage(preferred: Language | null): Promise<void> {
  const lang = preferred ?? detectLanguage();
  if (await ensureLoaded(lang)) current = lang;
  document.documentElement.lang = current;
}

export function getLanguage(): Language {
  return current;
}

// The BCP 47 locale for Intl/toLocale*String date and number formatting.
export function locale(): string {
  return LANGUAGES.find((l) => l.code === current)!.locale;
}

// Switches the app's language - where it's saved is
// lib/languagePreference.ts's job, not this one's.
export async function setLanguage(lang: Language): Promise<void> {
  if (lang === current || !(await ensureLoaded(lang))) return;
  current = lang;
  document.documentElement.lang = lang;
  listeners.forEach((fn) => fn(lang));
}

type Params = Record<string, string | number>;

function interpolate(template: string, params?: Params): string {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    params[name] !== undefined ? String(params[name]) : match,
  );
}

export function t(key: MessageKey, params?: Params): string {
  return interpolate(loaded[current]?.[key] ?? en[key], params);
}

// Count-dependent text: key "x" picks "x_one" or "x_other" through the
// language's own plural rules (Japanese/Chinese only ever use _other).
// {count} is available in both.
type PluralBase = MessageKey extends infer K ? (K extends `${infer B}_one` ? B : never) : never;

export function tn(key: PluralBase, count: number, params?: Params): string {
  const form = new Intl.PluralRules(locale()).select(count) === "one" ? "one" : "other";
  return t(`${key}_${form}` as MessageKey, { count, ...params });
}

// Text with inline elements (links, bold) - "{terms}" placeholders in the
// message become the given React nodes, so word order stays the
// translation's, not the English sentence's.
export function Trans({ k, values }: { k: MessageKey; values: Record<string, ReactNode> }) {
  const parts = (loaded[current]?.[k] ?? en[k]).split(/(\{\w+\})/);
  return (
    <>
      {parts.map((part, i) => {
        const name = /^\{(\w+)\}$/.exec(part)?.[1];
        return <Fragment key={i}>{name && name in values ? values[name] : part}</Fragment>;
      })}
    </>
  );
}

// Remounts everything below it when the language changes - see the top
// of this file for why that, rather than per-component subscriptions.
export function LanguageRoot({ children }: { children: ReactNode }) {
  const [lang, setLang] = useState(current);
  useEffect(() => {
    listeners.add(setLang);
    return () => {
      listeners.delete(setLang);
    };
  }, []);
  return <Fragment key={lang}>{children}</Fragment>;
}

// A stored role ("leader", "admin", "member") as the UI names it -
// "leader" is a Facilitator in the app's own wording.
export function roleLabel(role: string): string {
  if (role === "leader") return t("roles.facilitator");
  if (role === "admin") return t("roles.admin");
  if (role === "member") return t("roles.member");
  return role;
}
