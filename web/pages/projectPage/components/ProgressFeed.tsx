import { useI18n } from "../../../i18n";
import { useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { ProgressEvent } from "../../../../shared/staff";
import { readProgress, type ProgressFilters } from "../../../api/progress";
import { useRead } from "../../../hooks/use-read";
import { ToastError } from "../../../components/common/toast";
import type { RosterEmployee } from "../../../hooks/use-live";
import { EventItem } from "./EventItem";

export function ProgressFeed({
  slug,
  authors,
  filters,
  connect,
  filtered,
  clear,
  emptyTitle,
}: {
  slug: string;
  authors: ReadonlyMap<string, RosterEmployee>;
  filters: ProgressFilters;
  connect?: () => void;
  filtered: boolean;
  clear: () => void;
  emptyTitle?: string;
}) {
  const { t, day } = useI18n();
  const [pages, setPages] = useState([""]);
  const cursor = pages.at(-1) || "";
  const [revision, retry] = useState(0);
  const { data, error } = useRead(
    JSON.stringify([slug, filters, cursor]),
    (signal) => readProgress(slug, filters, cursor, signal),
    revision,
    !cursor,
  );
  const date = new Date();
  const today = day.format(date);
  date.setDate(date.getDate() - 1);
  const yesterday = day.format(date);
  const groups = new Map<string, ProgressEvent[]>();
  for (const row of data?.events || []) {
    const label = day.format(new Date(row.at));
    if (!groups.has(label)) groups.set(label, []);
    groups.get(label)!.push(row);
  }
  return (
    <div className="feed-scroll scrollbar-subtle" key={cursor}>
      <ToastError message={error} />
      {error && !data && (
        <button className="text-btn feed-retry" onClick={() => retry((n) => n + 1)}>
          {t.reloadLogs}
        </button>
      )}
      {data && !data.events.length && (
        <div className="feed-empty">
          <h3>{filtered ? t.noLogMatches : emptyTitle || t.emptyLogs}</h3>
          {filtered && (
            <button className="text-btn" onClick={clear}>
              {t.clear}
            </button>
          )}
          {!filtered && connect && (
            <button className="text-btn" onClick={connect}>
              {t.connect}
            </button>
          )}
        </div>
      )}
      {Array.from(groups, ([date, rows]) => (
        <section key={date} className="feed-day">
          <h3>{date === today ? t.today : date === yesterday ? t.yesterday : date}</h3>
          <ol>
            {rows.map((row) => (
              <li key={row.event_id}>
                <EventItem event={row} person={authors.get(row.employee_id)} />
              </li>
            ))}
          </ol>
        </section>
      ))}
      {(pages.length > 1 || data?.next_cursor) && (
        <nav aria-label={t.pagination} className="feed-pagination">
          <button
            className="icon"
            aria-label={t.previousPage}
            disabled={pages.length === 1}
            onClick={() => setPages((p) => p.slice(0, -1))}
          >
            <ChevronLeft size={17} />
          </button>
          <span>{t.page(pages.length)}</span>
          <button
            className="icon"
            aria-label={t.nextPage}
            disabled={!data?.next_cursor}
            onClick={() => {
              if (data?.next_cursor) setPages([...pages, data.next_cursor]);
            }}
          >
            <ChevronRight size={17} />
          </button>
        </nav>
      )}
    </div>
  );
}
