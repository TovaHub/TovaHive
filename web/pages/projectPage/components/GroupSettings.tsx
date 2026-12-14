import { useState } from "react";
import { Check, Pencil, Tags, UsersRound } from "lucide-react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { avatarOptions, type AvatarId, type BusinessUnit, type Employee } from "../../../../shared/staff";
import { setMemberAvatar, setMembers } from "../../../api/group-settings";
import { Identity } from "../../../components/common/Avatar";
import { Dialog } from "../../../components/common/Dialog";
import { notifyError } from "../../../components/common/toast";
import { useI18n } from "../../../i18n";
import { WorkTypes } from "./WorkTypes";

type GroupProps = {
  slug: string;
  unit: BusinessUnit;
  roster: Employee[];
  refresh: () => void;
};

export function GroupSettings(props: GroupProps) {
  const { t } = useI18n();
  const { unit, slug } = props;
  const [params] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const types = params.get("section") === "types";
  const search = new URLSearchParams(params);
  search.delete("section");
  const membersSearch = "?" + search.toString();
  function close() {
    if (location.state?.fromGroups) navigate(-1);
    else navigate({ search: "" }, { replace: true });
  }
  return (
    <Dialog title={unit.name + " · " + t.settings} close={close}>
      <div className="group-settings">
        <nav className="scrollbar-subtle" aria-label={t.settings}>
          <Link replace to={{ search: membersSearch }} state={location.state} aria-current={!types ? "page" : undefined}>
            <UsersRound size={17} />{t.manageStaff}<small>{unit.memberIds.length}</small>
          </Link>
          <Link replace to={{ search: membersSearch + "&section=types" }} state={location.state} aria-current={types ? "page" : undefined}>
            <Tags size={17} />{t.workTypes}
          </Link>
        </nav>
        <div className="group-pane scrollbar-subtle" key={types ? "types" : "members"}>
          {types ? <WorkTypes slug={slug} unit={unit} /> : <MemberSettings {...props} />}
        </div>
      </div>
    </Dialog>
  );
}

