import type { SessionInfo } from "../../shared/staff";
import { json, request } from "../http/request";

export function readSession(signal?: AbortSignal) {
  return request<SessionInfo>("/api/session", { signal });
}
export function createAdmin(password: string) {
  return request<SessionInfo>("/api/setup", json({ password }));
}
export function login(username: string, password: string) {
  return request<SessionInfo>("/api/session", json({ username, password }));
}
export function logout() {
  return request<SessionInfo>("/api/session/logout", json({}));
}
export function changePassword(currentPassword: string, newPassword: string) {
  return request<SessionInfo>("/api/session/password", json({ currentPassword, newPassword }));
}
