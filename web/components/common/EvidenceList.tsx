import { useI18n } from "../../i18n";
import { Copy } from "./Copy";
import type { Evidence } from "../../../shared/staff";
import { Link2, Ticket } from "lucide-react";

function safeLink(value: string) {
  try {
    return ["http:", "https:"].includes(new URL(value).protocol);
  } catch {
    return false;
  }
}
export function EvidenceList({ items }: { items: Evidence[] }) {
  const { t } = useI18n();
  if (!items.length) return null;
  return (
    <ul className="evidence">
      {items.map((item, i) => {
        const Icon = item.kind === "url" ? Link2 : Ticket;
        let reference = <code>{item.value}</code>;
        if (item.kind === "url" && safeLink(item.value))
          reference = (
            <a href={item.value} target="_blank" rel="noopener noreferrer">
              {item.value}
            </a>
          );
        return (
          <li key={i}>
            <Icon size={14} />
            {reference}
            <Copy value={item.value} label={t.copyEvidence} />
          </li>
        );
      })}
    </ul>
  );
}
