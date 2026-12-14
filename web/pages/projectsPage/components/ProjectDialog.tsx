import { useI18n } from "../../../i18n";
import { useState, type FormEvent } from "react";
import { Dialog } from "../../../components/common/Dialog";
import { Field } from "../../../components/common/Form";
import { notifyError } from "../../../components/common/toast";
import { createProject, renameProject } from "../../../api/projects";
import type { Project } from "../../../../shared/staff";

function newSlug(name: string) {
  const suffix = Array.from(crypto.getRandomValues(new Uint8Array(5)), byte =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
  const prefix = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "project";
  return prefix + "-" + suffix;
}

export function ProjectDialog({ project, close, saved }: {
  project?: Project;
  close: () => void;
  saved: (project: Project) => void;
}) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState(project?.name ?? "");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const value = name.trim();
    if (!value || Array.from(value).length > 4) {
      notifyError(t.projectLength);
      return;
    }
    setBusy(true);
    try {
      const result = project
        ? await renameProject(project.slug, value)
        : await createProject({ slug: newSlug(value), name: value });
      saved(result);
    } catch (error) {
      notifyError(error);
      setBusy(false);
    }
  }
  return (
    <Dialog
      title={project ? t.editProject : t.newProject}
      close={() => {
        if (!busy) close();
      }}
    >
      <form onSubmit={submit}>
        <div className="dialog-body">
          <Field title={t.projectName}>
            <input
              aria-label={t.projectName}
              name="name"
              value={name}
              onChange={event => setName(event.target.value)}
              required
              autoFocus
              autoComplete="off"
              aria-describedby="name-hint"
            />
            <small id="name-hint">{t.projectLimit}</small>
          </Field>
        </div>
        <footer className="dialog-foot">
          <button className="btn" type="button" onClick={close} disabled={busy}>
            {t.cancel}
          </button>
          <button className="primary" disabled={busy || !name.trim() || name.trim() === project?.name}>
            {busy ? t.saving : project ? t.save : t.createProject}
          </button>
        </footer>
      </form>
    </Dialog>
  );
}
