import { test } from "node:test";
import assert from "node:assert/strict";
import {
  applyTripFilter,
  applyTripRun,
  parseTripFilter,
  parseTripRun,
  tripDateSet,
  tripExpenseByMonth,
  tripExpenseStats,
  tripMark,
  tripRunCounts,
  tripRunKey,
  tripRunLabel,
  tripRuns,
} from "@/lib/tripExpense";

const day = (work_date: string, staff = 2, helper = 1, projectName = "가짜 프로젝트") => ({ work_date, staff_count: staff, helper_count: helper, projectName });
const tx = (id: string, trans_date: string, extra: Record<string, unknown> = {}) => ({
  id,
  trans_date,
  type: "매입",
  purchase_amount: 10000,
  purchase_vat: 1000,
  is_trip_expense: false,
  payment_group_id: null as string | null,
  ...extra,
});

test("주소 값 읽기", () => {
  assert.equal(parseTripFilter("days"), "days");
  assert.equal(parseTripFilter("fee"), "fee");
  assert.equal(parseTripFilter("x"), "");
  assert.equal(parseTripFilter(undefined), "");
  assert.deepEqual(parseTripRun("2026-12-03_2026-12-05"), { from: "2026-12-03", to: "2026-12-05" });
  assert.equal(parseTripRun("2026-12-05_2026-12-03"), null);
  assert.equal(parseTripRun("bad"), null);
});

test("출장일만·출장비만 — 한 결제 묶음은 한 줄만 맞아도 묶음째", () => {
  const dates = tripDateSet([day("2026-12-03"), day("2026-12-04")]);
  const rows = [
    tx("a", "2026-12-03"),
    tx("b", "2026-12-10"),
    tx("c", "2026-12-04", { payment_group_id: "g" }),
    tx("d", "2026-12-11", { payment_group_id: "g" }),
    tx("e", "2026-12-20", { is_trip_expense: true }),
  ];
  assert.deepEqual(applyTripFilter(rows, "days", dates).map((r) => r.id), ["a", "c", "d"]);
  assert.deepEqual(applyTripFilter(rows, "fee", dates).map((r) => r.id), ["e"]);
  assert.equal(applyTripFilter(rows, "", dates).length, 5);
  assert.deepEqual(applyTripRun(rows, { from: "2026-12-03", to: "2026-12-04" }).map((r) => r.id), ["a", "c"]);
});

test("출장 묶음 — 이어진 날은 한 묶음, 최근이 위, 프로젝트 이름 모음", () => {
  const runs = tripRuns([
    day("2026-12-03", 1, 0, "가짜 A"),
    day("2026-12-04", 1, 0, "가짜 B"),
    day("2026-12-04", 1, 0, "가짜 A"),
    day("2026-12-08", 1, 0, "가짜 C"),
    day("2026-11-30", 1, 0, "가짜 A"),
    day("2026-12-01", 1, 0, "가짜 A"),
  ]);
  assert.deepEqual(
    runs.map((r) => [r.from, r.to, r.days, r.projects.join("/")]),
    [
      ["2026-12-08", "2026-12-08", 1, "가짜 C"],
      ["2026-12-03", "2026-12-04", 2, "가짜 A/가짜 B"],
      ["2026-11-30", "2026-12-01", 2, "가짜 A"],
    ]
  );
  assert.equal(tripRunLabel(runs[1]), "12/03~12/04 가짜 A 외 1곳 · 2일");
  assert.equal(tripRunLabel(runs[0]), "12/08 가짜 C · 1일");
  assert.equal(tripRunKey(runs[1]), "2026-12-03_2026-12-04");
  const rows = [tx("a", "2026-12-03"), tx("b", "2026-12-04", { payment_group_id: "g" }), tx("c", "2026-12-04", { payment_group_id: "g" }), tx("d", "2026-12-08")];
  assert.deepEqual(tripRunCounts(runs, rows), [1, 2, 0]);
});

test("출장비 합계·평균 — 출장일에 찍힌 출장비 체크 매입만, 출장일 밖은 따로", () => {
  const days = [day("2026-12-03", 2, 1), day("2026-12-04", 2, 1), day("2026-12-10", 1, 0)];
  const rows = [
    tx("a", "2026-12-03", { is_trip_expense: true }), // 11,000
    tx("b", "2026-12-04", { is_trip_expense: true, purchase_amount: 20000, purchase_vat: 0 }), // 20,000
    tx("c", "2026-12-04"), // 같은 날이지만 출장비 아님 — 안 셈
    tx("d", "2026-12-20", { is_trip_expense: true }), // 출장일 아님 — 따로
    tx("e", "2026-12-10", { is_trip_expense: true, type: "매출" }), // 매출 — 안 셈
  ];
  const s = tripExpenseStats(rows, days);
  assert.equal(s.total, 31000);
  assert.equal(s.count, 2);
  assert.equal(s.outsideCount, 1);
  assert.equal(s.outsideTotal, 11000);
  assert.equal(s.trips, 2);
  assert.equal(s.tripDays, 3);
  assert.equal(s.personDays, 7);
  assert.equal(s.perTrip, 15500);
  assert.equal(s.perDay, 10333);
  assert.equal(s.perPersonDay, 4429);
  const empty = tripExpenseStats([], days);
  assert.equal(empty.perTrip, null);
  assert.equal(tripExpenseStats(rows, []).perDay, null);
});

test("달마다 출장비", () => {
  const months = tripExpenseByMonth(
    [tx("a", "2026-12-03", { is_trip_expense: true }), tx("b", "2026-11-03", { is_trip_expense: true }), tx("c", "2026-12-04", { is_trip_expense: true })],
    [day("2026-12-03"), day("2026-11-03")]
  );
  assert.equal(months[11], 11000);
  assert.equal(months[10], 11000);
  assert.equal(months.reduce((a, b) => a + b, 0), 22000);
});

test("묶음 줄 표시", () => {
  assert.equal(tripMark([{ is_trip_expense: true }, { is_trip_expense: true }]), "O");
  assert.equal(tripMark([{ is_trip_expense: true }, { is_trip_expense: false }]), "일부");
  assert.equal(tripMark([{ is_trip_expense: false }, {}]), "");
});
