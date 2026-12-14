import { useI18n } from "../i18n";
import { useId, useState } from "react";
import { Navigate, NavLink, Outlet, useMatch, useNavigate } from "react-router-dom";
import { Folder, KeyRound, LogOut, Plus } from "lucide-react";
import { useAuth } from "../store/auth-store";
import { useRead } from "../hooks/use-read";
import { readProjects } from "../api/projects";
import type { Project } from "../../shared/staff";
import { ProjectRail } from "./ProjectRail";
import { projectRoute } from "./navigation";
import { ProjectDialog } from "../pages/projectsPage/components/ProjectDialog";
import { AccountSettings } from "../pages/accountPage/AccountSettings";
import { ToastError, notifyError } from "../components/common/toast";
import { Dialog } from "../components/common/Dialog";
import { Empty } from "../components/common/StateView";
import { LeadAccess } from "../components/mcp/LeadAccess";

export type ProjectOutletContext = {
  openLead: () => void;
  editProject: (project: Project) => void;
  projectsRevision: number;
};

export function DashboardLayout() {
  const { t } = useI18n();
  const user = useAuth((state) => state.user);
  const [revision, setRevision] = useState(0);
  const { data: projects, error } = useRead("projects", readProjects, revision);
  const [panel, setPanel] = useState<"projects" | "password" | "lead" | { project?: Project } | null>(null);
  const openProjectDialog = (project?: Project) => setPanel({ project });
  const settingsId = useId();
  const dismissSettings = { popoverTarget: settingsId, popoverTargetAction: "hide" as const };
  const home = useMatch("/");
  const slug = useMatch("/projects/:slug")?.params.slug;
  const navigate = useNavigate();
  if (!user) return null;
  const context: ProjectOutletContext = {
    openLead: () => setPanel("lead"),
    editProject: openProjectDialog,
    projectsRevision: revision,
  };
  let view = <Outlet context={context} />;
  if (home && projects?.length) view = <Navigate replace to={projectRoute(projects[0].slug)} />;
  if (home && projects?.length === 0)
    view = (
      <main className="workspace-empty">
        <Empty title={t.noProjects}>
          <button className="text-btn" onClick={() => openProjectDialog()}>
            {t.firstProject}
          </button>
        </Empty>
      </main>
    );
  return (
    <>
      <ToastError message={error} />
      <div className="staff-workspace">
        <ProjectRail
          projects={projects || []}
          activeProject={slug}
          username={user.username}
          create={() => openProjectDialog()}
          settingsId={settingsId}
          settingsMenu={
            <>
              <button {...dismissSettings} onClick={() => setPanel("password")}>
                <KeyRound size={16} /> {t.account}
              </button>
              <button {...dismissSettings} onClick={() => void useAuth.getState().signOut().catch(notifyError)}>
                <LogOut size={16} /> {t.signOut}
              </button>
            </>
          }
          switchProject={() => setPanel("projects")}
        />
        {view}
      </div>
      {panel === "projects" && (
        <Dialog sheet title={t.switchProject} close={() => setPanel(null)}>
          <nav className="menu-list project-menu" aria-label={t.switchProject}>
            {projects?.map((project) => (
              <NavLink key={project.slug} to={projectRoute(project.slug)} onClick={() => setPanel(null)}>
                <Folder size={17} />
                <span>{project.name}</span>
              </NavLink>
            ))}
            <button onClick={() => openProjectDialog()}><Plus size={17} /> {t.newProject}</button>
          </nav>
        </Dialog>
      )}
      {panel && typeof panel === "object" && (
        <ProjectDialog
          project={panel.project}
          close={() => setPanel(null)}
          saved={(project) => {
            setPanel(null);
            setRevision((n) => n + 1);
            if (!panel.project) navigate(projectRoute(project.slug));
          }}
        />
      )}
      {panel === "password" && <AccountSettings user={user} close={() => setPanel(null)} />}
      {slug && panel === "lead" && (
        <Dialog key={slug} title={t.leadMcp} close={() => setPanel(null)}>
          <div className="dialog-body"><LeadAccess slug={slug} /></div>
        </Dialog>
      )}
    </>
  );
}
