import type { AvatarId, BusinessUnit } from "../../shared/staff";
import { json, request } from "../http/request";
import { projectPath } from "./projects";

export function setMemberAvatar(slug: string, key: string, employeeId: string, avatar: AvatarId | null) {
  return request(projectPath(slug, "/units/avatar"), json({ key, employeeId, avatar }));
}

export function setMembers(slug: string, unit: BusinessUnit, memberIds: string[], ownerId: string) {
  return request(projectPath(slug, "/units/members"), json({
    key: unit.key, expectedRevision: unit.revision, memberIds, ownerId,
  }));
}
