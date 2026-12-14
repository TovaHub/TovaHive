import { useI18n } from "../../i18n";
import { useState, type FormEvent } from "react";
import type { SessionUser } from "../../../shared/staff";
import { Brand } from "../../components/common/Brand";
import { Dialog } from "../../components/common/Dialog";
import { Field } from "../../components/common/Form";
import { notifyError, notifyToast } from "../../components/common/toast";
import { useAuth } from "../../store/auth-store";

export function AccountSettings({ user, close }: { user: SessionUser; close?: () => void }) {
  const { t } = useI18n();
  const [saving, setSaving] = useState(false);
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const fields = new FormData(event.currentTarget);
    const currentPassword = String(fields.get("currentPassword"));
    const newPassword = String(fields.get("newPassword"));
    if (newPassword !== fields.get("confirmation")) {
      notifyError(t.passwordMismatch);
      return;
    }
    setSaving(true);
    try {
      await useAuth.getState().changePassword(currentPassword, newPassword);
      notifyToast(t.passwordSaved, "success");
    } catch (error) {
      notifyError(error);
    } finally {
      setSaving(false);
    }
  }
  function dismiss() {
    if (!saving) close?.();
  }
  let submitLabel = t.changePassword;
  if (saving) submitLabel = t.saving;
  const form = (
    <form onSubmit={save}>
      <div className="dialog-body form-body">
        <div className="field">
          <span>{t.username}</span>
          <strong className="wrap-anywhere">{user.username}</strong>
        </div>
        {user.displayName && user.displayName !== user.username && (
          <div className="field">
            <span>{t.displayName}</span>
            <span>{user.displayName}</span>
          </div>
        )}
        <input type="text" name="username" autoComplete="username" value={user.username} readOnly hidden />
        <Field title={t.currentPassword}>
          <input name="currentPassword" type="password" maxLength={250} required autoComplete="current-password" />
        </Field>
        <Field title={t.newPassword}>
          <input
            name="newPassword"
            type="password"
            minLength={8}
            maxLength={250}
            required
            autoComplete="new-password"
          />
        </Field>
        <Field title={t.confirmPassword}>
          <input
            name="confirmation"
            type="password"
            minLength={8}
            maxLength={250}
            required
            autoComplete="new-password"
          />
        </Field>
        <p>{t.passwordHint}</p>
      </div>
      <footer className="dialog-foot">
        {close && (
          <button type="button" className="btn" onClick={dismiss} disabled={saving}>
            {t.cancel}
          </button>
        )}
        {!close && (
          <button
            type="button"
            className="btn"
            disabled={saving}
            onClick={() => void useAuth.getState().signOut().catch(notifyError)}
          >
            {t.signOut}
          </button>
        )}
        <button className="primary" disabled={saving}>
          {submitLabel}
        </button>
      </footer>
    </form>
  );
  if (close)
    return (
      <Dialog title={t.account} close={dismiss}>
        {form}
      </Dialog>
    );
  return (
    <main className="login">
      <div className="login-wrap">
        <Brand />
        <section className="login-card password-setup">
          <h1>{t.setupPassword}</h1>
          <p>{t.setupHint}</p>
          {form}
        </section>
      </div>
    </main>
  );
}
