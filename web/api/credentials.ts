import { json, request } from "../http/request";
import { projectPath } from "./projects";

export function readLeadToken(slug: string, signal: AbortSignal) {
  return request<{ tokenActive: boolean; tokenSuffix?: string }>(projectPath(slug, "/lead-token"), { signal });
}
export function provisionLeadToken(slug: string) {
  return request<{ token: string }>(projectPath(slug, "/lead-token"), json({}));
}
export function revokeLeadToken(slug: string) {
  return request<{ tokenActive: false }>(projectPath(slug, "/lead-token/revoke"), json({}));
}
