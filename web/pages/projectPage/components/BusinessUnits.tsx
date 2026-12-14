import { useI18n } from "../../../i18n";
import { UnitIcon } from "./UnitIcon";
import { useId, useState, type RefObject } from "react";
import { ChevronRight, Settings, WifiOff } from "lucide-react";
import { Link, useLocation, useNavigate, useOutletContext, useSearchParams } from "react-router-dom";
import type { Board, BusinessUnit, LiveEmployee } from "../../../../shared/staff";
import type { useLive } from "../../../hooks/use-live";
import type { ProjectOutletContext } from "../../../layout/DashboardLayout";
import { category, EmployeeSheet, filters, type Filter, MemberAvatar, MemberAvatars, MemberThreads } from "./LiveMembers";

function useUpdateTime() {
  const { ago, timestamp } = useI18n();
  return (updatedAt: string, asOf: string) => {
    const minutes = Math.floor((Date.parse(asOf) - Date.parse(updatedAt)) / 60_000);
    if (minutes < 60) return ago(minutes, "minute");
    if (minutes < 1440) return ago(Math.floor(minutes / 60), "hour");
    return timestamp.format(new Date(updatedAt));
  };
}

function workingFirst(a: LiveEmployee, b: LiveEmployee) {
  return Number(b.state === "working") - Number(a.state === "working");
}

export function BusinessUnits({ board, live, units, heading }: {
  board: Board;
  live: ReturnType<typeof useLive>;
  units: BusinessUnit[];
  heading: RefObject<HTMLHeadingElement | null>;
}) {
  const { t, shortStamp, groupNames } = useI18n();
  const updateTime = useUpdateTime();
  const { slug } = board.project;
  const { people, offline, reconnect } = live;
  const { openLead } = useOutletContext<ProjectOutletContext>();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  const filterName = useId();
  const [filter, setFilter] = useState<Filter | "overdue">("all");
  const overdueOnly = filter === "overdue";
  const filtered = filter !== "all";
  const scope = units.find(unit => unit.key === params.get("group"));
  const now = Date.parse(board.asOf);
  const byId = new Map(people.map(person => [person.id, person]));
  const current = byId.get(params.get("person") || "");
  const assigned = new Set(units.flatMap(unit => unit.memberIds));
  const scopedUnits = scope ? [scope] : units;
  const scopedPeople = scope ? people.filter(person => scope.memberIds.includes(person.id)) : people;
  const overdue = scopedUnits.filter(unit => Date.parse(unit.nextDue) < now);
  function matches(person: LiveEmployee) {
    return !filtered || overdueOnly || category(person) === filter;
  }
  const groups = scopedUnits.flatMap(unit => {
    if (overdueOnly && !overdue.includes(unit)) return [];
    const members = unit.memberIds.flatMap(id => byId.get(id) ?? []).filter(matches);
    if (!members.length && filtered && !overdueOnly) return [];
    return [{ unit, members: members.sort(workingFirst) }];
  });
  const others = scope || overdueOnly ? [] : people.filter(person => !assigned.has(person.id) && matches(person)).sort(workingFirst);
  const latest = scopedPeople.reduce((time, person) => Math.max(time, person.observedAt ? Date.parse(person.observedAt) : 0), 0);
  function closePerson() {
    if (location.state?.sheet) navigate(-1);
    else navigate({ search: scope ? "?group=" + scope.key : "" }, { replace: true });
  }

  return (
    <main className="unit-overview" aria-labelledby="unit-overview-title">
      <h2 id="unit-overview-title" className="sr-only" ref={heading} tabIndex={-1}>{t.groups}</h2>
      {!!people.length && offline && <div className="group-tools">
        <button className="sync-warning" onClick={reconnect}><WifiOff size={16} />{t.reconnect}</button>
      </div>}
      {scope && <Link className="unit-link" to={{ search: "" }}>{t.allGroups}</Link>}
      {!!people.length && <div className="group-filters">
        {(Object.keys(filters) as Filter[]).map(key => (
          <label className="group-filter" key={key}>
            <input type="radio" className="sr-only" name={filterName} value={key}
              checked={filter === key} onChange={() => setFilter(key)} />
            {t[filters[key]]} {scopedPeople.filter(person => key === "all" || category(person) === key).length}
          </label>
        ))}
        {(!!overdue.length || overdueOnly) && <label className="group-filter">
          <input type="radio" className="sr-only" name={filterName} value="overdue"
            checked={overdueOnly} onChange={() => setFilter("overdue")} />
          {t.overdue} {overdue.length}
        </label>}
        {!!latest && <small>{t.synced} {shortStamp(new Date(latest).toISOString())}</small>}
      </div>}
      <div className="unit-grid">
        {groups.map(({ unit, members }) => {
          const owner = byId.get(unit.ownerId);
          const teammates = members.filter(person => person.id !== unit.ownerId);
          const working = members.filter(person => person.state === "working").length;
          return (
            <section key={unit.key} className="unit-card" aria-label={unit.name}>
              <header className="unit-heading">
                {owner
                  ? <MemberAvatar person={owner} owner groupKey={scope?.key} asOf={board.asOf} />
                  : <UnitIcon name={unit.key} />}
                <h3 className="bu-label">{unit.name}</h3>
                <span className="unit-count" role="img" aria-label={t.workingCount(working, members.length)} data-active={working > 0 || undefined}
                  title={t.workingCount(working, members.length)}>
                  <strong>{working}</strong> / {members.length}
                </span>
                <Link className="unit-settings" aria-haspopup="dialog" state={{ fromGroups: true }}
                  to={{ search: "?view=group-settings&unit=" + unit.key + (scope ? "&group=" + scope.key : "") }}
                  aria-label={unit.name + " · " + t.settings} title={t.settings}>
                  <Settings size={16} aria-hidden="true" />
                </Link>
                <Link className="unit-link" to={{ search: "?unit=" + unit.key }}
                  aria-label={t.groupLogs(unit.name)}>{t.shortLogs} <ChevronRight size={14} /></Link>
              </header>
              <div className="unit-detail">
                {!!teammates.length && <MemberAvatars members={teammates} groupKey={scope?.key} asOf={board.asOf} />}
                <MemberThreads members={members} />
              </div>
              <time className="unit-updated" dateTime={unit.updatedAt}>{updateTime(unit.updatedAt, board.asOf)}</time>
            </section>
          );
        })}
      </div>
      {!!others.length && <section className="other-members" aria-label={t.ungrouped}>
        <h3>{t.ungrouped}</h3>
        <MemberAvatars members={others} asOf={board.asOf} />
      </section>}
      {!groups.length && !others.length && <div className="feed-empty">
        <h3>{filtered ? t.noMatches : t.noTeam}</h3>
        {!filtered && <button className="text-btn" onClick={openLead}>{t.connect}</button>}
      </div>}
      {current && <EmployeeSheet key={current.id} slug={slug} person={current} close={closePerson}
        group={groupNames.format(units.filter(unit => unit.memberIds.includes(current.id)).map(unit => unit.name)) || t.ungrouped} />}
    </main>
  );
}
