import { useI18n } from "../../i18n";
import { useState, useEffect } from "react";
import { Check, ClipboardCopy } from "lucide-react";

export function Copy({ value, label, text }: { value: string; label?: string; text?: string }) {
  const { t } = useI18n();
  const [state, setState] = useState("");
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setState(t.copied);
    } catch {
      setState(t.copyManually);
    }
  }
  useEffect(() => {
    if (!state) return;
    const timer = setTimeout(() => setState(""), 2200);
    return () => clearTimeout(timer);
  }, [state]);
  let Icon = ClipboardCopy;
  if (state === t.copied) Icon = Check;
  return (
    <button type="button" className="copy" title={state || label || t.copy} aria-label={state || label || t.copy} onClick={copy}>
      <Icon size={14} />
      {state ? <small role="status">{state}</small> : text}
    </button>
  );
}
