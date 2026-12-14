import type { ProgressEvent } from "../../shared/staff";
import { projectPath } from "./projects";
import { request } from "../http/request";

export type ProgressFilters = { unit?: string; employee_id?: string; work_type?: string };
export function readProgress(slug: string, filters: ProgressFilters, cursor: string, signal: AbortSignal) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) if (value) query.set(key, value);
  if (cursor) query.set("cursor", cursor);
  return request<{ events: ProgressEvent[]; next_cursor: string | null }>(
    projectPath(slug, "/progress") + "?" + query,
    { signal },
  );
}
