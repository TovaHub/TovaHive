import { useEffect, useRef, useState } from "react";
import { ApiError, errorText } from "../http/request";

type Result<T> = { key: string; data: T | null; error: string };

export function useRead<T>(key: string, load: (signal: AbortSignal) => Promise<T>, revision: number, poll = true) {
  const [result, setResult] = useState<Result<T>>({ key, data: null, error: "" });
  const reader = useRef(load);
  reader.current = load;
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let timer: ReturnType<typeof setTimeout>;
    async function run() {
      try {
        const data = await reader.current(signal);
        if (!signal.aborted) setResult({ key, data, error: "" });
      } catch (error) {
        if (!signal.aborted) {
          const denied = error instanceof ApiError && [401, 403, 409].includes(error.status);
          setResult((previous) => {
            const message = errorText(error);
            if (denied || previous.key !== key) return { key, data: null, error: message };
            return { ...previous, error: message };
          });
        }
      } finally {
        if (!signal.aborted && poll) timer = setTimeout(run, 5000);
      }
    }
    void run();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [key, revision, poll]);
  if (result.key !== key) return { key, data: null, error: "" };
  return result;
}
