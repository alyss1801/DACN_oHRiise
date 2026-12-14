import { ChevronLeft, ChevronRight } from "lucide-react";
import type { ReactNode } from "react";
import "./attendance-calendar.css";

export type CalendarDayStatus = {
  tone: "present" | "remote" | "attention" | "off";
  label: string;
  detail: string;
};

const weekdays = ["T2", "T3", "T4", "T5", "T6", "T7", "CN"];
const legend = [
  { tone: "present", label: "Đủ công" },
  { tone: "remote", label: "WFH" },
  { tone: "attention", label: "Nghỉ phép" },
  { tone: "off", label: "Nghỉ lịch" },
] as const;
const fullDate = new Intl.DateTimeFormat("vi-VN", { dateStyle: "full", timeZone: "UTC" });

function adjacentMonth(month: string, direction: number) {
  const date = new Date(`${month}-01T12:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + direction);
  return date.toISOString().slice(0, 7);
}

export function AttendanceCalendar({ month, today, selectedDay, periodControls, onMonthChange, onDaySelect, dayStatus, children }: {
  month: string;
  today: string;
  selectedDay: string;
  periodControls: ReactNode;
  onMonthChange: (month: string) => void;
  onDaySelect: (date: string) => void;
  dayStatus: (date: string) => CalendarDayStatus | undefined;
  children?: ReactNode;
}) {
  const first = new Date(`${month}-01T12:00:00Z`);
  const offset = (first.getUTCDay() + 6) % 7;
  const end = new Date(first);
  end.setUTCMonth(end.getUTCMonth() + 1, 0);
  const days = end.getUTCDate();
  const totalCells = Math.ceil((offset + days) / 7) * 7;

  return (
    <section className="panel self-calendar" aria-labelledby="self-calendar-title">
      <header className="self-calendar-header">
        <div className="self-calendar-period">
          <h2 id="self-calendar-title">Tháng {Number(month.slice(5))}/{month.slice(0, 4)}</h2>
          <nav className="self-calendar-nav" aria-label="Chuyển tháng">
            <button type="button" className="icon-button" aria-label="Tháng trước" onClick={() => onMonthChange(adjacentMonth(month, -1))}><ChevronLeft size={18} aria-hidden="true" /></button>
            <button type="button" className="secondary-button" onClick={() => onMonthChange(today.slice(0, 7))}>Hôm nay</button>
            <button type="button" className="icon-button" aria-label="Tháng sau" onClick={() => onMonthChange(adjacentMonth(month, 1))}><ChevronRight size={18} aria-hidden="true" /></button>
          </nav>
        </div>
        <ul className="self-calendar-legend" aria-label="Chú giải lịch">
          {legend.map(({ tone, label }) => <li key={tone} data-tone={tone}><span aria-hidden="true" />{label}</li>)}
        </ul>
      </header>
      <div className="self-calendar-filter">{periodControls}</div>
      <div className="self-calendar-canvas" role="group" aria-label="Lịch nghiệp vụ theo tuần">
        {weekdays.map((label) => <span className="self-calendar-weekday" key={label} aria-hidden="true">{label}</span>)}
        {Array.from({ length: totalCells }, (_, index) => {
          const day = index - offset + 1;
          if (day < 1 || day > days) return <span key={`blank-${index}`} aria-hidden="true" />;
          const number = String(day).padStart(2, "0");
          const date = `${month}-${number}`;
          const status = dayStatus(date);
          const weekend = index % 7 >= 5;
          return (
            <button type="button" key={date} className="self-calendar-day" data-weekend={weekend || undefined}
              aria-current={date === today ? "date" : undefined} aria-pressed={date === selectedDay}
              aria-label={`${fullDate.format(new Date(`${date}T12:00:00Z`))} · ${status?.detail ?? "Xem chi tiết ngày"}`}
              onClick={() => onDaySelect(date)}>
              <span className="self-calendar-date">{number}</span>
              {status ? <span className="self-calendar-pill" data-tone={status.tone} title={status.detail}>{status.label}</span>
                : <span className="self-calendar-add" aria-hidden="true">+ Thêm bản ghi</span>}
            </button>
          );
        })}
      </div>
      {children}
    </section>
  );
}
