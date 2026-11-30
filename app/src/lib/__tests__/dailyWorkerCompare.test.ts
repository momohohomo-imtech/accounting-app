import { test } from "node:test";
import assert from "node:assert/strict";
import { pickUsageRows, type UsageTxInput } from "@/lib/dailyWorkerUsage";
import {
  compareDailyWorkerUsage,
  diffText,
  monthRangeDates,
  NO_OFFICE_LABEL,
  NON_OFFICE_LABEL,
  type CompareLedgerRow,
  type CompareLogRow,
} from "@/lib/dailyWorkerCompare";

// 일용직 사용내역(매입장)·사용내역 비교(가짜 자료만)

const tx = (extra: Partial<UsageTxInput>): UsageTxInput => ({
  id: "t1",
  trans_date: "2026-10-05",
  item_name: "가짜 품목",
  note1: null,
  note2: null,
  purchase_amount: 100_000,
  purchase_vat: 10_000,
  client_name: null,
  client_name_raw: null,
  project_name: null,
  ...extra,
});

test("사용내역 고르기: 거래처가 인력사무소(등록 이름 → 직접 입력 이름)이거나 품목에 \"인건비\"", () => {
  const offices = new Set(["가짜 인력"]);
  const rows = pickUsageRows(
    [
      tx({ id: "a", client_name: "가짜 인력", note2: "가짜 메모2" }),
      tx({ id: "b", client_name_raw: "가짜 인력", purchase_vat: 0 }),
      tx({ id: "c", client_name_raw: "가짜 철물점", item_name: "가짜 인건비(직접)" }),
      tx({ id: "d", client_name_raw: "가짜 철물점", item_name: "가짜 자재" }),
      tx({ id: "e", client_name: "가짜 다른 곳", client_name_raw: "가짜 인력" }), // 등록 거래처 이름이 먼저
    ],
    offices
  );
  assert.deepEqual(
    rows.map((r) => [r.id, r.client_name, r.is_office, r.supply, r.vat, r.amount, r.note]),
    [
      ["a", "가짜 인력", true, 100_000, 10_000, 110_000, "가짜 메모2"],
      ["b", "가짜 인력", true, 100_000, 0, 100_000, ""],
      ["c", "가짜 철물점", false, 100_000, 10_000, 110_000, ""],
    ]
  );
});

test("달 범위 날짜: 끝 달의 말일까지", () => {
  assert.deepEqual(monthRangeDates(2026, 9, 11), { from: "2026-09-01", to: "2026-11-30" });
  assert.deepEqual(monthRangeDates(2028, 2, 2), { from: "2028-02-01", to: "2028-02-29" });
});

test("비교: 달마다(빈 달도)·인력사무소마다·합계, 매입장은 거래일·사용내역서는 일한 날, 차이 = 공급가액 − 일급", () => {
  const L = (trans_date: string, client_name: string, supply: number, vat = 0, is_office = true): CompareLedgerRow => ({
    trans_date,
    client_name,
    is_office,
    supply,
    vat,
  });
  const W = (use_date: string, daily_worker_id: string, daily_wage: number | null, office_name: string | null = "가짜 인력"): CompareLogRow => ({
    use_date,
    daily_worker_id,
    daily_wage,
    office_name,
  });
  const ledger = [
    L("2026-09-30", "가짜 인력", 300_000, 30_000), // 9월
    L("2026-10-31", "가짜 인력", 450_000), // 10월
    L("2026-10-15", "가짜 철물점", 50_000, 5_000, false), // 인건비 품목
    L("2026-08-31", "가짜 인력", 999_999), // 범위 밖
    L("2026-12-01", "가짜 인력", 999_999), // 범위 밖
  ];
  const logs = [
    W("2026-09-29", "w1", 150_000),
    W("2026-09-30", "w1", 150_000),
    W("2026-10-01", "w1", 150_000),
    W("2026-10-01", "w2", 150_000),
    W("2026-10-02", "w2", null), // 일급 안 넣음
    W("2026-10-03", "w3", 140_000, null), // 소속 사무소 없음
    W("2026-08-31", "w1", 999_999), // 범위 밖
  ];
  const { months, offices, total } = compareDailyWorkerUsage({ ledger, logs, year: 2026, startMonth: 9, endMonth: 11 });

  assert.deepEqual(
    months.map((m) => [m.label, m.ledgerCount, m.ledgerSupply, m.ledgerTotal, m.workers, m.workDays, m.wageTotal, m.wageMissing, m.diff]),
    [
      ["9월", 1, 300_000, 330_000, 1, 2, 300_000, 0, 0],
      ["10월", 2, 500_000, 505_000, 3, 4, 440_000, 1, 60_000],
      ["11월", 0, 0, 0, 0, 0, 0, 0, 0],
    ]
  );
  assert.deepEqual(
    offices.map((o) => [o.label, o.ledgerSupply, o.workers, o.workDays, o.wageTotal, o.diff]),
    [
      ["가짜 인력", 750_000, 2, 5, 600_000, 150_000],
      [NO_OFFICE_LABEL, 0, 1, 1, 140_000, -140_000],
      [NON_OFFICE_LABEL, 50_000, 0, 0, 0, 50_000],
    ]
  );
  // 합계의 인원은 기간 전체에서 같은 사람은 한 명(달마다 인원을 더한 값 아님)
  assert.deepEqual(
    [total.ledgerCount, total.ledgerSupply, total.ledgerTotal, total.workers, total.workDays, total.wageTotal, total.wageMissing, total.diff],
    [3, 800_000, 835_000, 3, 6, 740_000, 1, 60_000]
  );
  assert.equal(months.reduce((s, m) => s + m.diff, 0), total.diff);
});

test("차이 글자", () => {
  assert.equal(diffText(0), "같음");
  assert.equal(diffText(60_000), "매입장이 60,000원 많음");
  assert.equal(diffText(-140_000), "사용내역서가 140,000원 많음");
});
