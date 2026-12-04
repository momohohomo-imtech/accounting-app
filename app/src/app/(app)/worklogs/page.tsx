import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { buildMonthGrid, WEEKDAY_LABELS } from "@/lib/calendar";
import { workLogColorCellClass } from "@/lib/workLogColors";
import { siteColorStyle } from "@/lib/siteColor";
import { buildWorkLogSummary, buildSiteAggregate, workTitleOneLine } from "@/lib/workLogSummary";
import { WorkLogMonthFilter } from "@/components/WorkLogMonthFilter";
import { WorkLogExportButtons } from "@/components/WorkLogExportButtons";
import { WorkLogDayEditor } from "@/components/WorkLogDayEditor";
import { WorkLogSummaryTable } from "@/components/WorkLogSummaryTable";
import { SiteAggregateTable } from "@/components/SiteAggregateTable";
import { SiteColorLegend } from "@/components/SiteColorLegend";
import { AutoPrint } from "@/components/AutoPrint";
import { PageTabs } from "@/components/PageTabs";
import { BusinessTripFilter } from "@/components/BusinessTripFilter";
import { TripLogList } from "@/components/TripLogList";
import { monthRange, monthRangeLabel } from "@/lib/dateRange";
import { cx } from "@/lib/cx";
import type { WorkLog } from "@/lib/types";
import { fetchAllRows, fetchAllData } from "@/lib/supabaseFetchAll";
import { nowKst, nowKstParts } from "@/lib/kstDate";
import { loadTripProjectDocs } from "@/lib/tripLogDocs";
import { getCurrentRole } from "@/lib/currentRole";
import { loadTodoBoard, todoPriorityReady, todoTableReady } from "@/lib/todoLoad";
import { loadRulesAndGenerate } from "@/lib/todoRuleLoad";
import { TodoBoard, TodoMonthNav } from "@/components/TodoBoard";

const HOLIDAY_TITLE = "휴무";
// 탭 순서: 작업일지 · 할 일 · 출장일지(11/29 사용자 결정). "할 일"은 111 SQL 실행 전엔 숨김.
const TABS = [
  { key: "calendar", label: "작업일지" },
  { key: "todo", label: "할 일" },
  { key: "trip", label: "출장일지" },
];
const TRIP_FLOOR_YEAR = 2026;

export default async function WorkLogsPage({
  searchParams,
}: {
  searchParams: Promise<{
    tab?: string;
    year?: string;
    month?: string;
    day?: string;
    printSummary?: string;
    site?: string;
    project?: string;
    open?: string;
  }>;
}) {
  const { tab, year, month, day, printSummary, site, open } = await searchParams;
  const todoReady = await todoTableReady(await createClient());
  const tabs = todoReady ? TABS : TABS.filter((t) => t.key !== "todo");
  const activeTab = tab === "trip" ? "trip" : tab === "todo" && todoReady ? "todo" : "calendar";

  return (
    <div className="space-y-4">
      <div className="print:hidden">
        <PageTabs basePath="/worklogs" tabs={tabs} active={activeTab} />
      </div>
      {activeTab === "trip" ? (
        <BusinessTripSection year={year} month={month} site={site} open={open} />
      ) : activeTab === "todo" ? (
        <TodoSection year={year} month={month} />
      ) : (
        <WorkLogCalendarSection year={year} month={month} day={day} printSummary={printSummary} />
      )}
    </div>
  );
}

// 할 일 달력(111 SQL todos, 11/29 사용자 요청) — 맨 위는 오늘(날짜를 누르면 그날) 할 일, 아래는 그 달 달력 + 반복 할 일(112 SQL, 11/30).
// 모든 계정이 같이 보고 관리자·직원만 고침(조회 전용은 보기만, 세무사는 이 화면에 못 들어옴 — 미들웨어).
async function TodoSection({ year, month }: { year?: string; month?: string }) {
  const now = nowKst();
  const today = nowKstParts().date;
  const y = Number(year);
  const m = Number(month);
  const selectedYear = Number.isInteger(y) && y >= 1900 && y <= 9999 ? y : now.year;
  const selectedMonth = Number.isInteger(m) && m >= 1 && m <= 12 ? m : now.month;
  const pad = (n: number) => String(n).padStart(2, "0");
  const monthStart = `${selectedYear}-${pad(selectedMonth)}-01`;
  const monthEnd = `${selectedYear}-${pad(selectedMonth)}-${pad(new Date(selectedYear, selectedMonth, 0).getDate())}`;
  const supabase = await createClient();
  const role = await getCurrentRole();
  const canEdit = role === "admin" || role === "staff";
  // 반복 할 일의 오늘까지 몫을 먼저 할 일로 만들고(관리자·직원) 할 일을 불러옴 — 방금 만든 오늘 몫이 바로 보이게
  // 1순위 칸(113 SQL)이 있는지는 같이 확인(실행 전이면 1순위 체크칸을 숨김)
  const [ruleLoad, priorityReady] = await Promise.all([loadRulesAndGenerate(supabase, { today, canEdit }), todoPriorityReady(supabase)]);
  const { todos, error } = await loadTodoBoard(supabase, { from: monthStart, to: monthEnd, today });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-bold text-slate-900">할 일</h1>
        <TodoMonthNav year={selectedYear} month={selectedMonth} today={today} />
      </div>
      {error ? (
        <p className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">할 일을 불러오지 못했습니다: {error}</p>
      ) : (
        // 달을 바꾸면 새로 그림(맨 위 칸은 다시 오늘) — 쓰던 할 일은 달 이동 링크에서 저장할지 먼저 물어봄
        <TodoBoard
          key={`${selectedYear}-${selectedMonth}`}
          year={selectedYear}
          month={selectedMonth}
          today={today}
          todos={todos}
          canEdit={canEdit}
          rules={ruleLoad.rules}
          ruleError={ruleLoad.error}
          priorityReady={priorityReady}
        />
      )}
    </div>
  );
}

