import { useI18n } from "../i18n";
import type { SessionInfo, SessionUser } from "../../shared/staff";
import { create } from "zustand";
import * as session from "../api/session";
import { ApiError, errorText } from "../http/request";

type Session = "loading" | "setup" | "password-required" | "signed-in" | "signed-out" | "failed";
type AuthStore = {
  status: Session;
  message: string;
  user: SessionUser | null;
  start: (signal: AbortSignal) => Promise<void>;
  signIn: (username: string, password: string) => Promise<void>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<void>;
  signOut: () => Promise<void>;
  expire: () => void;
};
function signedIn(result: Extract<SessionInfo, { authenticated: true }>) {
  let status: Session = "signed-in";
  if (result.passwordChangeRequired) status = "password-required";
  return { status, user: result.user, message: "" };
}
export const useAuth = create<AuthStore>((set, get) => ({
  user: null,
  status: "loading",
  message: "",
  async start(signal) {
    set({ status: "loading", user: null, message: "" });
    try {
      const result = await session.readSession(signal);
      if (signal.aborted) return;
      if (result.authenticated && result.user) set(signedIn(result));
      else set({ status: result.setupRequired ? "setup" : "signed-out", user: null });
    } catch (error) {
      if (!signal.aborted) set({ status: "failed", message: errorText(error) });
    }
  },
  async signIn(username, password) {
    const result = get().status === "setup" ? await session.createAdmin(password) : await session.login(username, password);
    if (!result.authenticated || !result.user) throw new ApiError(useI18n.getState().t.accountError, 401);
    set(signedIn(result));
  },
  async changePassword(currentPassword, newPassword) {
    try {
      await session.changePassword(currentPassword, newPassword);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        const info = await session.readSession();
        if (!info.authenticated) get().expire();
      }
      throw error;
    }
    set({ status: "signed-out", user: null, message: "" });
  },
  async signOut() {
    await session.logout();
    set({ status: "signed-out", user: null, message: "" });
  },
  expire() {
    set({ status: "signed-out", user: null, message: useI18n.getState().t.expired });
  },
}));
