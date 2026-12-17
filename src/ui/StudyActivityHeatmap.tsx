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
  if (count === 0) return 'bg-white/[0.04] border-white/[0.05]';
  if (count === 1) return 'bg-[#173A5E] border-[#2563EB]/30';
  if (count <= 3) return 'bg-[#1D4ED8]/75 border-[#3B82F6]/45';
  if (count <= 5) return 'bg-[#2563EB] border-[#60A5FA]/50';
  return 'bg-[#34D399] border-[#6EE7B7]/60';
}

/**
 * 16-week study activity heatmap aligned to Israeli Sunday–Saturday weeks.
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
    <section className="rounded-2xl surface-panel p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-[#F3F6FA] flex items-center gap-2">
          <CalendarDays className="h-4 w-4 text-[#60A5FA]" />
          <span>{lang === 'he' ? 'מפת פעילות למידה (16 שבועות)' : 'Study Activity (16 Weeks)'}</span>
        </h3>
        <span className="text-xs text-[#8B98A8] tabular-nums">
          {lang === 'he'
            ? `${activeDaysCount} ימי למידה · ${totalEventsInWindow} פעולות`
            : `${activeDaysCount} active day${activeDaysCount === 1 ? '' : 's'} · ${totalEventsInWindow} log${totalEventsInWindow === 1 ? '' : 's'}`}
        </span>
      </div>

      {/* Scrollable grid for narrow mobile screens */}
      <div className="overflow-x-auto pb-1" dir="ltr">
        <div className="inline-flex items-start gap-2 min-w-max">
          <div className="grid grid-rows-7 gap-[5px] text-[10px] text-[#6C788B] font-mono pt-0.5 select-none">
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
                      className={`h-3 w-3 rounded-[3px] border transition-transform duration-100 ${intensityClass(
                        cell.count,
                        cell.isFuture,
                      )} ${
                        cell.isFuture
                          ? 'pointer-events-none'
                          : 'cursor-pointer hover:scale-125 focus-visible:scale-125'
                      } ${isSelected ? 'ring-1 ring-[#93C5FD]' : ''}`}
                    />
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Interactive Day Readout & Legend */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-white/[0.06] text-[11px] text-[#8B98A8]">
        <div className="min-h-[16px] tabular-nums">
          {selectedCell && !selectedCell.isFuture ? (
            <span className="text-[#CBD5E1]">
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
            <span>
              {totalEventsInWindow === 0
                ? lang === 'he'
                  ? 'עדכן שליטה, תרגול או סיים משאב כדי למלא את המפה.'
                  : 'Update mastery, practice, or complete a resource to light up your timeline.'
                : lang === 'he'
                  ? 'העבר עכבר או לחץ על יום לפירוט.'
                  : 'Hover or tap any day to inspect activity.'}
            </span>
          )}
        </div>

        <div className="inline-flex items-center gap-1.5 shrink-0" aria-hidden="true">
          <span>{lang === 'he' ? 'פחות' : 'Less'}</span>
          <span className="h-2.5 w-2.5 rounded-[2px] border border-white/[0.05] bg-white/[0.04]" />
          <span className="h-2.5 w-2.5 rounded-[2px] border border-[#2563EB]/30 bg-[#173A5E]" />
          <span className="h-2.5 w-2.5 rounded-[2px] border border-[#3B82F6]/45 bg-[#1D4ED8]/75" />
          <span className="h-2.5 w-2.5 rounded-[2px] border border-[#60A5FA]/50 bg-[#2563EB]" />
          <span className="h-2.5 w-2.5 rounded-[2px] border border-[#6EE7B7]/60 bg-[#34D399]" />
          <span>{lang === 'he' ? 'יותר' : 'More'}</span>
        </div>
      </div>
    </section>
  );
}
