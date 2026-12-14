import { siteHref } from "../layout/navigation";
import { useEffect, useState } from "react";
import { liveFreshMs, type Board, type Employee, type LiveBoard, type LiveEmployee } from "../../shared/staff";
import { projectPath } from "../api/projects";
import { request } from "../http/request";

export type RosterEmployee = Employee & LiveEmployee;

export function useLive(projectBoard: Board) {
  const { slug } = projectBoard.project;
  const [board, setBoard] = useState<LiveBoard>();
  const [offline, setOffline] = useState(false);
  const [version, retry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    let stream: EventSource | undefined;
    let timeout: number;
    function received(snapshot: LiveBoard) {
      if (controller.signal.aborted) return;
      setBoard(snapshot);
      setOffline(false);
    }
    function connect() {
      clearTimeout(timeout);
      stream?.close();
      stream = undefined;
      if (!navigator.onLine) {
        setOffline(true);
        return;
      }
      if (document.hidden) return;
      const source = new EventSource(siteHref + projectPath(slug, "/live-stream").slice(1));
      stream = source;
      function lost() {
        source.close();
        if (controller.signal.aborted || stream !== source) return;
        setOffline(true);
        timeout = window.setTimeout(connect, 4000);
        // EventSource hides the HTTP status, so check the session separately when the connection fails.
        void request(projectPath(slug, "/live"), { signal: controller.signal }).catch(() => {});
      }
      function arm() {
        clearTimeout(timeout);
        timeout = window.setTimeout(lost, 38000);
      }
      source.onmessage = event => {
        if (source !== stream) return;
        received(JSON.parse(event.data));
        arm();
      };
      source.addEventListener("pulse", arm);
      source.addEventListener("expired", () => {
        source.close();
        window.dispatchEvent(new Event("staff-expired"));
      });
      source.onerror = lost;
      arm();
    }
    connect();
    document.addEventListener("visibilitychange", connect);
    window.addEventListener("online", connect);
    window.addEventListener("offline", connect);
    return () => {
      controller.abort();
      stream?.close();
      clearTimeout(timeout);
      document.removeEventListener("visibilitychange", connect);
      window.removeEventListener("online", connect);
      window.removeEventListener("offline", connect);
    };
  }, [slug, version]);
  const now = Date.parse(projectBoard.asOf);
  const samples = new Map(board?.employees.map(person => [person.id, person]));
  const people = projectBoard.employees.map((employee): RosterEmployee => {
    const sample = samples.get(employee.id);
    if (!sample) return { ...employee, state: "unknown", workDir: "" };
    const stale = sample.observedAt && now - Date.parse(sample.observedAt) >= liveFreshMs;
    if ((offline || stale) && sample.state !== "unbound") {
      return { ...sample, ...employee, state: "unknown", since: undefined };
    }
    return { ...sample, ...employee };
  });
  return { people, offline, reconnect: () => retry(n => n + 1) };
}
