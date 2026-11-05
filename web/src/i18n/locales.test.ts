import { describe, expect, it } from "vitest";
import { en } from "./locales/en";
import { de } from "./locales/de";
import { es } from "./locales/es";
import { fr } from "./locales/fr";
import { ja } from "./locales/ja";
import { pt } from "./locales/pt";
import { zhHant } from "./locales/zh-Hant";

// The type system already forces every locale to define every English
// key. What it can't check: a translation left empty, an extra key no
// screen reads, or a {placeholder} the translator dropped or renamed -
// which shows up as a literal "{count}" (or a missing number) in the app.
const locales = { de, es, fr, ja, pt, "zh-Hant": zhHant } as Record<string, Record<string, string>>;
const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe.each(Object.entries(locales))("%s", (_name, messages) => {
  it("has exactly the English keys", () => {
    expect(Object.keys(messages).sort()).toEqual(Object.keys(en).sort());
  });

  it("leaves no message empty", () => {
    const empty = Object.entries(messages).filter(([, v]) => !v.trim());
    expect(empty).toEqual([]);
  });

  it("keeps every {placeholder} the English message has", () => {
    const drifted = Object.entries(en as Record<string, string>)
      .filter(([key, text]) => String(placeholders(messages[key])) !== String(placeholders(text)))
      .map(([key]) => key);
    expect(drifted).toEqual([]);
  });
});
