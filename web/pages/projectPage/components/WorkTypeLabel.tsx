import { createContext, useContext, useMemo, type ReactNode } from "react";
import {
  CalendarDays, ChartColumn, ClipboardCheck, Code, Compass, FileText, Flag, Layers,
  Megaphone, MessagesSquare, Palette, PenLine, Rocket, Search, Tag, Wrench, type LucideIcon,
} from "lucide-react";
import { workTypeId, type WorkType, type WorkTypeIcon, type WorkTypeSnapshot } from "../../../../shared/staff";

export const typeIcons: Record<WorkTypeIcon, LucideIcon> = {
  search: Search, clipboard: ClipboardCheck, code: Code, rocket: Rocket,
  pen: PenLine, megaphone: Megaphone, palette: Palette, chart: ChartColumn,
  tag: Tag, file: FileText, compass: Compass, flag: Flag,
  layers: Layers, wrench: Wrench, messages: MessagesSquare, calendar: CalendarDays,
};
const defaults = new Map<string, WorkTypeIcon>([
  ["research", "search"],
  ["review", "clipboard"],
  ["development", "code"],
  ["deploy", "rocket"],
  ["writing", "pen"],
  ["promotion", "megaphone"],
]);
const otherIcons: WorkTypeIcon[] = ["tag", "file", "compass", "flag", "layers", "wrench"];

export function iconForType(type: Pick<WorkType, "key" | "icon">): WorkTypeIcon {
  if (type.icon && Object.hasOwn(typeIcons, type.icon)) return type.icon;
  const index = [...type.key].reduce((sum, character) => sum + character.charCodeAt(0), 0);
  return defaults.get(type.key) ?? otherIcons[index % otherIcons.length];
}

const CurrentIcons = createContext<ReadonlyMap<string, WorkTypeIcon>>(new Map());

// Keep the name recorded at the time of the event, but use the group's current icon.
export function WorkTypeIcons({ types, children }: { types: WorkType[] | null; children: ReactNode }) {
  const icons = useMemo(() => new Map(types?.map(type => [workTypeId(type.unit, type.key), iconForType(type)] as const)), [types]);
  return <CurrentIcons.Provider value={icons}>{children}</CurrentIcons.Provider>;
}

export function WorkTypeLabel({ type, unit }: { type: WorkTypeSnapshot; unit?: string }) {
  const icons = useContext(CurrentIcons);
  const name = [...type.name];
  const limit = /\p{Script=Han}/u.test(type.name) ? 3 : 14;
  const label = name.length > limit ? name.slice(0, limit).join("") + "…" : type.name;
  const Icon = typeIcons[icons.get(workTypeId(unit, type.key)) ?? iconForType(type)];
  return (
    <span className="work-type-label" title={type.name}>
      <Icon size={14} aria-hidden="true" />
      {label}
    </span>
  );
}
