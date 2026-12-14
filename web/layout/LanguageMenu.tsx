import { useId } from "react";
import { Check, Globe } from "lucide-react";
import { languages, setLocale, useI18n } from "../i18n";

export function LanguageMenu() {
  const id = useId();
  const { locale, t } = useI18n();
  return (
    <>
      <button className="rail-language" popoverTarget={id} aria-label={t.language} title={t.language}>
        <Globe size={19} aria-hidden="true" />
      </button>
      <div id={id} className="rail-settings-menu language-menu scrollbar-subtle" popover="auto" role="group" aria-label={t.language}>
        <div className="menu-list">
          {languages.map(({ code, name }) => (
            <button key={code} lang={code} aria-pressed={locale === code}
              popoverTarget={id} popoverTargetAction="hide" onClick={() => setLocale(code)}>
              {name}
              {locale === code && <Check size={15} aria-hidden="true" />}
            </button>
          ))}
        </div>
      </div>
    </>
  );
}
