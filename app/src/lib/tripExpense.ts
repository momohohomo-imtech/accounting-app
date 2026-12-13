// 출장비(12/13 사용자 요청 "매입장에 출장비 항목을 만들고 체크 · 매입매출 내역서에 출장비 O · 매입장 색인에 출장일 지출 보기",
// 사용자 결정: 출장일 = 작업일지에서 출장을 체크한 날(출장일지 trip_log_days) 전부 · 평균은 "출장일에 찍힌 출장비 체크 거래만").
// 117 SQL transactions.is_trip_expense. 화면·서버 공용 계산만(DB 없음). 검사: tripExpense.test.ts
import { tripRunCount } from "@/lib/tripLog";

/** 매입매출장 주소 ?trip= — days: 출장 간 날짜의 거래 전부, fee: 출장비로 체크한 거래(날짜 상관없이) */
export type TripFilter = "" | "days" | "fee";

export function parseTripFilter(value: string | undefined | null): TripFilter {
  return value === "days" || value === "fee" ? value : "";
}

export type TripDayLite = { work_date: string; staff_count: number; helper_count: number; projectName?: string | null };

type TripTx = { id: string; trans_date: string; is_trip_expense?: boolean | null; payment_group_id?: string | null };

/** 출장 간 날짜(같은 날 여러 프로젝트면 하루) */
export function tripDateSet(days: Pick<TripDayLite, "work_date">[]): Set<string> {
  return new Set(days.map((d) => d.work_date));
}

/**
 * 매입매출장 거르기 — 한 결제 묶음은 한 줄만 맞아도 묶음째(글자 검색과 같게 — 매입장은 묶음을 한 줄로 보여 줌).
 * days = 거래일이 출장 간 날, fee = 출장비 체크.
 */
export function applyTripFilter<T extends TripTx>(rows: T[], filter: TripFilter, tripDates: Set<string>): T[] {
  if (!filter) return rows;
  const hit = (t: T) => (filter === "days" ? tripDates.has(t.trans_date) : Boolean(t.is_trip_expense));
  const groups = new Set(rows.filter((t) => t.payment_group_id && hit(t)).map((t) => t.payment_group_id));
  return rows.filter((t) => hit(t) || (t.payment_group_id ? groups.has(t.payment_group_id) : false));
}

const DAY_MS = 24 * 60 * 60 * 1000;
const dayNumber = (date: string) => Math.round(Date.parse(`${date}T00:00:00Z`) / DAY_MS);

export type TripRun = { from: string; to: string; days: number; projects: string[] };

/** 출장 묶음 — 달력에서 이어진 출장 날짜는 한 번(프로젝트 한눈에 보기의 출장 횟수와 같은 기준), 최근 묶음이 위 */
export function tripRuns(days: TripDayLite[]): TripRun[] {
  const byDate = new Map<string, string[]>();
  for (const d of days) {
    const names = byDate.get(d.work_date) ?? [];
    const name = d.projectName?.trim();
    if (name && !names.includes(name)) names.push(name);
    byDate.set(d.work_date, names);
  }
  const dates = Array.from(byDate.keys()).sort();
  const runs: TripRun[] = [];
  for (const date of dates) {
    const last = runs.at(-1);
    if (last && dayNumber(date) - dayNumber(last.to) === 1) {
      last.to = date;
      last.days += 1;
      for (const n of byDate.get(date) ?? []) if (!last.projects.includes(n)) last.projects.push(n);
    } else {
      runs.push({ from: date, to: date, days: 1, projects: [...(byDate.get(date) ?? [])] });
    }
  }
  return runs.reverse();
}

/** 묶음마다 그 기간 거래 수(이미 거른 목록 기준 — 한 결제 묶음은 한 건) */
export function tripRunCounts(runs: TripRun[], rows: TripTx[]): number[] {
  return runs.map((r) => {
    const inRun = rows.filter((t) => t.trans_date >= r.from && t.trans_date <= r.to);
    return new Set(inRun.map((t) => t.payment_group_id || t.id)).size;
  });
}

