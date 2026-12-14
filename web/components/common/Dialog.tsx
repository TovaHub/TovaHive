import { useI18n } from "../../i18n";
import type { ReactNode, PointerEvent } from "react";
import { useId, useLayoutEffect, useRef } from "react";
import { X } from "lucide-react";

export function Dialog({
  title,
  children,
  close,
  sheet = false,
}: {
  title: ReactNode;
  children: ReactNode;
  close: () => void;
  sheet?: boolean;
}) {
  const { t } = useI18n();
  const ref = useRef<HTMLDialogElement>(null);
  const start = useRef<number | null>(null);
  const id = useId();
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  function begin(event: PointerEvent<HTMLElement>) {
    if (!sheet || event.pointerType !== "touch" || !event.isPrimary || !matchMedia("(max-width: 760px)").matches) return;
    if ((event.target as Element).closest("button")) return;
    start.current = event.clientY;
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function finish(event: PointerEvent<HTMLElement>) {
    if (start.current === null) return;
    const down = event.clientY - start.current;
    start.current = null;
    const dialog = ref.current!;
    dialog.style.removeProperty("translate");
    if (down >= 76 && event.type === "pointerup") close();
  }
  return (
    <dialog
      ref={ref}
      className={sheet ? "dialog sheet" : "dialog"}
      aria-labelledby={id}
      onClick={event => {
        if (!sheet || event.target !== event.currentTarget) return;
        const box = event.currentTarget.getBoundingClientRect();
        if (event.clientY < box.top || event.clientY > box.bottom || event.clientX < box.left || event.clientX > box.right) close();
      }}
      onCancel={event => {
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        close();
      }}
    >
      <header className="dialog-head" onPointerDown={begin} onPointerUp={finish} onPointerCancel={finish}
        onPointerMove={event => {
          if (start.current !== null && event.isPrimary) ref.current!.style.translate = "0 " + Math.max(0, event.clientY - start.current) + "px";
        }}>
        <h2 id={id}>{title}</h2>
        <button className="icon" aria-label={t.close} onClick={close}>
          <X size={18} />
        </button>
      </header>
      {children}
    </dialog>
  );
}
