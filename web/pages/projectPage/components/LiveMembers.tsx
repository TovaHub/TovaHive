import { useI18n } from "../../../i18n";
import { useLayoutEffect, useRef, useState } from "react";
import { ChevronRight, ChevronUp } from "lucide-react";
import { Link } from "react-router-dom";
import type { LiveEmployee } from "../../../../shared/staff";
import { readProgress } from "../../../api/progress";
import { readWorkTypes } from "../../../api/work-types";
import { Identity } from "../../../components/common/Avatar";
import { Dialog } from "../../../components/common/Dialog";
import { useRead } from "../../../hooks/use-read";
import type { RosterEmployee } from "../../../hooks/use-live";
import { WorkTypeIcons, WorkTypeLabel } from "./WorkTypeLabel";

const statusHints = {
  working: null,
  idle: null,
  approval: "approvalHint",
  input: "inputHint",
  interrupted: "interruptedHint",
  failed: "failedHint",
  unbound: "unboundHint",
  unknown: "unknownHint",
} as const;
export const filters = {
  all: "all", working: "working", waiting: "wait", alert: "alert", idle: "idle",
} as const;
export type Filter = keyof typeof filters;
export function category({ state }: LiveEmployee): Filter | undefined {
  if (state === "input" || state === "approval") return "waiting";
  if (state === "failed" || state === "interrupted") return "alert";
  if (state === "unknown" || state === "unbound") return undefined;
  return state;
}
function elapsed(start: string, end: string, locale: string, justNow: string) {
  const minutes = Math.floor((Date.parse(end) - Date.parse(start)) / 60000);
  if (minutes < 1) return justNow;
  const unit = minutes < 60 ? "minute" : minutes < 1440 ? "hour" : "day";
  const count = Math.floor(minutes / { minute: 1, hour: 60, day: 1440 }[unit]);
  return new Intl.NumberFormat(locale, { style: "unit", unit, unitDisplay: "long" }).format(count);
}
export function EmployeeSheet({ person, slug, close, group }: {
  person: RosterEmployee; slug: string; close: () => void; group: string;
}) {
  const { t, shortStamp } = useI18n();
  const { data: workTypes } = useRead(slug, signal => readWorkTypes(slug, signal), 0, false);
  const { data, error } = useRead(person.id, signal => readProgress(slug, { employee_id: person.id }, "", signal), 0, false);
  const tone = category(person);
  const hint = statusHints[person.state];
  const context = [person.role, group].filter(Boolean).join(" · ");
  const title = (
    <span className="person-caption" data-working={tone === "working" || undefined}>
      <Identity name={person.name} avatar={person.avatar} />
      <span className="person-info">
        <span className="person-name">
          {person.name}
          <span className="presence" data-tone={tone}>{t[person.state]}</span>
        </span>
        <span className="person-context" title={context}>{context}</span>
      </span>
    </span>
  );
  return (
    <Dialog title={title} close={close} sheet>
      <div className="person-sheet">
        {person.observedAt && <p className="muted">{t.synced} <time dateTime={person.observedAt}>{shortStamp(person.observedAt)}</time></p>}
        {hint && <p className="muted">{t[hint]}</p>}
        <div className="person-log-heading">
          <h3>{t.recentLogs}</h3>
          <Link replace to={{ search: "?view=records&employee=" + person.id }} title={t.personalLogs}>
            {t.viewAll} <ChevronRight size={14} aria-hidden="true" />
          </Link>
        </div>
        {error && <p className="muted" role="alert">{t.logsUnavailable}</p>}
        {data && !data.events.length && <p className="muted">{t.noPersonalLogs}</p>}
        <WorkTypeIcons types={workTypes}>
          {data?.events.slice(0, 2).map(row => (
            <article key={row.event_id}>
              <p>{row.summary}</p>
              <footer>
                {row.work_type && <WorkTypeLabel unit={row.unit} type={row.work_type} />}
                <time dateTime={row.at}>{shortStamp(row.at)}</time>
              </footer>
            </article>
          ))}
        </WorkTypeIcons>
      </div>
    </Dialog>
  );
}

export function MemberThreads({ members }: { members: RosterEmployee[] }) {
  const { t } = useI18n();
  if (!members.length) return null;
  return (
    <ul className="member-threads scrollbar-subtle">
      {members.map(person => {
        const state = t[person.state];
        return (
          <li key={person.id} data-working={person.state === "working" || undefined}
            title={[person.name, state].join(" · ")}>
            <Identity name={person.name} avatar={person.avatar} />
            {category(person) === "waiting" && (
              <span className="thread-blocked" title={state}>{t.blocked}</span>
            )}
            <span className="thread-title">{person.name} · {state}</span>
          </li>
        );
      })}
    </ul>
  );
}

type AvatarContext = {
  groupKey?: string;
  asOf: string;
};

export function MemberAvatar({ person, owner, groupKey, asOf }: AvatarContext & {
  person: LiveEmployee;
  owner?: boolean;
}) {
  const { t, locale } = useI18n();
  const duration = person.since ? elapsed(person.since, asOf, locale, t.justNow) : "";
  const label = [owner && t.owner, person.name, person.role, t[person.state], duration]
    .filter(Boolean).join(" · ");
  return (
    <Link
      className="member-avatar"
      data-working={person.state === "working" || undefined}
      to={{ search: "?person=" + person.id + (groupKey ? "&group=" + groupKey : "") }}
      state={{ sheet: true }}
      aria-haspopup="dialog"
      aria-label={label}
      title={label}
    >
      <Identity name={person.name} avatar={person.avatar} />
    </Link>
  );
}

export function MemberAvatars({ members, groupKey, asOf }: AvatarContext & { members: LiveEmployee[] }) {
  const { t } = useI18n();
  const row = useRef<HTMLUListElement>(null);
  const [capacity, setCapacity] = useState(1);
  const [expanded, setExpanded] = useState(false);
  useLayoutEffect(() => {
    const list = row.current!;
    function measure() {
      const style = getComputedStyle(list);
      const overlap = parseFloat(style.paddingInlineStart);
      const size = parseFloat(style.getPropertyValue("--avatar-size"));
      const slots = Math.floor((list.clientWidth - overlap) / (size - overlap));
      setCapacity(Math.max(1, slots));
    }
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(list);
    return () => observer.disconnect();
  }, []);

  const overflow = members.length > capacity;
  const visible = overflow && !expanded ? members.slice(0, capacity - 1) : members;
  const remaining = members.length - visible.length;
  const labelMore = expanded ? t.collapseAvatars : t.showMore(remaining);
  return (
    <ul className="member-avatars" ref={row} data-expanded={overflow && expanded || undefined}>
      {visible.map(person => (
        <li key={person.id}>
          <MemberAvatar person={person} groupKey={groupKey} asOf={asOf} />
        </li>
      ))}
      {overflow && (
        <li>
          <button type="button" className="member-avatar member-more" aria-expanded={expanded}
            aria-label={labelMore} title={labelMore} onClick={() => setExpanded(!expanded)}>
            <span className="avatar" aria-hidden="true">
              {expanded ? <ChevronUp size={16} /> : "+" + remaining}
            </span>
          </button>
        </li>
      )}
    </ul>
  );
}
