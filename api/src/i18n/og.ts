// Link-preview text (chapters/og-snapshot.ts, meetings/og-snapshot.ts) in
// each of the web app's languages (web/src/i18n). A group or meeting
// shared from the app in Portuguese links to /pt/chapters/..., and that
// path's snapshot carries these Portuguese strings - English keeps the
// plain, unprefixed path every link before this used.

export type OgLanguage = "en" | "de" | "es" | "fr" | "pt" | "ja" | "zh-Hant";

export const OG_LANGUAGES: OgLanguage[] = ["en", "de", "es", "fr", "pt", "ja", "zh-Hant"];

interface OgStrings {
  locale: string; // BCP 47, for date/time formatting
  ogLocale: string; // og:locale
  defaultDescription: string;
  canceledPrefix: string;
  canceledDescription: string;
  topic: (name: string) => string;
  topicOnSunday: string;
  tapToRsvp: string;
}

export const OG_STRINGS: Record<OgLanguage, OgStrings> = {
  en: {
    locale: "en-US",
    ogLocale: "en_US",
    defaultDescription:
      "Join our Practical Philosophy group for open discussions and real community.",
    canceledPrefix: "Canceled: ",
    canceledDescription: "This meeting has been canceled.",
    topic: (name) => `Topic: ${name}.`,
    topicOnSunday: "This week's topic is announced on Sunday.",
    tapToRsvp: "Tap to see details and RSVP.",
  },
  de: {
    locale: "de-DE",
    ogLocale: "de_DE",
    defaultDescription:
      "Komm zu unserer Practical-Philosophy-Gruppe – offene Gespräche und echte Gemeinschaft.",
    canceledPrefix: "Abgesagt: ",
    canceledDescription: "Dieses Treffen wurde abgesagt.",
    topic: (name) => `Thema: ${name}.`,
    topicOnSunday: "Das Thema der Woche wird am Sonntag bekannt gegeben.",
    tapToRsvp: "Tippe für Details und zum Zusagen.",
  },
  es: {
    locale: "es-ES",
    ogLocale: "es_ES",
    defaultDescription:
      "Únete a nuestro grupo de Practical Philosophy: conversaciones abiertas y comunidad de verdad.",
    canceledPrefix: "Cancelado: ",
    canceledDescription: "Este encuentro ha sido cancelado.",
    topic: (name) => `Tema: ${name}.`,
    topicOnSunday: "El tema de la semana se anuncia el domingo.",
    tapToRsvp: "Toca para ver los detalles y confirmar tu asistencia.",
  },
  fr: {
    locale: "fr-FR",
    ogLocale: "fr_FR",
    defaultDescription:
      "Rejoignez notre groupe Practical Philosophy pour des discussions ouvertes et une vraie communauté.",
    canceledPrefix: "Annulée : ",
    canceledDescription: "Cette rencontre a été annulée.",
    topic: (name) => `Sujet : ${name}.`,
    topicOnSunday: "Le sujet de la semaine est annoncé le dimanche.",
    tapToRsvp: "Touchez pour voir les détails et vous inscrire.",
  },
  pt: {
    locale: "pt-BR",
    ogLocale: "pt_BR",
    defaultDescription:
      "Participe do nosso grupo de Practical Philosophy: conversas abertas e comunidade de verdade.",
    canceledPrefix: "Cancelado: ",
    canceledDescription: "Este encontro foi cancelado.",
    topic: (name) => `Tema: ${name}.`,
    topicOnSunday: "O tema da semana é anunciado no domingo.",
    tapToRsvp: "Toque para ver os detalhes e confirmar presença.",
  },
  ja: {
    locale: "ja-JP",
    ogLocale: "ja_JP",
    defaultDescription: "Practical Philosophy のグループで、オープンな対話と本当のつながりを。",
    canceledPrefix: "中止：",
    canceledDescription: "このミートアップは中止になりました。",
    topic: (name) => `テーマ：${name}。`,
    topicOnSunday: "今週のテーマは日曜日に発表されます。",
    tapToRsvp: "タップして詳細を確認し、参加を表明しましょう。",
  },
  "zh-Hant": {
    locale: "zh-Hant-TW",
    ogLocale: "zh_TW",
    defaultDescription: "加入我們的 Practical Philosophy 小組，一起開放對話、建立真實的社群。",
    canceledPrefix: "已取消：",
    canceledDescription: "這場聚會已取消。",
    topic: (name) => `主題：${name}。`,
    topicOnSunday: "本週主題將於週日公布。",
    tapToRsvp: "點擊查看詳情並報名參加。",
  },
};

// The bucket key / URL path for a page in a given language - English keeps
// the plain path; every other language is prefixed (/pt/chapters/...).
export function localizedKey(path: string, lang: OgLanguage): string {
  return lang === "en" ? path : `${lang}/${path}`;
}
