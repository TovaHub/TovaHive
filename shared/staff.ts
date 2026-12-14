export type SessionUser = { id: string; username: string; displayName: string };
export type SessionInfo =
  { authenticated: true; user: SessionUser; passwordChangeRequired: boolean } | { authenticated: false; user?: null; setupRequired?: boolean };

export const workTypeIcons = [
  "search", "clipboard", "code", "rocket", "pen", "megaphone", "palette", "chart",
  "tag", "file", "compass", "flag", "layers", "wrench", "messages", "calendar",
] as const;
export type WorkTypeIcon = typeof workTypeIcons[number];
export type WorkTypeSnapshot = { key: string; name: string };
export function workTypeId(unit: string | undefined, key: string) {
  return unit ? unit + ":" + key : key;
}
export type WorkType = WorkTypeSnapshot & { unit?: string; icon?: WorkTypeIcon; enabled: boolean; createdAt: string; updatedAt: string };
export type Evidence = { kind: "url" | "receipt"; value: string };
export const avatarOptions = [
  "bot", "cat", "bird", "rabbit", "fish", "rocket", "orbit", "sun", "moon", "star",
  "flower", "leaf", "mountain", "flame", "gem",
] as const;
export type AvatarId = typeof avatarOptions[number];
export type Employee = {
  avatar?: AvatarId;
  id: string;
  name: string;
  role: string;
  lastReportAt?: string;
};
export type Project = { slug: string; name: string; createdAt: string };
export type ProgressEvent = {
  event_id: string;
  employee_id: string;
  employee_name: string;
  summary: string;
  unit?: string;
  work_type?: WorkTypeSnapshot;
  at: string;
  evidence?: Evidence[];
};
export type BusinessUnit = {
  key: string;
  name: string;
  ownerId: string;
  memberIds: string[];
  goal: string;
  status: "active" | "waiting" | "blocked" | "paused";
  result: string;
  blocker?: string;
  nextAction: string;
  nextDue: string;
  evidenceUrl?: string;
  updatedAt: string;
  revision: number;
};
export type Board = {
  units?: BusinessUnit[];
  project: Project;
  asOf: string;
  employees: Employee[];
};

// Hooks report transitions, not periodic heartbeats. Silence is not evidence of a completed task.
export const liveFreshMs = 15 * 60 * 1000;
export type LiveState = "working" | "idle" | "approval" | "input" | "interrupted" | "failed" | "unknown";
export type LiveEmployee = Pick<Employee, "id" | "name" | "role" | "avatar"> & {
  state: LiveState | "unbound";
  since?: string;
  observedAt?: string;
  workDir: string;
};
export type LiveBoard = {
  asOf: string;
  employees: LiveEmployee[];
  units: Pick<BusinessUnit, "key" | "name" | "ownerId" | "memberIds">[];
};
