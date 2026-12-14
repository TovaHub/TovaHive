import { json, request } from "../http/request";
import { projectPath } from "./projects";
import type { WorkType } from "../../shared/staff";
export function readWorkTypes(slug: string, signal: AbortSignal, unit?: string) {
  return request<WorkType[]>(projectPath(slug, "/work-types") + (unit ? "?unit=" + encodeURIComponent(unit) : ""), { signal });
}
export function setWorkType(slug: string, data: Pick<WorkType, "key" | "name" | "icon" | "enabled"> & { unit: string }) {
  return request<WorkType>(projectPath(slug, "/work-types"), json(data));
}
