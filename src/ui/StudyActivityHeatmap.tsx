import { useMemo, useState } from 'react';
import { CalendarDays } from 'lucide-react';
import type { StudyActivityEvent } from '../domain/types';
import {
  DEFAULT_ISRAEL_TIMEZONE,
  formatCalendarDateDisplay,
  getTodayInTimeZone,
} from '../domain/dates/israelCalendar';

interface StudyActivityHeatmapProps {
  events: StudyActivityEvent[];
  timezone?: string;
  lang: 'en' | 'he';
  weeks?: number;
}

interface DayCell {
  date: string; // YYYY-MM-DD
  count: number;
  masteryUps: number;
  isFuture: boolean;
}

function addDaysToIsoDate(isoDate: string, deltaDays: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y!, m! - 1, d! + deltaDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

function getIsoWeekdaySun0(isoDate: string): number {
  const [y, m, d] = isoDate.split('-').map(Number);
  return new Date(Date.UTC(y!, m! - 1, d!)).getUTCDay(); // 0 = Sunday (Israeli week start)
}

function intensityClass(count: number, isFuture: boolean): string {
  if (isFuture) return 'bg-transparent border-transparent';
  if (count === 0) return 'bg-[#F4F3EF]/[0.04] border-[#F4F3EF]/[0.05]';
  if (count === 1) return 'bg-[#253112] border-[#C8FF2E]/20';
  if (count <= 3) return 'bg-[#466016] border-[#C8FF2E]/35';
  if (count <= 5) return 'bg-[#82B51B] border-[#C8FF2E]/60';
  return 'bg-[#C8FF2E] border-[#E8FFA8]/80 shadow-[0_0_8px_rgba(200,255,46,0.4)]';
}

/**
 * 16-week Signal telemetry activity heatmap aligned to Israeli Sunday–Saturday weeks.
 * Powered strictly by recorded local StudyActivityEvent rows (zero fabricated data).
 */
export function StudyActivityHeatmap({
  events,
  timezone = DEFAULT_ISRAEL_TIMEZONE,
  lang,
  weeks = 16,
}: StudyActivityHeatmapProps) {
  const [selectedCell, setSelectedCell] = useState<DayCell | null>(null);

  const { columns, activeDaysCount, totalEventsInWindow } = useMemo(() => {
    const today = getTodayInTimeZone(new Date(), timezone);
    const todayWeekday = getIsoWeekdaySun0(today); // 0=Sun..6=Sat
    const endSaturday = addDaysToIsoDate(today, 6 - todayWeekday);
    const totalDays = weeks * 7;
    const startSunday = addDaysToIsoDate(endSaturday, -(totalDays - 1));

    const countsByDate = new Map<string, { count: number; masteryUps: number }>();
    for (const ev of events) {
      if (ev.localDate < startSunday || ev.localDate > today) continue;
      const cur = countsByDate.get(ev.localDate) ?? { count: 0, masteryUps: 0 };
      cur.count += 1;
      if (ev.eventType === 'mastery_up') cur.masteryUps += 1;
      countsByDate.set(ev.localDate, cur);
    }

    const cols: DayCell[][] = [];
    let activeDays = 0;
    let totalEvents = 0;

    for (let w = 0; w < weeks; w += 1) {
      const col: DayCell[] = [];
      for (let d = 0; d < 7; d += 1) {
        const date = addDaysToIsoDate(startSunday, w * 7 + d);
        const isFuture = date > today;
        const entry = countsByDate.get(date);
        const count = entry?.count ?? 0;
        const masteryUps = entry?.masteryUps ?? 0;
        if (!isFuture && count > 0) {
          activeDays += 1;
          totalEvents += count;
        }
        col.push({ date, count, masteryUps, isFuture });
      }
      cols.push(col);
    }

    return { columns: cols, activeDaysCount: activeDays, totalEventsInWindow: totalEvents };
  }, [events, timezone, weeks]);

  const dayLabels = lang === 'he' ? ['א', '', 'ג', '', 'ה', '', 'ש'] : ['S', '', 'T', '', 'T', '', 'S'];

  return (
    <section className="rounded-lg surface-panel p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-[#F4F3EF] flex items-center gap-2">
          <CalendarDays className="h-4 w-4 text-[#C8FF2E]" />
          <span>{lang === 'he' ? 'מפת פעילות למידה (16 שבועות)' : 'Study Activity (16 Weeks)'}</span>
        </h3>
        <span className="font-mono text-xs text-[#A9A8A1] tabular-nums">
          {lang === 'he'
            ? `${activeDaysCount} ימי למידה · ${totalEventsInWindow} פעולות`
            : `${activeDaysCount} active day${activeDaysCount === 1 ? '' : 's'} · ${totalEventsInWindow} log${totalEventsInWindow === 1 ? '' : 's'}`}
        </span>
      </div>

      {/* Scrollable telemetry matrix for narrow mobile screens */}
      <div className="overflow-x-auto pb-1" dir="ltr">
        <div className="inline-flex items-start gap-2 min-w-max">
          <div className="grid grid-rows-7 gap-[5px] text-[10px] text-[#76756E] font-mono pt-0.5 select-none">
            {dayLabels.map((lbl, i) => (
              <span key={i} className="h-3 leading-3 text-center w-3">
                {lbl}
              </span>
            ))}
          </div>

          <div
            className="flex gap-[5px]"
            role="grid"
            aria-label={lang === 'he' ? 'מפת פעילות למידה יומית' : 'Daily study activity heatmap'}
          >
            {columns.map((col, wIdx) => (
              <div key={wIdx} className="grid grid-rows-7 gap-[5px]" role="row">
                {col.map((cell) => {
                  const isSelected = selectedCell?.date === cell.date;
                  return (
                    <button
                      key={cell.date}
                      type="button"
                      disabled={cell.isFuture}
                      onMouseEnter={() => setSelectedCell(cell)}
                      onFocus={() => setSelectedCell(cell)}
                      onClick={() => setSelectedCell(cell)}
                      aria-label={`${cell.date}: ${cell.count} study actions`}
                      className={`h-3 w-3 rounded-[2px] border transition-transform duration-100 ${intensityClass(
                        cell.count,
                        cell.isFuture,
                      )} ${
                        cell.isFuture
                          ? 'pointer-events-none'
                          : 'cursor-pointer hover:scale-125 focus-visible:scale-125'
                      } ${isSelected ? 'ring-1 ring-[#C8FF2E]' : ''}`}
                    />
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Interactive Day Readout & Telemetry Legend */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-[#F4F3EF]/[0.07] text-[11px] text-[#76756E]">
        <div className="min-h-[16px] font-mono tabular-nums">
          {selectedCell && !selectedCell.isFuture ? (
            <span className="text-[#F4F3EF]">
              {formatCalendarDateDisplay(selectedCell.date, lang)} —{' '}
              {selectedCell.count === 0
                ? lang === 'he'
                  ? 'ללא פעילות מתועדת'
                  : 'No logged activity'
                : lang === 'he'
                  ? `${selectedCell.count} פעולות${selectedCell.masteryUps > 0 ? ` (${selectedCell.masteryUps} עליות שליטה)` : ''}`
                  : `${selectedCell.count} study action${selectedCell.count === 1 ? '' : 's'}${selectedCell.masteryUps > 0 ? ` (${selectedCell.masteryUps} mastery up)` : ''}`}
            </span>
          ) : (
            <span className="font-sans text-[#A9A8A1]">
              {totalEventsInWindow === 0
                ? lang === 'he'
                  ? 'עדכן שליטה, תרגול או סיים משאב כדי למלא את המפה.'
                  : 'Update mastery, practice, or complete a resource to illuminate your timeline.'
                : lang === 'he'
                  ? 'העבר עכבר או לחץ על יום לפירוט.'
                  : 'Hover or tap any day to inspect activity.'}
            </span>
          )}
        </div>

        <div className="inline-flex items-center gap-1.5 shrink-0 font-mono text-[10px]" aria-hidden="true">
          <span>{lang === 'he' ? 'פחות' : 'Less'}</span>
          <span className="h-2.5 w-2.5 rounded-[2px] border border-[#F4F3EF]/[0.05] bg-[#F4F3EF]/[0.04]" />
          <span className="h-2.5 w-2.5 rounded-[2px] border border-[#C8FF2E]/20 bg-[#253112]" />
          <span className="h-2.5 w-2.5 rounded-[2px] border border-[#C8FF2E]/35 bg-[#466016]" />
          <span className="h-2.5 w-2.5 rounded-[2px] border border-[#C8FF2E]/60 bg-[#82B51B]" />
          <span className="h-2.5 w-2.5 rounded-[2px] border border-[#E8FFA8]/80 bg-[#C8FF2E]" />
          <span>{lang === 'he' ? 'יותר' : 'More'}</span>
        </div>
      </div>
    </section>
  );
}
