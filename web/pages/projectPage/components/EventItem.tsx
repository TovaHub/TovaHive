import { useI18n } from "../../../i18n";
import type { LiveEmployee, ProgressEvent } from "../../../../shared/staff";
import { Identity } from "../../../components/common/Avatar";
import { EvidenceList } from "../../../components/common/EvidenceList";
import { WorkTypeLabel } from "./WorkTypeLabel";

export function EventItem({ event, person }: { event: ProgressEvent; person?: LiveEmployee }) {
  const { t, clock } = useI18n();
  const author = event.employee_name || t.unknownEmployee;
  return (
    <article className="record">
      <time className="record-time" dateTime={event.at}>{clock.format(new Date(event.at))}</time>
      <div className="record-body">
        <div className="record-author" data-working={person?.state === "working" || undefined}>
          <Identity name={author} avatar={person?.avatar} />
          <span title={author}>{author}</span>
        </div>
        {event.work_type && <WorkTypeLabel unit={event.unit} type={event.work_type} />}
        <div className="record-content">
          <p className="record-summary">{event.summary}</p>
          {event.evidence && <EvidenceList items={event.evidence} />}
        </div>
      </div>
    </article>
  );
}
