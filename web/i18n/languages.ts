import en from "./locales/en";
import es from "./locales/es";
import fr from "./locales/fr";
import ja from "./locales/ja";
import ko from "./locales/ko";
import zhTW from "./locales/zh-TW";
import zhCN from "./locales/zh-CN";

export const languages = [
  { code: "en", name: en.languageName, messages: en },
  { code: "es", name: es.languageName, messages: es },
  { code: "fr", name: fr.languageName, messages: fr },
  { code: "ja", name: ja.languageName, messages: ja },
  { code: "ko", name: ko.languageName, messages: ko },
  { code: "zh-TW", name: zhTW.languageName, messages: zhTW },
  { code: "zh-CN", name: zhCN.languageName, messages: zhCN },
] as const;

export type Locale = typeof languages[number]["code"];

export function browserLocale(preferences: readonly string[]): Locale {
  for (const preference of preferences) {
    try {
      const tag = new Intl.Locale(preference);
      const exact = languages.find(item => item.code === tag.baseName);
      if (exact) return exact.code;
      if (tag.language === "zh") return tag.maximize().script === "Hant" ? "zh-TW" : "zh-CN";
      const match = languages.find(item => item.code === tag.language);
      if (match) return match.code;
    } catch {
      // Skip invalid tags and try the next browser preference.
    }
  }
  return "en";
}
