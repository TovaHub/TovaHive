import { useI18n } from "../../i18n";
import { ToastError, notifyError } from "../common/toast";
import { Dialog } from "../common/Dialog";
import { Copy } from "../common/Copy";
import { projectMcpUrl } from "../../layout/navigation";
import { useRead } from "../../hooks/use-read";
import { readLeadToken, provisionLeadToken, revokeLeadToken } from "../../api/credentials";
import { useId, useState } from "react";
import { Ellipsis, RefreshCw, Ban } from "lucide-react";

type Operation = "issue" | "rotate" | "revoke";

export function LeadAccess({ slug }: { slug: string }) {
  const { t } = useI18n();
  const [revision, update] = useState(0);
  const reload = () => update(n => n + 1);
  const { data, error } = useRead(slug, signal => readLeadToken(slug, signal), revision);
  const menuId = useId();
  const dismissMenu = { popoverTarget: menuId, popoverTargetAction: "hide" as const };
  const tokenActive = data?.tokenActive && !error;
  const suffix = data?.tokenSuffix?.slice(-4);
  const descriptions = {
    issue: t.issueHint,
    rotate: t.rotateHint,
    revoke: t.revokeHint,
  };
  const labels = { issue: t.issueLead, rotate: t.rotateLead, revoke: t.revokeLead };
  const [operation, setOperation] = useState<Operation | null>(null);
  const [busy, setBusy] = useState(false);
  const [token, setToken] = useState("");
  const url = projectMcpUrl(slug);
  let dialogTitle = "";
  let submitLabel = "";
  if (operation) {
    dialogTitle = labels[operation];
    submitLabel = labels[operation];
  }
  if (token) dialogTitle = t.issued;
  if (busy) submitLabel = t.processing;
  let buttonClass = "primary";
  if (operation === "revoke") buttonClass = "danger-btn";
  function start(action: Operation) {
    setOperation(action);
  }
  function close() {
    if (busy) return;
    setToken("");
    setOperation(null);
  }
  async function apply() {
    if (!operation || busy) return;
    setBusy(true);

    try {
      if (operation === "revoke") {
        await revokeLeadToken(slug);
        setOperation(null);
      } else {
        setToken((await provisionLeadToken(slug)).token);
      }
      reload();
    } catch (e) {
      notifyError(e);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <div>
        <div className="lead-address-label">{t.address}</div>
        <div className="mcp-address">
          <code>{url}</code>
          <Copy value={url} label={t.copyProjectUrl} text={t.copy} />
        </div>
      </div>
      <div className="lead-credential">
        <div className="lead-address-label">
          {t.credential}
          {tokenActive && <span className="pill stage-working"><i />{t.valid}</span>}
        </div>
        <div className="mcp-address">
          {tokenActive ? (
            <>
              <code className="credential-mask">•••• •••• ••••{suffix && " " + suffix}</code>
              <button type="button" className="icon" popoverTarget={menuId}
                title={t.manageCredential} aria-label={t.manageCredential}>
                <Ellipsis size={18} aria-hidden="true" />
              </button>
              <div popover="auto" className="credential-menu" id={menuId} role="group" aria-label={t.manageCredential}>
                <div className="menu-list">
                  <button type="button" {...dismissMenu} onClick={() => start("rotate")}>
                    <RefreshCw size={15} aria-hidden="true" />{t.rotate}
                  </button>
                  <button type="button" className="danger" {...dismissMenu} onClick={() => start("revoke")}>
                    <Ban size={15} aria-hidden="true" />{t.revoke}
                  </button>
                </div>
              </div>
            </>
          ) : error ? (
            <>
              <ToastError message={error} />
              <span className="muted">{t.unconfirmed}</span>
              <button type="button" className="text-btn" onClick={reload}>{t.retry}</button>
            </>
          ) : data ? (
            <>
              <span className="muted">{t.pending}</span>
              <button type="button" className="text-btn" onClick={() => start("issue")}>{t.issue}</button>
            </>
          ) : <span className="muted">…</span>}
        </div>
      </div>
      {operation && (
        <Dialog title={dialogTitle} close={close}>
          {token && (
            <div className="dialog-body form-body">
              <p>{t.credentialHint}</p>
              <div className="field">
                <b>{t.address}</b>
                <div className="secret">
                  <code>{url}</code>
                  <Copy value={url} label={t.copyLeadUrl} />
                </div>
              </div>
              <div className="field">
                <b>{t.credential}</b>
                <div className="secret">
                  <code>{token}</code>
                  <Copy value={token} label={t.copyCredential} />
                </div>
              </div>
              <button className="primary" onClick={close}>
                {t.done}
              </button>
            </div>
          )}
          {!token && (
            <>
              <div className="dialog-body">
                <p>{descriptions[operation]}</p>
              </div>
              <footer className="dialog-foot">
                <button className="btn" disabled={busy} onClick={close}>
                  {t.cancel}
                </button>
                <button className={buttonClass} disabled={busy} onClick={apply}>
                  {submitLabel}
                </button>
              </footer>
            </>
          )}
        </Dialog>
      )}
    </>
  );
}