// 출장일지(새 방식, 090) — 작업일지 팝업에서 "출장"을 체크한 날짜를 프로젝트별 한 장으로(불러오기는 보고서 "출장 현황"과 같이 씀).
async function BusinessTripSection({
  year,
  month,
  site,
  open,
}: {
  year?: string;
  month?: string;
  site?: string;
  open?: string;
}) {
  const supabase = await createClient();
  const { year: currentYear, month: currentMonth } = nowKst();
  const selectedYear = year ? Number(year) : currentYear;
  const selectedMonth = month ?? "all";
  const { start, end } = monthRange(selectedYear, selectedMonth, currentMonth);
  const { docs, siteOptions, tableMissing: tripTableMissing } = await loadTripProjectDocs(supabase, {
    year: selectedYear,
    start,
    end,
    site,
    periodLabel: monthRangeLabel(selectedYear, selectedMonth, currentMonth),
  });

  const years = Array.from({ length: currentYear - TRIP_FLOOR_YEAR + 1 }, (_, i) => currentYear - i);
  if (!years.includes(selectedYear)) years.unshift(selectedYear);
  years.sort((a, b) => b - a);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-bold text-slate-900">출장일지</h1>
        <BusinessTripFilter
          years={years}
          selectedYear={selectedYear}
          selectedMonth={selectedMonth}
          siteOptions={siteOptions}
          selectedSite={site ?? ""}
          projectOptions={[]}
          selectedProject=""
        />
      </div>
      {tripTableMissing ? (
        <p className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
          새 출장일지 표가 아직 없습니다 — Supabase SQL Editor에서 <code>090_trip_log_days.sql</code>을 실행하면, 작업일지
          팝업에서 &lsquo;출장&rsquo;을 체크한 날짜가 프로젝트별로 여기에 모입니다.
        </p>
      ) : (
        <TripLogList docs={docs} openProjectId={open} />
      )}
    </div>
  );
}

