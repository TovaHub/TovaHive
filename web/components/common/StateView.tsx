import type { ReactNode } from "react";
import { Inbox } from "lucide-react";

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <span className="empty-icon">
        <Inbox size={24} />
      </span>
      <strong>{title}</strong>
      {children}
    </div>
  );
}
