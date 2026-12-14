import { useI18n } from "../../../i18n";
import { Check, ChevronDown } from "lucide-react";
import { useId, useRef, useState } from "react";
import type { BusinessUnit } from "../../../../shared/staff";
import type { RosterEmployee } from "../../../hooks/use-live";
import { Identity } from "../../../components/common/Avatar";
import { UnitIcon } from "./UnitIcon";

function LastSubmission({ at }: { at?: string }) {
  const { ago } = useI18n();
  if (!at) return null;
  const minutes = Math.floor((Date.now() - Date.parse(at)) / 60_000);
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);
  const recency = minutes < 60 ? "hour" : hours < 24 ? "day" : undefined;
  const label = minutes < 60 ? ago(minutes, "minute")
    : hours < 24 ? ago(hours, "hour")
    : days < 30 ? ago(days, "day")
    : days < 365 ? ago(Math.floor(days / 30), "month")
    : ago(Math.floor(days / 365), "year");
  return <time dateTime={at} data-recency={recency}>{label}</time>;
}

export function EmployeeList({
  employees,
  selected,
  select,
  units,
  unit,
  selectUnit,
}: {
  employees: RosterEmployee[];
  selected: string;
  select: (id: string) => void;
  units: BusinessUnit[];
  unit?: BusinessUnit;
  selectUnit: (key: string) => void;
}) {
  const { t } = useI18n();
  const groupId = useId();
  const list = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(true);
  const [query, setQuery] = useState("");
  const searchLabel = unit ? t.searchMembers : t.searchEmployees;
  const showSearch = employees.length >= 12;
  const search = showSearch ? query.trim().toLocaleLowerCase() : "";
  const matches = search
    ? employees.filter((person) => [person.name, person.role].some((value) => value.toLocaleLowerCase().includes(search)))
    : employees;
  const visible = matches.toSorted((a, b) => (b.lastReportAt ?? "").localeCompare(a.lastReportAt ?? ""));
  const rosterTitle = (
    <>
      {unit ? t.members : t.employees}
      <small className="ms-2 text-xs font-normal text-(--muted) tabular-nums">{employees.length}</small>
    </>
  );
  return (
    <>
      <h2 className="roster-heading">
        {units.length ? (
          <button type="button" className="group-toggle" aria-expanded={expanded} aria-controls={groupId}
            onClick={() => {
              list.current?.scrollTo({ top: 0 });
              setExpanded(open => !open);
            }}>
            {t.groups}
            <ChevronDown size={16} aria-hidden="true" />
          </button>
        ) : rosterTitle}
      </h2>
      <div className="employee-list [.team-panel_&]:scrollbar-hidden [.dialog_&]:scrollbar-subtle" ref={list}>
        {units.length > 0 && (
          <>
            <div id={groupId} className="record-group-panel" inert={!expanded}>
              <div className="record-groups" role="group" aria-label={t.groups}>
                {units.map(group => (
                  <button key={group.key} className="employee-choice record-group"
                    aria-pressed={unit?.key === group.key} onClick={() => {
                      setQuery("");
                      selectUnit(group.key);
                    }}>
                    <UnitIcon name={group.key} />
                    <span className="employee-name" title={group.name}>{group.name}</span>
                    <small>{group.memberIds.length}</small>
                  </button>
                ))}
              </div>
            </div>
            <h3 className="roster-title">{rosterTitle}</h3>
          </>
        )}
        {showSearch && (
          <label className="field employee-search">
            <span className="sr-only">{searchLabel}</span>
            <input type="search" placeholder={searchLabel} value={query} onChange={(e) => setQuery(e.target.value)} />
          </label>
        )}
        {!employees.length && <p className="muted">{t.noMembers}</p>}
        {!visible.length && search && <p className="muted" role="status">{unit ? t.noMemberMatches : t.noEmployeeMatches}</p>}
        {visible.map((person) => (
          <button
            key={person.id}
            className="employee-choice employee-person"
            data-working={person.state === "working" || undefined}
            aria-pressed={person.id === selected}
            onClick={() => select(selected === person.id ? "" : person.id)}
          >
            <Identity name={person.name} avatar={person.avatar} />
            <span className="employee-info">
              <span className="employee-name">
                {person.name}
                {person.role && <small>{person.role}</small>}
                {person.state === "working" && <span className="sr-only">{t.working}</span>}
              </span>
              <LastSubmission at={person.lastReportAt} />
            </span>
            {selected === person.id && <Check aria-hidden size={13} />}
          </button>
        ))}
      </div>
    </>
  );
}
