import { json, request } from "../http/request";
import type { Board, Project } from "../../shared/staff";

export function projectPath(slug: string, path: string) {
  return "/api/projects/" + encodeURIComponent(slug) + path;
}
export function readProjects(signal: AbortSignal) {
  return request<Project[]>("/api/projects", { signal });
}
export function createProject(data: { slug: string; name: string }) {
  return request<Project>("/api/projects", json(data));
}
export function renameProject(slug: string, name: string) {
  return request<Project>(projectPath(slug, "/rename"), json({ name }));
}
export function readBoard(slug: string, signal: AbortSignal) {
  return request<Board>(projectPath(slug, "/board"), { signal });
}
