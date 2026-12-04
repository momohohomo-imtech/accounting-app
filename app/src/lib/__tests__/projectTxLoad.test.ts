import { test } from "node:test";
import assert from "node:assert/strict";
import { loadAgencyTotals, loadProjectTxAndAgency } from "@/lib/projectTxLoad";

// 가짜 자료만 — 세무사 열람 예상 매출(12/4): 세무사 계정은 대행구매 표 대신 114 SQL 함수로 프로젝트별 합계만 받음

type Call = { fn: string; ids: string[] };
function rpcClient(handler: (ids: string[]) => { data: unknown; error: { code?: string; message?: string } | null }) {
  const calls: Call[] = [];
  return {
    calls,
    client: {
      rpc: (fn: string, args: Record<string, unknown>) => {
        const ids = args.p_project_ids as string[];
        calls.push({ fn, ids });
        return Promise.resolve(handler(ids));
      },
    },
  };
}

test("대행구매 합계(114 함수): 프로젝트별 합계, 100개씩 나눠 부름, 문자로 온 금액도 숫자로", async () => {
  const ids = Array.from({ length: 230 }, (_, i) => `p${i}`);
  const { calls, client } = rpcClient((chunk) => ({
    data: chunk.filter((id) => id === "p0" || id === "p150").map((id) => ({ project_id: id, amount: id === "p0" ? 1500000 : "250000" })),
    error: null,
  }));
  const totals = await loadAgencyTotals(client, ids);
  assert.deepEqual([...(totals ?? new Map()).entries()].sort(), [
    ["p0", 1500000],
    ["p150", 250000],
  ]);
  assert.deepEqual(
    calls.map((c) => [c.fn, c.ids.length]),
    [
      ["project_agency_totals", 100],
      ["project_agency_totals", 100],
      ["project_agency_totals", 30],
    ]
  );
});

test("대행구매 합계(114 함수): 함수가 없거나(114 실행 전)·오류·예외면 null, 프로젝트가 없으면 부르지 않고 빈 합계", async () => {
  const missing = rpcClient(() => ({ data: null, error: { code: "PGRST202", message: "Could not find the function" } }));
  assert.equal(await loadAgencyTotals(missing.client, ["p1"]), null);
  const throwing = { rpc: () => Promise.reject(new Error("fetch failed")) };
  assert.equal(await loadAgencyTotals(throwing, ["p1"]), null);
  const none = rpcClient(() => ({ data: [], error: null }));
  const empty = await loadAgencyTotals(none.client, []);
  assert.equal(empty?.size, 0);
  assert.equal(none.calls.length, 0);
});

test("프로젝트 거래·대행구매 읽기: agency: false면 대행구매 표를 안 읽음(세무사 계정), 기본은 읽어서 합계", async () => {
  const tables: string[] = [];
  const rows: Record<string, unknown[]> = {
    transactions: [{ id: "t1", type: "매출", project_id: "p1", sales_amount: 1000, sales_vat: 100, purchase_amount: 0, purchase_vat: 0 }],
    project_agency_purchases: [
      { project_id: "p1", amount: 300 },
      { project_id: "p1", amount: "200" },
    ],
  };
  const builder = (table: string) => {
    const q = {
      select: () => q,
      in: () => q,
      eq: () => q,
      order: () => q,
      range: () => Promise.resolve({ data: rows[table] ?? [], error: null }),
    };
    return q;
  };
  const supabase = { from: (table: string) => (tables.push(table), builder(table)) };
  const skip = await loadProjectTxAndAgency(supabase as never, ["p1"], { agency: false });
  assert.deepEqual(tables, ["transactions"]);
  assert.equal(skip.projectTx.length, 1);
  assert.equal(skip.agencyByProject.size, 0);
  tables.length = 0;
  const full = await loadProjectTxAndAgency(supabase as never, ["p1"]);
  assert.deepEqual(tables.sort(), ["project_agency_purchases", "transactions"]);
  assert.equal(full.agencyByProject.get("p1"), 500);
});
