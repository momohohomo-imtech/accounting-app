import { test } from "node:test";
import assert from "node:assert/strict";
import { blockDateLabel, buildStatementBlocks, type StatementRow } from "@/lib/dailyWorkerStatement";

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
