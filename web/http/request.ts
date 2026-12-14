import { siteHref } from "../layout/navigation";
import { useI18n } from "../i18n";

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export function errorText(error: unknown) {
  const { t } = useI18n.getState();
  if (error instanceof DOMException && error.name === "TimeoutError") return t.timeout;
  if (error instanceof ApiError) return error.message;
  return t.requestError;
}

export async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const timeout = AbortSignal.timeout(15_000);
  let signal = timeout;
  if (init.signal) signal = AbortSignal.any([init.signal, timeout]);
  signal.throwIfAborted();
  const headers = new Headers(init.headers);
  if (init.body !== undefined) headers.set("Content-Type", "application/json");
  const response = await fetch(siteHref + path.slice(1), {
    ...init,
    headers,
    signal,
    cache: "no-store",
    redirect: "error",
    credentials: "same-origin",
  });
  let payload: unknown;
  if (response.headers.get("content-type")?.includes("application/json")) payload = await response.json();
  else payload = await response.text();
  signal.throwIfAborted();
  if (response.ok) return payload as T;
  const { t } = useI18n.getState();
  let message = t.requestFailed(response.status);
  if (payload && typeof payload === "object" && "error" in payload) message = String(payload.error);
  if (response.status === 401 && path !== "/api/session" && path !== "/api/session/password" && !init.signal?.aborted) {
    window.dispatchEvent(new Event("staff-expired"));
  }
  throw new ApiError(message, response.status);
}

export function json(body: unknown): RequestInit {
  return { method: "POST", body: JSON.stringify(body) };
}
