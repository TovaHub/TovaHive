import { useI18n } from "../../i18n";
import { ToastError, notifyError } from "../../components/common/toast";
import { Brand } from "../../components/common/Brand";

import { ApiError } from "../../http/request";
import { useAuth } from "../../store/auth-store";
import type { FormEvent } from "react";
import { useState } from "react";
import { Eye, ArrowRight, LockKeyhole, EyeOff } from "lucide-react";

export function LoginPage({ reconnect }: { reconnect: () => void }) {
  const { t } = useI18n();
  const session = useAuth((s) => s.status);
  const sessionMessage = useAuth((s) => s.message);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  if (session === "loading") return null;
  const setup = session === "setup";
  let VisibilityIcon = Eye;
  let inputType = "password";
  let toggleLabel = t.showPassword;
  if (visible) {
    VisibilityIcon = EyeOff;
    inputType = "text";
    toggleLabel = t.hidePassword;
  }
  const submitLabel = setup ? (busy ? t.creatingAdmin : t.createAdmin) : (busy ? t.signingIn : t.enter);
  async function login(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    if (setup && password !== new FormData(e.currentTarget).get("confirmation")) {
      notifyError(t.passwordMismatch);
      return;
    }
    setBusy(true);

    try {
      await useAuth.getState().signIn(username.trim(), password);
    } catch (error) {
      if (setup && error instanceof ApiError && error.status === 409) {
        setPassword("");
        reconnect();
      }
      notifyError(error);
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="login">
      <div className="login-wrap">
        <Brand />
        <section className="login-card">
          <span className="login-icon">
            <LockKeyhole size={23} />
          </span>
          <h1>{setup ? t.welcome : t.signIn}</h1>
          <p>{setup ? t.firstAdminHint : t.signInHint}</p>
          {session === "failed" && (
            <>
              <ToastError message={sessionMessage} />
              <button className="btn" onClick={reconnect}>
                {t.reconnect}
              </button>
            </>
          )}
          {session !== "failed" && (
            <form onSubmit={login}>
              <label className="field">
                <span>{t.username}</span>
                <input
                  name="username"
                  minLength={2}
                  maxLength={64}
                  autoComplete="username"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  required
                  readOnly={setup}
                  value={setup ? "admin" : username}
                  onChange={(e) => setUsername(e.target.value)}
                />
              </label>
              <div className="field">
                <label htmlFor="login-password">{t.password}</label>
                <span className="password-field">
                  <input
                    id="login-password"
                    name="password"
                    type={inputType}
                    required
                    autoComplete={setup ? "new-password" : "current-password"}
                    minLength={setup ? 8 : undefined}
                    maxLength={250}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                  <button type="button" className="icon" aria-label={toggleLabel} onClick={() => setVisible(!visible)}>
                    <VisibilityIcon size={16} />
                  </button>
                </span>
              </div>
              {setup && (
                <label className="field">
                  <span>{t.confirmPassword}</span>
                  <input name="confirmation" type={inputType} autoComplete="new-password" required minLength={8} maxLength={250} />
                </label>
              )}
              <ToastError message={sessionMessage} />
              <button className="primary login-submit" disabled={busy}>
                {submitLabel}
                <ArrowRight size={16} />
              </button>
            </form>
          )}
        </section>
      </div>
    </main>
  );
}
