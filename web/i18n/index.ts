import { create } from "zustand";
import { stamp } from "../domain/display";
import { browserLocale, languages, type Locale } from "./languages";

export { languages, type Locale } from "./languages";

const storageKey = "staff.language";

function initialLocale(): Locale {
  try {
    const preference = localStorage.getItem(storageKey);
    const saved = languages.find(lang => lang.code === preference);
    if (saved) return saved.code;
  } catch { /* Storage may be disabled. */ }
  const browser = globalThis.navigator;
  return browserLocale(browser?.languages?.length ? browser.languages : [browser?.language || "en"]);
}

function languageState(locale: Locale) {
  const t = languages.find(lang => lang.code === locale)!.messages;
  const format = (options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(locale, { hourCycle: "h23", ...options });
  const time = { hour: "2-digit", minute: "2-digit" } as const;
  const date = { month: "2-digit", day: "2-digit" } as const;
  const relative = new Intl.RelativeTimeFormat(locale);
  const shortDate = format({ ...date, ...time });
  return {
    locale, t,
    groupNames: new Intl.ListFormat(locale, { type: "unit", style: "long" }),
    clock: format(time),
    day: format({ year: "numeric", month: "long", day: "numeric" }),
    timestamp: format({ ...date, ...time, year: "numeric" }),
    shortStamp: (value: string) => stamp(value, shortDate),
    ago(value: number, unit: Intl.RelativeTimeFormatUnit) {
      if (value < 1) return t.justNow;
      return locale.startsWith("zh-")
        ? relative.formatToParts(-value, unit).map(part => part.value).join(" ")
        : relative.format(-value, unit);
    },
  };
}

export const useI18n = create(() => languageState(initialLocale()));

export function setLocale(locale: Locale) {
  useI18n.setState(languageState(locale));
  try {
    localStorage.setItem(storageKey, locale);
  } catch { /* Keep the current selection for this session. */ }
}

function updateDocument({ locale, t }: ReturnType<typeof languageState>) {
  document.documentElement.lang = locale;
  document.title = t.title;
  document.querySelector('meta[name="description"]')?.setAttribute("content", t.description);
}
if (typeof document !== "undefined") {
  updateDocument(useI18n.getState());
  useI18n.subscribe(updateDocument);
}