function MemberSettings({ unit, slug, roster, refresh }: GroupProps) {
  const { t } = useI18n();
  const [draft, setDraft] = useState<BusinessUnit | null>(null);
  const [editingId, editAvatar] = useState("");
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState(false);
  const { ownerId, memberIds } = draft ?? unit;
  const changed = ownerId !== unit.ownerId || memberIds.length !== unit.memberIds.length ||
    memberIds.some(id => !unit.memberIds.includes(id));
  const employee = roster.find(row => row.id === editingId && unit.memberIds.includes(row.id));
  const byId = new Map(roster.map(row => [row.id, row]));
  const members = unit.memberIds.flatMap(id => byId.get(id) ?? [])
    .sort((a, b) => Number(b.id === unit.ownerId) - Number(a.id === unit.ownerId));
  const people = draft ? members.concat(roster.filter(row => !unit.memberIds.includes(row.id))) : members;
  const query = search.trim().toLowerCase();
  const visible = people.filter(person =>
    [person.name, person.role, person.id].some(text => text.toLowerCase().includes(query)));
  function changeMode(value: BusinessUnit | null) {
    setSearch("");
    setDraft(value);
  }
  async function save() {
    if (!draft || busy) return;
    setBusy(true);
    try {
      await setMembers(slug, draft, memberIds, ownerId);
      refresh();
      changeMode(null);
    } catch (error) {
      notifyError(error);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="member-settings">
      <div className="member-controls">
        <header>
          <h3>{draft ? t.editMembers : t.members} <small>{memberIds.length}</small></h3>
          {draft ? <>
            <button className="btn" disabled={busy} onClick={() => changeMode(null)}>{t.cancel}</button>
            <button className="primary" disabled={busy || !changed || unit.revision !== draft.revision} onClick={save}>
              {busy ? t.saving : t.save}
            </button>
          </> : <button className="text-btn" onClick={() => changeMode(unit)}><Pencil size={14} />{t.editMembers}</button>}
        </header>
        {draft && <p className="muted">{t.membersHint}</p>}
        {draft && draft.revision !== unit.revision && <p role="alert" className="danger">{t.membersChanged}</p>}
        {(people.length >= 12 || search) && (
          <label className="field">
            <input type="search" value={search} onChange={event => setSearch(event.target.value)}
              aria-label={t.searchEmployees} placeholder={t.searchEmployees} />
          </label>
        )}
      </div>
      {!visible.length && <p className="muted">{query ? t.noEmployeeMatches : t.noMembers}</p>}
      <ul>
        {visible.map(person => {
          const { id, name, role } = person;
          const selected = memberIds.includes(id);
          const owner = id === ownerId;
          const avatar = <Identity name={name} avatar={person.avatar} />;
          const info = <span className="member-identity"><strong>{name}</strong><span>{role}</span></span>;
          return (
            <li key={id}>
              {draft ? <>
                <label className="member-option">
                  <input type="checkbox" checked={selected} disabled={busy || owner || (!selected && memberIds.length >= 50)}
                    onChange={() => setDraft({ ...draft, memberIds: selected ? memberIds.filter(key => key !== id) : [...memberIds, id] })} />
                  {avatar}{info}
                </label>
                {selected && <label className="owner-option">
                  <input type="radio" name="owner" checked={owner} disabled={busy} aria-label={name + " · " + t.owner}
                    onChange={() => setDraft({ ...draft, ownerId: id })} />{t.owner}
                </label>}
              </> : (
                <button className="avatar-edit" aria-haspopup="dialog" onClick={() => editAvatar(id)}>
                  {avatar}{info}
                  {owner && <span className="owner-label">{t.owner}</span>}
                  <span className="avatar-action"><Pencil size={14} />{t.changeAvatar}</span>
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {employee && <AvatarPicker person={employee} close={() => editAvatar("")} save={async avatar => {
        await setMemberAvatar(slug, unit.key, employee.id, avatar);
        refresh();
      }} />}
    </section>
  );
}

function AvatarPicker({ person, close, save }: {
  person: Employee; close: () => void; save: (avatar: AvatarId | null) => Promise<void>;
}) {
  const { t } = useI18n();
  const [avatar, choose] = useState(person.avatar);
  const [busy, setBusy] = useState(false);
  return (
    <Dialog title={t.changeAvatar} close={() => !busy && close()}>
      <form onSubmit={async event => {
        event.preventDefault();
        if (busy) return;
        setBusy(true);
        try {
          await save(avatar ?? null);
          close();
        } catch (error) {
          notifyError(error);
          setBusy(false);
        }
      }}>
        <div className="dialog-body">
          <div className="avatar-preview">
            <Identity name={person.name} avatar={avatar} />
            <div><strong>{person.name}</strong><p className="muted">{t.avatarHint}</p></div>
          </div>
          <fieldset className="avatar-choices" disabled={busy}>
            <legend className="sr-only">{t.changeAvatar}</legend>
            {[undefined, ...avatarOptions].map(option => {
              const label = option ? t.avatarNames[option] : t.defaultAvatar;
              return (
                <label key={option ?? "default"} title={label}>
                  <input className="sr-only" type="radio" name="avatar" checked={option === avatar}
                    aria-label={label} onChange={() => choose(option)} />
                  <Identity name={person.name} avatar={option} />
                  {option === avatar && <Check size={14} aria-hidden="true" />}
                </label>
              );
            })}
          </fieldset>
        </div>
        <footer className="dialog-foot">
          <button type="button" className="btn" disabled={busy} onClick={close}>{t.cancel}</button>
          <button className="primary" disabled={busy || avatar === person.avatar}>{busy ? t.saving : t.save}</button>
        </footer>
      </form>
    </Dialog>
  );
}
