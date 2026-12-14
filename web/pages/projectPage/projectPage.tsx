import { useI18n } from "../../i18n";
import { Activity, useEffect, useRef, useState, type RefObject } from "react";
import { Pencil, UsersRound } from "lucide-react";
import { Link, useNavigate, useOutletContext, useSearchParams } from "react-router-dom";
import type { Board, BusinessUnit } from "../../../shared/staff";
import { readBoard } from "../../api/projects";
import { readWorkTypes } from "../../api/work-types";
import { useRead } from "../../hooks/use-read";
import { useLive, type RosterEmployee } from "../../hooks/use-live";
import type { ProgressFilters } from "../../api/progress";
import { ToastError } from "../../components/common/toast";
import { Dialog } from "../../components/common/Dialog";
import { EmployeePlugin } from "../../components/mcp/EmployeePlugin";
import { LeadAccess } from "../../components/mcp/LeadAccess";
import { GroupSettings } from "./components/GroupSettings";
import { BusinessUnits } from "./components/BusinessUnits";
import { EmployeeList } from "./components/EmployeeList";
import { ProgressFeed } from "./components/ProgressFeed";
import { WorkTypeIcons, WorkTypeLabel } from "./components/WorkTypeLabel";
import type { ProjectOutletContext } from "../../layout/DashboardLayout";

export function ProjectPage({ slug }: { slug: string }) {
  const { t } = useI18n();
  const { projectsRevision } = useOutletContext<ProjectOutletContext>();
  const [revision, refresh] = useState(0);
  const { data, error } = useRead(slug, (signal) => readBoard(slug, signal), revision + projectsRevision);
  return (
    <>
      <ToastError message={error} />
      {data && <BusinessWorkspace key={slug} board={data} units={data.units ?? []} refresh={() => refresh(n => n + 1)} />}
      {!data && error && (
        <div className="workspace-empty">
          <button className="btn" onClick={() => refresh((n) => n + 1)}>
            {t.reloadProject}
          </button>
        </div>
      )}
    </>
  );
}

function BusinessWorkspace({ board, units, refresh }: { board: Board; units: BusinessUnit[]; refresh: () => void }) {
  const { t } = useI18n();
  const { editProject } = useOutletContext<ProjectOutletContext>();
  const live = useLive(board);
  const [params] = useSearchParams();
  const unit = units.find((row) => row.key === params.get("unit"));
  const settingsUnit = params.get("view") === "group-settings" ? unit : undefined;
  const view = params.get("view") === "settings" ? "settings"
    : settingsUnit ? "groups"
    : unit || params.get("view") === "records" ? "records" : "groups";
  const previousView = useRef(view);
  const heading = useRef<HTMLHeadingElement>(null);
  const unitHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    const target = view === "groups" ? unitHeading : heading;
    if (previousView.current !== view) target.current?.focus({ preventScroll: true });
    previousView.current = view;
  }, [view]);

  return (
    <div className="business-workspace">
      <nav className="business-navigation scrollbar-hidden" aria-label={t.views}>
        <Link to={{ search: "" }} aria-current={view === "groups" ? "page" : undefined}>{t.groups}</Link>
        <Link to={{ search: "?view=records" }} aria-current={view === "records" ? "page" : undefined}>{t.logs}</Link>
        <Link to={{ search: "?view=settings" }} aria-current={view === "settings" ? "page" : undefined}>{t.settings}</Link>
      </nav>
      <Activity mode={view === "groups" ? "visible" : "hidden"}>
        <div className="business-content">
          <BusinessUnits board={board} live={live} units={units} heading={unitHeading} />
        </div>
      </Activity>
      {settingsUnit && (
        <GroupSettings key={settingsUnit.key} slug={board.project.slug} unit={settingsUnit}
          roster={live.people} refresh={refresh} />
      )}
      {view === "records" && <div className="business-content">
        <ProjectRecords slug={board.project.slug} roster={live.people} units={units} unit={unit} heading={heading} />
      </div>}
      {view === "settings" && (
        <div className="business-content">
          <main className="project-settings scrollbar-subtle" aria-labelledby="project-settings-name">
            <header className="project-settings-header">
              <h2 id="project-settings-name" ref={heading} tabIndex={-1}>{board.project.name}</h2>
              <button className="icon" aria-label={t.editProject} title={t.editProject}
                aria-haspopup="dialog" onClick={() => editProject(board.project)}>
                <Pencil size={15} aria-hidden="true" />
              </button>
            </header>
            <section>
              <h3>{t.leadMcp}</h3>
              <LeadAccess slug={board.project.slug} />
            </section>
          <EmployeePlugin slug={board.project.slug} />
          </main>
        </div>
      )}
    </div>
  );
}