async function WorkLogCalendarSection({
  year,
  month,
  day,
  printSummary,
}: {
  year?: string;
  month?: string;
  day?: string;
  printSummary?: string;
}) {
  const isolateSummary = printSummary === "1";
  const now = nowKst();
  const selectedYear = year ? Number(year) : now.year;
  const selectedMonth = month ? Number(month) : now.month;

  const supabase = await createClient();
  const pad = (n: number) => String(n).padStart(2, "0");
  const monthStart = `${selectedYear}-${pad(selectedMonth)}-01`;
  const lastDay = new Date(selectedYear, selectedMonth, 0).getDate();
  const monthEnd = `${selectedYear}-${pad(selectedMonth)}-${pad(lastDay)}`;

  // 작업 집계는 내용이 빈 줄이 앞 줄 내용을 이어받아서, 그 해 1월 1일부터 가져와 정한 뒤 이 달 줄만 셈
  // (lib/workLogSummary.ts resolveWorkLogTitles). 달력 등 나머지는 이 달 줄만 씀.
  const [yearToMonthLogs, allDates, { data: sites }, tripLogs] = await Promise.all([
    fetchAllRows<WorkLog>((from, to) =>
      supabase
        .from("work_logs")
        .select("*, projects(name)")
        .gte("log_date", `${selectedYear}-01-01`)
        .lte("log_date", monthEnd)
        .order("log_date", { ascending: true })
        .order("sort_order", { ascending: true })
        .order("id", { ascending: true })
        .range(from, to)
    ),
    fetchAllRows<{ log_date: string }>((from, to) =>
      supabase.from("work_logs").select("log_date").order("log_date", { ascending: true }).range(from, to)
    ),
    fetchAllData((from, to) =>
      supabase.from("sites").select("id, name, color").order("name").order("id").range(from, to)
    ),
    // 새 출장일지(090)에서 출장으로 체크된 날짜 — 표가 없으면(090 실행 전) 비어 있음.
    supabase.from("trip_log_days").select("work_date").gte("work_date", monthStart).lte("work_date", monthEnd),
  ]);

  const rows = yearToMonthLogs.filter((l) => l.log_date >= monthStart);
  const logsByDate = new Map<string, WorkLog[]>();
  const holidayDates = new Set<string>();
  const unassignedDates = new Set<string>();
  for (const l of rows) {
    const arr = logsByDate.get(l.log_date) ?? [];
    arr.push(l);
    logsByDate.set(l.log_date, arr);
    if ((l.title ?? "").trim() === HOLIDAY_TITLE) holidayDates.add(l.log_date);
    if (l.site_id && !l.project_id) unassignedDates.add(l.log_date);
  }

  const tripDates = new Set((tripLogs.data ?? []).map((t) => t.work_date as string));

  const siteNameById = new Map((sites ?? []).map((s) => [s.id, s.name]));
  const siteColorById = new Map((sites ?? []).map((s) => [s.id, s.color]));
  const monthRange = { from: monthStart, to: monthEnd };
  const monthlySummary = buildWorkLogSummary(yearToMonthLogs, sites ?? [], monthRange);
  const siteAggregate = buildSiteAggregate(yearToMonthLogs, sites ?? [], monthRange);

  const monthsByYear = new Map<number, Set<number>>();
  for (const { log_date } of allDates) {
    const y = Number(log_date.slice(0, 4));
    const m = Number(log_date.slice(5, 7));
    const set = monthsByYear.get(y) ?? new Set<number>();
    set.add(m);
    monthsByYear.set(y, set);
  }
  const savedYears = Array.from(monthsByYear.keys()).sort((a, b) => b - a);

  const weeks = buildMonthGrid(selectedYear, selectedMonth);
  const basePath = `/worklogs?year=${selectedYear}&month=${selectedMonth}`;
  const dayKey = day ? `${selectedYear}-${pad(selectedMonth)}-${pad(Number(day))}` : null;

  return (
    <div className="space-y-4">
      {isolateSummary && <AutoPrint cleanupHref={basePath} />}

      <div className={isolateSummary ? "space-y-4 print:hidden" : "space-y-4"}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-2xl font-bold text-slate-900">
            작업일지{" "}
            <span className="hidden text-lg font-normal text-slate-500 print:inline">
              {selectedYear}년 {selectedMonth}월
            </span>
          </h1>
          <WorkLogExportButtons
            year={selectedYear}
            month={selectedMonth}
            weeks={weeks}
            logs={rows.map((l) => ({ log_date: l.log_date, title: l.title, color: l.color, site_id: l.site_id }))}
            sites={sites ?? []}
          />
        </div>

        <div className="print:hidden">
          <WorkLogMonthFilter year={selectedYear} month={selectedMonth} />
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 print:hidden">
          <span className="flex items-center gap-1.5">
            <span className="h-3 w-3 rounded-sm bg-red-50 ring-1 ring-inset ring-red-200" />
            공휴일
          </span>
          <span className="flex items-center gap-1.5">
            <span className="rounded bg-indigo-600 px-1.5 py-0.5 text-[10px] font-medium text-white">출장일지</span>
            출장일지 있음
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-1.5 w-1.5 rounded-full bg-red-500" />
            프로젝트 미선정 작업일지 있음
          </span>
          <span>현장 색상은 아래 &quot;현장별 색상&quot; 참고</span>
        </div>

        <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm print:rounded-none print:border-0 print:shadow-none print:overflow-visible">
          <div className="min-w-[900px] print:min-w-0 print:w-full">
            <div className="grid grid-cols-7 border-b border-slate-200 bg-slate-50 text-center text-xs font-semibold text-slate-500">
              {WEEKDAY_LABELS.map((w, i) => (
                <div
                  key={w}
                  className={cx(
                    "py-2",
                    i === 0 && "text-red-500",
                    i === 6 && "text-blue-500"
                  )}
                >
                  {w}
                </div>
              ))}
            </div>
            {weeks.map((week) => (
              <div key={week[0].dateKey} className="grid grid-cols-7">
                {week.map((cell) => {
                  const isHoliday = holidayDates.has(cell.dateKey);
                  const hasTrip = tripDates.has(cell.dateKey);
                  const cellClass = cx(
                    "flex min-h-[110px] flex-col gap-0.5 border-b border-r border-slate-200 p-1.5 text-xs last:border-r-0",
                    !cell.inMonth && "bg-slate-50",
                    isHoliday && "bg-red-50"
                  );
                  const dayLabel = (
                    <span className="flex items-center justify-end gap-1">
                      {unassignedDates.has(cell.dateKey) && (
                        <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-red-500" title="프로젝트 미선정 작업일지 있음" />
                      )}
                      <span
                        className={cx(
                          "tabular-nums text-[11px]",
                          !cell.inMonth
                            ? "text-slate-300"
                            : isHoliday
                              ? "font-bold text-red-600"
                              : cell.weekday === 0
                                ? "text-red-500"
                                : cell.weekday === 6
                                  ? "text-blue-500"
                                  : "text-slate-500"
                        )}
                      >
                        {cell.day}
                      </span>
                    </span>
                  );

                  if (!cell.inMonth) {
                    return (
                      <div key={cell.dateKey} className={cellClass}>
                        {dayLabel}
                      </div>
                    );
                  }

                  return (
                    <Link key={cell.dateKey} href={`${basePath}&day=${cell.day}`} className={cx(cellClass, "hover:bg-slate-50")}>
                      {dayLabel}
                      <div className="flex flex-1 flex-col gap-0.5">
                        {hasTrip && (
                          <span className="truncate rounded bg-indigo-600 px-1 py-0.5 leading-tight font-medium text-white">
                            *출장일지*
                          </span>
                        )}
                        {(logsByDate.get(cell.dateKey) ?? []).map((log) => {
                          // 여러 줄 내용은 달력에선 한 줄(" / "로 이음 — 11/29 사용자 "달력에는 한 줄이어도 괜찮아요"), 마우스를 올리면 전체
                          const label = workTitleOneLine(log.title) || (log.site_id ? siteNameById.get(log.site_id) : "") || "";
                          if (!label) return null;
                          return (
                            <span
                              key={log.id}
                              title={log.title?.includes("\n") ? log.title : undefined}
                              style={log.site_id ? siteColorStyle(log.site_id, siteColorById.get(log.site_id)) : undefined}
                              className={cx(
                                "truncate rounded px-1 py-0.5 leading-tight print:whitespace-normal print:overflow-visible",
                                !log.site_id && workLogColorCellClass(log.color)
                              )}
                            >
                              {label}
                            </span>
                          );
                        })}
                      </div>
                    </Link>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className={cx("rounded-2xl border border-slate-200 bg-white p-5 shadow-sm", !isolateSummary && "print:hidden")}>
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 className="font-semibold text-slate-900">
            {selectedYear}년 {selectedMonth}월 작업 집계 (현장·내용별 일수)
          </h2>
          <Link
            href={`${basePath}&printSummary=1`}
            className="inline-flex items-center rounded-lg border border-slate-300 px-3 py-1.5 text-xs text-slate-600 hover:bg-slate-100 print:hidden"
          >
            인쇄
          </Link>
        </div>
        <WorkLogSummaryTable
          rows={monthlySummary}
          emptyMessage="이 달에 현장이 지정된 작업일지가 없습니다."
          year={selectedYear}
        />
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm print:hidden">
        <h2 className="mb-3 font-semibold text-slate-900">
          현장집계 — 현장별 작업 종류 수·일수 ({selectedYear}년 {selectedMonth}월)
        </h2>
        <SiteAggregateTable
          rows={siteAggregate}
          year={selectedYear}
          emptyMessage="이 달에 현장이 지정된 작업일지가 없습니다."
        />
      </div>

      {savedYears.length > 0 && (
        <div className="space-y-2 rounded-2xl border border-slate-200 bg-white p-5 text-sm shadow-sm print:hidden">
          <p className="text-xs font-semibold text-slate-500">저장된 연/월</p>
          <div className="space-y-1.5">
            {savedYears.map((y) => (
              <div key={y} className="flex flex-wrap items-center gap-1.5">
                <span className="w-14 shrink-0 tabular-nums text-xs text-slate-500">{y}년</span>
                {Array.from(monthsByYear.get(y) ?? []).sort((a, b) => a - b).map((m) => (
                  <Link
                    key={m}
                    href={`/worklogs?year=${y}&month=${m}`}
                    className={cx(
                      "rounded-lg px-2.5 py-1 text-xs font-medium transition-colors",
                      y === selectedYear && m === selectedMonth
                        ? "bg-brand-navy text-white"
                        : "border border-slate-300 text-slate-600 hover:bg-slate-100"
                    )}
                  >
                    {m}월
                  </Link>
                ))}
              </div>
            ))}
          </div>
        </div>
      )}

      <SiteColorLegend sites={sites ?? []} />

      {dayKey && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-brand-ink/50 p-4 py-10 print:hidden">
          <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl">
            <WorkLogDayEditor dateKey={dayKey} closeHref={basePath} />
          </div>
        </div>
      )}
    </div>
  );
}
