import { useI18n } from "../i18n";
import { ChevronDown, Folder, Plus, UserRound } from "lucide-react";
import type { ReactNode } from "react";
import { Link, NavLink } from "react-router-dom";
import type { Project } from "../../shared/staff";
import { StaffMark } from "../components/common/Brand";
import { projectRoute } from "./navigation";
import { LanguageMenu } from "./LanguageMenu";

export function ProjectRail({
  projects,
  activeProject,
  username,
  create,
  settingsId,
  settingsMenu,
  switchProject,
}: {
  projects: Project[];
  activeProject?: string;
  username: string;
  create: () => void;
  settingsId: string;
  settingsMenu: ReactNode;
  switchProject: () => void;
}) {
  const { t } = useI18n();
  return (
    <aside className="project-rail">
      <Link className="rail-brand" to="/" aria-label={t.home} title="TovaHive">
        <StaffMark />
      </Link>
      <nav className="rail-links" aria-label={t.projects}>
        {projects.map((project) => (
          <NavLink key={project.slug} to={projectRoute(project.slug)} className="rail-project" title={project.name}>
            <Folder size={18} />
            <span>{project.name}</span>
          </NavLink>
        ))}
        <button onClick={create} className="rail-add" aria-label={t.newProject} title={t.newProject}>
          <Plus size={20} />
        </button>
      </nav>
      <button className="rail-switch" title={t.switchProject} onClick={switchProject} aria-haspopup="dialog">
        <span>{projects.find(p => p.slug === activeProject)?.name || t.switchProject}</span> <ChevronDown size={16} />
      </button>
      <LanguageMenu />
      <button className="rail-account" popoverTarget={settingsId} aria-label={t.settingsMenu + " · " + username} title={t.settings}>
        <UserRound size={19} />
      </button>
      <div id={settingsId} className="rail-settings-menu" popover="auto" role="group" aria-label={t.settings}>
        <div className="menu-list">{settingsMenu}</div>
      </div>
    </aside>
  );
}