function ProjectRecords({ slug, roster, units, unit, heading }: {
  slug: string;
  roster: RosterEmployee[];
  units: BusinessUnit[];
  unit?: BusinessUnit;
  heading?: RefObject<HTMLHeadingElement | null>;
}) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const { openLead } = useOutletContext<ProjectOutletContext>();
  const { data: workTypes, error: workTypesError } = useRead(slug, (signal) => readWorkTypes(slug, signal), 0);
  const [employeesOpen, setEmployeesOpen] = useState(false);
  const [params] = useSearchParams();
  const availableTypes = unit && workTypes?.filter(type => type.unit === unit.key);
  const [selection, setSelection] = useState<{ unit?: string; key: string }>({ key: "" });
  const workType = selection.unit === unit?.key ? selection.key : "";
  function selectWorkType(key: string) {
    setSelection({ unit: unit?.key, key });
  }
  const selected = params.get("employee");
  const memberIds = unit ? new Set(unit.memberIds) : null;
  const employees = memberIds ? roster.filter((row) => memberIds.has(row.id)) : roster;
  const person = employees.find((row) => row.id === selected);
  const filters: ProgressFilters = { unit: unit?.key, employee_id: person?.id, work_type: workType || undefined };
  const panelTitle = units.length ? t.groups : t.employees;
  const hasRoster = units.length > 0 || roster.length > 0;
  function showLogs(group?: string, employee?: string) {
    if (group !== unit?.key) selectWorkType("");
    const search = new URLSearchParams({ view: "records" });
    if (group) search.set("unit", group);
    if (employee) search.set("employee", employee);
    navigate({ search: search.toString() }, { replace: true });
    setEmployeesOpen(false);
  }
  const list = <EmployeeList employees={employees} units={units} unit={unit}
    selected={person?.id || ""} select={id => showLogs(unit?.key, id)}
    selectUnit={key => showLogs(unit?.key === key ? undefined : key)} />;
  return (
    <WorkTypeIcons types={workTypes}>
      {hasRoster && (
        <aside className="team-panel" aria-label={panelTitle}>
          {list}
        </aside>
      )}
      <main className="stream-panel" aria-labelledby="work-records-title">
        <div className="stream-header">
          <h2 id="work-records-title" className="min-[761px]:sr-only" ref={heading} tabIndex={-1}>{t.logs}</h2>
          {hasRoster && (
            <button className="workspace-control mobile-employees" data-active={!!person || !!unit || undefined}
              onClick={() => setEmployeesOpen(true)} aria-haspopup="dialog">
              <UsersRound size={16} aria-hidden="true" /> <span>{person?.name || panelTitle}</span>
            </button>
          )}
        </div>
        <ToastError message={workTypesError} />
        {(!!availableTypes?.length || !!workType) && (
          <div className="work-type-filters" role="group" aria-label={t.filterType}>
            <button type="button" aria-pressed={!workType} onClick={() => selectWorkType("")}>{t.all}</button>
            {availableTypes?.map((type) => (
              <button type="button" key={type.key} aria-label={type.name} aria-pressed={workType === type.key} onClick={() => selectWorkType(type.key)}>
                <WorkTypeLabel unit={type.unit} type={type} />
              </button>
            ))}
          </div>
        )}
        <ProgressFeed
          key={JSON.stringify([filters, unit?.memberIds.toSorted()])}
          slug={slug}
          authors={new Map(roster.map(person => [person.id, person]))}
          filters={filters}
          filtered={!!person || !!workType}
          clear={() => { selectWorkType(""); showLogs(unit?.key); }}
          emptyTitle={unit ? t.emptyGroup : undefined}
          connect={unit || employees.length ? undefined : openLead}
        />
        {employeesOpen && (
          <Dialog sheet title={t.logs} close={() => setEmployeesOpen(false)}>
            {list}
          </Dialog>
        )}
      </main>
    </WorkTypeIcons>
  );
}
