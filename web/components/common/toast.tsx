import { useI18n } from "../../i18n";
import { useEffect, useLayoutEffect, useState } from "react";
import { createPortal } from "react-dom";
import { CircleAlert, CheckCircle, X } from "lucide-react";
import { create } from "zustand";
import { errorText } from "../../http/request";

type Notice = { id: number; message: string; tone: "success" | "error" };
const useNotice = create<{ current: Notice | null }>(() => ({ current: null }));
let nextId = 0;

export function notifyError(error: unknown) {
  let message = errorText(error);
  if (typeof error === "string") message = error;
  return notifyToast(message, "error");
}

export function notifyToast(message: string, tone: Notice["tone"]) {
  const notice = { id: ++nextId, message, tone };
  useNotice.setState({ current: notice });
  return notice.id;
}

function dismiss(id: number) {
  if (useNotice.getState().current?.id === id) useNotice.setState({ current: null });
}

export function ToastError({ message }: { message: string }) {
  useEffect(() => {
    if (!message) return;
    const id = notifyError(message);
    return () => dismiss(id);
  }, [message]);
  return null;
}

export function ToastViewport() {
  const { t } = useI18n();
  const notice = useNotice((state) => state.current);
  const [host, setHost] = useState<Element>(document.body);
  useLayoutEffect(() => {
    if (!notice) return;
    function sync() {
      setHost(Array.from(document.querySelectorAll("dialog[open]")).at(-1) ?? document.body);
    }
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["open"] });
    return () => observer.disconnect();
  }, [notice]);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => dismiss(notice.id), 6000);
    return () => clearTimeout(timer);
  }, [notice]);
  if (!notice) return null;
  let Icon = CircleAlert;
  let role = "alert";
  let color = "border-red-200 text-(--danger)";
  if (notice.tone === "success") {
    Icon = CheckCircle;
    role = "status";
    color = "border-emerald-200 text-emerald-800";
  }
  return createPortal(
    <div
      className={
        "fixed right-4 top-4 z-[120] flex w-[min(92vw,400px)] items-start gap-3 rounded-[6px] border bg-white p-4 text-sm " +
        color
      }
      role={role}
    >
      <Icon size={18} />
      <div className="min-w-0 flex-1 wrap-anywhere">{notice.message}</div>
      <button className="icon" aria-label={t.dismiss} onClick={() => dismiss(notice.id)}>
        <X size={15} />
      </button>
    </div>,
    host,
  );
}
