import { useI18n } from "../../../i18n";
import { ToastError, notifyError } from "../../../components/common/toast";
import { Dialog } from "../../../components/common/Dialog";
import { readWorkTypes, setWorkType } from "../../../api/work-types";
import { useRead } from "../../../hooks/use-read";
import { workTypeIcons, type BusinessUnit, type WorkType } from "../../../../shared/staff";
import { iconForType, typeIcons } from "./WorkTypeLabel";
import type { FormEvent } from "react";
import { useId, useState } from "react";
import { Pencil, Plus } from "lucide-react";

type Editable = Pick<WorkType, "key" | "name" | "enabled" | "icon"> & { isNew: boolean };

export function WorkTypes({ slug, unit }: { slug: string; unit: BusinessUnit }) {
  const { t } = useI18n();
  const [revision, refresh] = useState(0);
  const { data, error } = useRead(slug + ":" + unit.key, (signal) => readWorkTypes(slug, signal, unit.key), revision);
  const keyHintId = useId();
  const [editing, setEditing] = useState<Editable | null>(null);
  const [busy, setBusy] = useState(false);
  function edit(type?: WorkType) {
    setEditing(type
      ? { ...type, isNew: false }
      : { key: "", name: "", enabled: true, icon: "tag", isNew: true });
  }
  let keyError = "";
  if (editing?.isNew && editing.key) {
    if (!/^[a-z0-9][a-z0-9_-]{0,79}$/.test(editing.key)) keyError = t.keyFormat;
    else if (data?.some(type => type.key === editing.key)) keyError = t.duplicateType;
  }
  const selectedIcon = editing ? iconForType(editing) : "tag";
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!editing || busy || keyError || !editing.key || !editing.name.trim()) return;
    const fields = new FormData(e.currentTarget);
    const { key, icon } = editing;
    setBusy(true);

    try {
      await setWorkType(slug, { unit: unit.key, key, name: editing.name.trim(), icon, enabled: fields.has("enabled") });
      setEditing(null);
      refresh(n => n + 1);
    } catch (e) {
      notifyError(e);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <section className="group-types" aria-busy={!data && !error}>
        <h3>{t.workTypes} <span>{t.workTypeHint}</span></h3>
        <ToastError message={error} />
        {!data && error && <button className="text-btn" onClick={() => refresh(n => n + 1)}>{t.retry}</button>}
        {data && <ul className="type-list">
          {data.map(type => {
            const Icon = typeIcons[iconForType(type)];
            return (
              <li key={type.key}>
                <button type="button" className="type-chip" aria-label={t.edit + " " + type.name + (type.enabled ? "" : " · " + t.disabled)} onClick={() => edit(type)}>
                  <Icon size={15} aria-hidden="true" />
                  <span>{type.name}</span>
                  {!type.enabled && <small>{t.disabled}</small>}
                  <Pencil size={12} aria-hidden="true" />
                </button>
              </li>
            );
          })}
          <li>
            <button type="button" className="type-chip type-chip-add" onClick={() => edit()}>
              <Plus size={14} aria-hidden="true" /> {t.newType}
            </button>
          </li>
        </ul>}
      </section>
      {editing && <Dialog title={unit.name + " · " + (editing.isNew ? t.newType : t.editType)} close={() => !busy && setEditing(null)}>
        <form className="type-form" onSubmit={save}>
          <div className="dialog-body form-body">
            <label className="field">
              <span>{t.typeName}</span>
              <input autoFocus name="name" maxLength={80} required placeholder={t.typeExample}
                value={editing.name} onChange={event => setEditing({ ...editing, name: event.target.value })} />
            </label>
            <label className="field">
              <span>{t.typeKey}</span>
              <input
                name="key"
                value={editing.key}
                onChange={event => setEditing({ ...editing, key: event.target.value })}
                readOnly={!editing.isNew}
                required={editing.isNew}
                maxLength={80}
                autoCapitalize="none"
                autoComplete="off"
                spellCheck={false}
                placeholder="design-review"
                aria-invalid={!!keyError}
                aria-describedby={keyHintId}
              />
              <small id={keyHintId} aria-live="polite">
                {keyError || (editing.isNew ? t.keyHint : t.fixedKeyHint)}
              </small>
            </label>
            <fieldset className="type-icon-picker">
              <legend>{t.typeIcon} <span>{t.iconNames[selectedIcon]}</span></legend>
              <div>
                {workTypeIcons.map(icon => {
                  const Icon = typeIcons[icon];
                  return (
                    <label key={icon} title={t.iconNames[icon]}>
                      <input type="radio" className="sr-only" name="icon" value={icon}
                        aria-label={t.iconNames[icon]} checked={selectedIcon === icon}
                        onChange={() => setEditing({ ...editing, icon })} />
                      <Icon size={18} aria-hidden="true" />
                    </label>
                  );
                })}
              </div>
            </fieldset>
            <label className="checkbox">
              <input type="checkbox" name="enabled" defaultChecked={editing.enabled} />
              {t.enableType}
            </label>
          </div>
          <footer className="dialog-foot">
            <button className="btn" type="button" disabled={busy} onClick={() => setEditing(null)}>{t.cancel}</button>
            <button className="primary" disabled={busy || !editing.name.trim() || !editing.key || !!keyError}>{busy ? t.saving : t.save}</button>
          </footer>
        </form>
      </Dialog>}
    </>
  );
}