/** 묶음 이름 — "12/03~12/05 가짜 프로젝트 외 1곳 · 3일" */
export function tripRunLabel(r: TripRun): string {
  const md = (d: string) => `${d.slice(5, 7)}/${d.slice(8, 10)}`;
  const when = r.from === r.to ? md(r.from) : `${md(r.from)}~${md(r.to)}`;
  const where = r.projects.length === 0 ? "" : r.projects.length === 1 ? ` ${r.projects[0]}` : ` ${r.projects[0]} 외 ${r.projects.length - 1}곳`;
  return `${when}${where} · ${r.days}일`;
}

type ExpenseTx = {
  trans_date: string;
  type: string;
  is_trip_expense?: boolean | null;
  purchase_amount: number;
  purchase_vat: number;
};

const paid = (t: ExpenseTx) => Number(t.purchase_amount) + Number(t.purchase_vat);

export type TripExpenseStats = {
  /** 출장일에 찍힌 출장비(매입, 부가세 포함 — 실제로 나간 돈) */
  total: number;
  count: number;
  /** 출장비로 체크했지만 출장일이 아닌 날 거래 — 평균에서 뺌(안내만) */
  outsideTotal: number;
  outsideCount: number;
  trips: number;
  tripDays: number;
  /** 연인원(날짜별 사내 + 조공의 합) */
  personDays: number;
  perTrip: number | null;
  perDay: number | null;
  perPersonDay: number | null;
};

/** 출장비 합계·평균 — 출장일(작업일지 출장 체크)에 찍힌 출장비 체크 매입만(사용자 결정 12/13 "같은 날 출장비 외 항목도 있으니") */
export function tripExpenseStats(rows: ExpenseTx[], days: TripDayLite[]): TripExpenseStats {
  const dates = tripDateSet(days);
  const flagged = rows.filter((t) => t.type === "매입" && t.is_trip_expense);
  const inside = flagged.filter((t) => dates.has(t.trans_date));
  const outside = flagged.filter((t) => !dates.has(t.trans_date));
  const total = inside.reduce((s, t) => s + paid(t), 0);
  const trips = tripRunCount(dates);
  const tripDays = dates.size;
  const personDays = days.reduce((s, d) => s + (Number(d.staff_count) || 0) + (Number(d.helper_count) || 0), 0);
  const per = (n: number) => (n > 0 && inside.length > 0 ? Math.round(total / n) : null);
  return {
    total,
    count: inside.length,
    outsideTotal: outside.reduce((s, t) => s + paid(t), 0),
    outsideCount: outside.length,
    trips,
    tripDays,
    personDays,
    perTrip: per(trips),
    perDay: per(tripDays),
    perPersonDay: per(personDays),
  };
}

/** 달마다(1~12) 출장일에 찍힌 출장비 합계 — 보고서 출장 현황 월별 표 */
export function tripExpenseByMonth(rows: ExpenseTx[], days: Pick<TripDayLite, "work_date">[]): number[] {
  const dates = tripDateSet(days);
  const out = Array.from({ length: 12 }, () => 0);
  for (const t of rows) {
    if (t.type !== "매입" || !t.is_trip_expense || !dates.has(t.trans_date)) continue;
    out[Number(t.trans_date.slice(5, 7)) - 1] += paid(t);
  }
  return out;
}

/** 매입장 묶음 줄의 출장비 표시 — 모든 줄이면 O, 일부만이면 "일부" */
export function tripMark(lines: { is_trip_expense?: boolean | null }[]): "O" | "일부" | "" {
  const n = lines.filter((l) => l.is_trip_expense).length;
  if (n === 0) return "";
  return n === lines.length ? "O" : "일부";
}

/** 출장 묶음 주소 값 — "2026-12-03_2026-12-05" */
export function tripRunKey(r: Pick<TripRun, "from" | "to">): string {
  return `${r.from}_${r.to}`;
}

export function parseTripRun(value: string | undefined | null): { from: string; to: string } | null {
  const m = /^(\d{4}-\d{2}-\d{2})_(\d{4}-\d{2}-\d{2})$/.exec(value ?? "");
  if (!m || m[1] > m[2]) return null;
  return { from: m[1], to: m[2] };
}

/** 고른 출장 묶음 기간의 거래만(묶음을 안 골랐으면 그대로) */
export function applyTripRun<T extends { trans_date: string }>(rows: T[], run: { from: string; to: string } | null): T[] {
  if (!run) return rows;
  return rows.filter((t) => t.trans_date >= run.from && t.trans_date <= run.to);
}
