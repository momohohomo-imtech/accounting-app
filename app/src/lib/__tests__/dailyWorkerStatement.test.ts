import { test } from "node:test";
import assert from "node:assert/strict";
import {
  blockDateLabel,
  buildStatementBlocks,
  buildWorkerBlocks,
  siteLabel,
  statementViewOf,
  workerBlocksTotal,
  type StatementRow,
} from "@/lib/dailyWorkerStatement";

// 가짜 일용직 사용 기록
let seq = 0;
const row = (use_date: string, worker: string, site: string | null, wage = 100000): StatementRow => {
  seq += 1;
  return {
    id: `u${seq}`,
    use_date,
    daily_worker_id: worker,
    name: `가짜 ${worker}`,
    resident_id: null,
    phone: null,
    daily_wage: wage,
    note: null,
    site_id: site,
    site_name: site ? `가짜 현장 ${site}` : null,
  };
};

test("소계 묶음: 현장마다 하루 간격 이내로 이어진 날을 한 묶음, 최근 묶음 먼저", () => {
  const blocks = buildStatementBlocks([
    row("2026-11-03", "w1", "s1"),
    row("2026-11-04", "w2", "s1"),
    row("2026-11-10", "w1", "s1"),
    row("2026-11-12", "w3", "s2", 150000),
  ]);
  assert.deepEqual(
    blocks.map((b) => [b.siteName, blockDateLabel(b), b.days, b.rows.length, b.amount]),
    [
      ["가짜 현장 s2", "2026-11-12", 1, 1, 150000],
      ["가짜 현장 s1", "2026-11-10", 1, 1, 100000],
      ["가짜 현장 s1", "2026-11-03 ~ 2026-11-04", 2, 2, 200000],
    ]
  );
});

test("N일째는 근로자마다 그 달 안에서 셈 — 전체 달을 볼 때도 달이 바뀌면 1일째부터(11/30 전체 달 보기)", () => {
  const blocks = buildStatementBlocks([
    row("2026-10-30", "w1", "s1"),
    row("2026-10-31", "w1", "s1"),
    row("2026-11-01", "w1", "s1"),
    row("2026-11-02", "w1", "s1"),
    row("2026-11-02", "w2", "s1"),
  ]);
  const counts = blocks.flatMap((b) => b.rows.map((r) => `${r.use_date} ${r.daily_worker_id} ${r.monthlyCount}`));
  assert.deepEqual(counts, ["2026-10-30 w1 1", "2026-10-31 w1 2", "2026-11-01 w1 1", "2026-11-02 w1 2", "2026-11-02 w2 1"]);
  // 달을 넘겨 이어진 날은 한 묶음(연속일 소계)
  assert.equal(blocks.length, 1);
});

test("근로자별: 사람마다 한 묶음(이름순), 묶음 안은 날짜 빠른 날부터, N일째는 달마다", () => {
  const rows = [
    row("2026-11-12", "w2", "s2", 150000),
    row("2026-11-03", "w2", "s1"),
    row("2026-11-05", "w1", "s1"),
    row("2026-12-01", "w2", "s1"),
    row("2026-11-04", "w1", null),
  ];
  const blocks = buildWorkerBlocks(rows);
  assert.deepEqual(
    blocks.map((b) => [b.name, b.rows.map((r) => `${r.use_date}:${r.monthlyCount}`), b.days, b.amount]),
    [
      ["가짜 w1", ["2026-11-04:1", "2026-11-05:2"], 2, 200000],
      ["가짜 w2", ["2026-11-03:1", "2026-11-12:2", "2026-12-01:1"], 3, 350000],
    ]
  );
  assert.equal(siteLabel(blocks[0].rows[0]), "현장 미지정");
  assert.deepEqual(workerBlocksTotal(blocks), { workers: 2, days: 5, amount: 550000 });
  // 날짜별 양식과 N일째가 같은 값
  const byDate = new Map(buildStatementBlocks(rows).flatMap((b) => b.rows.map((r) => [r.id, r.monthlyCount] as const)));
  for (const b of blocks) for (const r of b.rows) assert.equal(r.monthlyCount, byDate.get(r.id));
});

test("근로자별: 같은 날 두 현장이면 줄은 둘, 일수는 하루 · 같은 이름은 따로", () => {
  const blocks = buildWorkerBlocks([row("2026-11-03", "w1", "s2"), row("2026-11-03", "w1", "s1"), { ...row("2026-11-03", "w9", "s1"), name: "가짜 w1" }]);
  assert.equal(blocks.length, 2);
  assert.deepEqual(blocks[0].rows.map((r) => r.site_name), ["가짜 현장 s1", "가짜 현장 s2"]);
  assert.equal(blocks[0].days, 1);
  assert.equal(workerBlocksTotal([]).amount, 0);
});

test("보기 고르기: worker만 근로자별, 나머지는 날짜별", () => {
  assert.equal(statementViewOf("worker"), "worker");
  assert.equal(statementViewOf(undefined), "date");
  assert.equal(statementViewOf("x"), "date");
});

test("근로자별 엑셀: 머리 줄(인적사항 한 번) → 날짜 줄 → 소계, 맨 아래 합계, 체류자격은 켰을 때만", async () => {
  const { buildUsageByWorkerWorkbook } = await import("@/lib/xlsxExport");
  const blocks = [
    { name: "가짜 갑", residentId: "000000-0000000", phone: "010-0000-0001", visa: "E-9 비전문취업", days: 2, amount: 300000,
      rows: [
        { use_date: "2026-12-01", monthlyCount: 1, siteName: "가짜 현장", dailyWage: 150000, note: "-" },
        { use_date: "2026-12-02", monthlyCount: 8, siteName: "가짜 현장", dailyWage: 150000, note: "-" },
      ] },
    { name: "가짜 을", residentId: "-", phone: "-", visa: "-", days: 1, amount: 100000,
      rows: [{ use_date: "2026-12-03", monthlyCount: 1, siteName: "현장 미지정", dailyWage: 100000, note: "메모" }] },
  ];
  const ws = buildUsageByWorkerWorkbook("2026년 12월", blocks, 7, true).worksheets[0];
  const text = (r: number) => (ws.getRow(r).values as unknown[]).slice(1).map((v) => (v == null ? "" : String(v)));
  assert.equal(text(1)[0], "일용직 사용내역서(근로자별) — 2026년 12월");
  assert.equal(text(2)[0], "2026년 12월 지급액 400,000원 (2명 · 3일)");
  assert.deepEqual(text(3), ["번호", "사용일자", "일차", "현장", "일급", "비고"]);
  assert.match(text(4)[0], /^가짜 갑 {4}주민번호 000000-0000000 {4}전화 010-0000-0001 {4}체류자격 E-9 비전문취업$/);
  assert.deepEqual(text(5), ["1", "2026-12-01", "1일째", "가짜 현장", "150000", "-"]);
  assert.equal(ws.getRow(6).getCell(3).font?.color?.argb, "FFDC2626");
  assert.equal(text(7)[0], "가짜 갑 소계 (2일)");
  assert.equal(text(7)[4], "300000");
  assert.equal(text(9)[0].includes("체류자격"), true);
  assert.equal(text(11)[0], "가짜 을 소계 (1일)");
  assert.equal(text(12)[0], "전체 합계 (2명 · 3일)");
  assert.equal(text(12)[4], "400000");
  assert.equal(ws.pageSetup.orientation, "portrait");
  const noVisa = buildUsageByWorkerWorkbook("2026년 12월", blocks, 7, false).worksheets[0];
  assert.equal(String(noVisa.getRow(4).getCell(1).value).includes("체류자격"), false);
});
