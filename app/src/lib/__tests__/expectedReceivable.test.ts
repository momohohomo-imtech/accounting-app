import { test } from "node:test";
import assert from "node:assert/strict";
import {
  billedSalesByProject,
  earlierSplitLabel,
  earlierYearLabel,
  earlierYearReceivables,
  expectedReceivableByStatus,
  projectReceipts,
  RECEIVABLE_STATUSES,
  receivableOf,
  receivedSalesByProject,
  remainingReceivable,
  OVER_BILLED_MIN,
  overBilledAmount,
  overBilledUnits,
} from "@/lib/expectedReceivable";
import type { CreditPayment } from "@/lib/types";

const sale = (id: string, project_id: string, total: number, payment_type = "transfer") => ({
  id,
  project_id,
  type: "매출",
  payment_type,
  sales_amount: total,
  sales_vat: 0,
  purchase_amount: 0,
  purchase_vat: 0,
  expense_categories: null,
});
const settled = (transaction_id: string): CreditPayment => ({
  id: `p-${transaction_id}`,
  transaction_id,
  paid_date: "2026-09-01",
  paid_amount: 0,
  remaining_amount: 0,
  settlement_transaction_id: null,
  created_at: "2026-09-01T00:00:00Z",
});

// 발주액 1,000만 원(부가세 제외) 현장, 대행구매 없음
const QUOTE = 10_000_000;

test("기성금 계산서만 발행(외상, 정산 전)이면 아직 받은 게 아님", () => {
  const received = receivedSalesByProject([sale("s1", "A", 4_400_000, "credit")], []);
  assert.equal(remainingReceivable(QUOTE, 0, received.get("A") ?? 0), 10_000_000);
});

test("어음 할인 등으로 입금액이 달라도 정산 처리하면 계산서 금액(부가세 제외) 전체가 빠짐", () => {
  const rows = [sale("s1", "A", 4_400_000, "credit")];
  const received = receivedSalesByProject(rows, [settled("s1")]);
  assert.equal(received.get("A"), 4_000_000);
  assert.equal(remainingReceivable(QUOTE, 0, received.get("A")!), 6_000_000);
});

test("잔금까지 받으면 0원, 현금·이체 매출은 바로 받은 것으로", () => {
  const rows = [sale("s1", "A", 4_400_000, "credit"), sale("s2", "A", 6_600_000, "transfer")];
  const received = receivedSalesByProject(rows, [settled("s1")]);
  assert.equal(remainingReceivable(QUOTE, 0, received.get("A")!), 0);
});

test("대행구매액을 빼고, 계산서가 더 많아도 0 아래로 안 내려감", () => {
  assert.equal(remainingReceivable(QUOTE, 1_000_000, 0), 9_000_000);
  assert.equal(remainingReceivable(QUOTE, 1_000_000, 9_500_000), 0);
  assert.equal(remainingReceivable(null, 0, 0), 0);
});

test("프로젝트별로 따로 모으고 매입은 무시", () => {
  const rows = [
    sale("s1", "A", 1_100_000),
    sale("s2", "B", 2_200_000),
    { ...sale("s3", "A", 0), type: "매입", purchase_amount: 5_000_000 },
  ];
  const received = receivedSalesByProject(rows, []);
  assert.equal(received.get("A"), 1_000_000);
  assert.equal(received.get("B"), 2_000_000);
});

test("수금 예정액: 어미 + 귀속 하위는 한 묶음 — 하위 발주액은 더하고 하위로 받은 기성금은 빼서 어미 상태 칸에 한 건", () => {
  const projects = [
    { id: "P", name: "진행중 어미", status: "ongoing", quote_amount: 10_000_000 },
    { id: "C", name: "귀속 하위", status: "merged", quote_amount: 5_000_000, parent_project_id: "P" },
    { id: "D", name: "공사 완료 단독", status: "done", quote_amount: 3_000_000 },
    { id: "X", name: "수금 완료 어미", status: "collected", quote_amount: 8_000_000 },
    { id: "XC", name: "그 귀속 하위", status: "merged", quote_amount: 1_000_000, parent_project_id: "X" },
    { id: "O", name: "다른 해 어미의 하위", status: "merged", quote_amount: 2_000_000, parent_project_id: "다른 해" },
  ];
  const received = receivedSalesByProject([sale("s1", "C", 11_000_000)], []);
  const rows = expectedReceivableByStatus(
    projects,
    ["ongoing", "done", "done_awaiting_payment"],
    new Map([["P", 1_000_000]]),
    received
  );
  // 진행중 묶음: (1,000만 + 500만) − 대행구매 100만 − 하위 기성금 1,000만 = 400만
  assert.deepEqual(rows, [
    { status: "ongoing", count: 1, amount: 4_000_000, received: 10_000_000 },
    { status: "done", count: 1, amount: 3_000_000, received: 0 },
    { status: "done_awaiting_payment", count: 0, amount: 0, received: 0 },
  ]);
});

test("수금 예정액: 자기 상태가 있는 하위는 자기 상태 칸에 따로(프로젝트 목록과 같게), 귀속 하위만 어미 칸에", () => {
  const projects = [
    { id: "P", name: "진행중 어미", status: "ongoing", quote_amount: 10_000_000 },
    { id: "M", name: "귀속 하위", status: "merged", quote_amount: 2_000_000, parent_project_id: "P" },
    { id: "W", name: "수금대기 하위", status: "done_awaiting_payment", quote_amount: 3_000_000, parent_project_id: "P" },
  ];
  const received = receivedSalesByProject([sale("s2", "W", 1_100_000)], []);
  const rows = expectedReceivableByStatus(projects, ["ongoing", "done", "done_awaiting_payment"], new Map(), received);
  // 진행중: 어미 1,000만 + 귀속 하위 200만 / 수금 대기: 하위 300만 − 받은 100만(예전엔 진행중 칸에 합쳐졌음)
  assert.deepEqual(rows, [
    { status: "ongoing", count: 1, amount: 12_000_000, received: 0 },
    { status: "done", count: 0, amount: 0, received: 0 },
    { status: "done_awaiting_payment", count: 1, amount: 2_000_000, received: 1_000_000 },
  ]);
});

test("프로젝트 받은 돈: 계산서마다 입금 상태, 미수 금액은 대시보드 수금 예정액과 같은 계산", () => {
  const on = (date: string, row: ReturnType<typeof sale>) => ({ ...row, trans_date: date });
  const pay = (transaction_id: string, paid_date: string, paid_amount: number, remaining_amount: number): CreditPayment => ({
    id: `p-${transaction_id}-${paid_date}`,
    transaction_id,
    paid_date,
    paid_amount,
    remaining_amount,
    settlement_transaction_id: null,
    created_at: `${paid_date}T00:00:00Z`,
  });
  const rows = [
    on("2026-03-02", sale("advance", "P", 3_300_000)), // 선급금 — 계산서와 같은 날 입금
    on("2026-05-31", sale("mid1", "P", 3_300_000, "credit")), // 1차 중도금 — 외상, 6/10 다 받음
    on("2026-08-31", sale("mid2", "P", 2_200_000, "credit")), // 2차 중도금 — 외상, 일부만 받음
    { ...on("2026-04-01", sale("buy", "P", 999_000)), type: "매입" }, // 매입은 빼고
  ];
  const payments = [pay("mid1", "2026-06-10", 3_300_000, 0), pay("mid2", "2026-09-15", 1_000_000, 1_200_000)];
  const r = projectReceipts(rows, payments, 10_000_000, 1_000_000);
  assert.deepEqual(
    r.lines.map((l) => [l.row.id, l.status, l.received, l.paidDate]),
    [
      ["advance", "received", 3_300_000, "2026-03-02"],
      ["mid1", "received", 3_300_000, "2026-06-10"],
      ["mid2", "partial", 1_000_000, "2026-09-15"],
    ]
  );
  // 받은 금액 600만(일부 입금은 다 받을 때까지 빼지 않음), 실제 입금 760만(부가세 포함)
  assert.deepEqual(
    { expected: r.expected, billed: r.billed, received: r.received, actual: r.receivedActual },
    { expected: 9_000_000, billed: 8_000_000, received: 6_000_000, actual: 7_600_000 }
  );
  // 미수 금액 = 수주예상액 900만 − 받은 금액 600만 = 300만 = 입금 대기 200만 + 계산서 미발행 100만
  const project = [{ id: "P", name: "가짜 현장", status: "ongoing", quote_amount: 10_000_000 }];
  const agency = new Map([["P", 1_000_000]]);
  const received = receivedSalesByProject(rows, payments);
  assert.deepEqual(receivableOf(project, agency, received, billedSalesByProject(rows)), {
    amount: 3_000_000,
    waiting: 2_000_000,
    unbilled: 1_000_000,
    overBilled: 0,
    count: 1,
    quote: 10_000_000,
  });
  // 대시보드 수금 예정액과 같은 숫자
  assert.equal(expectedReceivableByStatus(project, ["ongoing"], agency, received)[0].amount, 3_000_000);
});

test("미수 금액: 입금 전 외상은 입금 대기, 발주액보다 더 끊어도 0 아래로 안 내려감 — 입금 대기는 남은 금액까지, 넘는 만큼은 계산서 초과", () => {
  const rows = [{ ...sale("only", "P", 12_100_000, "credit"), trans_date: "2026-10-01" }];
  const r = projectReceipts(rows, [], 10_000_000, 0);
  assert.equal(r.lines[0].status, "waiting");
  assert.equal(r.lines[0].paidDate, null);
  assert.equal(r.lines[0].received, 0);
  assert.equal(r.billed, 11_000_000);
  const m = receivableOf(
    [{ id: "P", status: "done", quote_amount: 10_000_000 }],
    new Map(),
    receivedSalesByProject(rows, []),
    billedSalesByProject(rows)
  );
  // 예전엔 입금 대기 1,100만(> 남은 금액 1,000만)이라 나눔의 합이 안 맞았음 — 이제 입금 대기 + 미발행 = 남은 금액, 100만은 계산서 초과
  assert.deepEqual(m, { amount: 10_000_000, waiting: 10_000_000, unbilled: 0, overBilled: 1_000_000, count: 1, quote: 10_000_000 });
});

test("계산서 초과: 남은 금액은 그대로(수주예상액 − 받은 돈), 입금 대기·미발행의 합 = 남은 금액, 초과 금액은 따로", () => {
  // 가짜: 발주액 1억(대행구매 없음), 계산서 1억 2천 끊고 5천만 받음 → 남은 금액 5천만(예전과 같음), 입금 대기 5천만, 계산서 초과 2천만
  const rows = [
    sale("a", "P", 55_000_000),
    { ...sale("b", "P", 77_000_000, "credit") },
  ];
  const project = [{ id: "P", status: "ongoing", quote_amount: 100_000_000 }];
  const m = receivableOf(project, new Map(), receivedSalesByProject(rows, []), billedSalesByProject(rows));
  assert.deepEqual(m, { amount: 50_000_000, waiting: 50_000_000, unbilled: 0, overBilled: 20_000_000, count: 1, quote: 100_000_000 });
  assert.equal(m!.waiting + m!.unbilled, m!.amount);
  // 다 받았는데 계산서가 더 많으면 남은 금액 0 — 나눔도 0, 초과만 안내
  const paid = receivableOf(project, new Map(), new Map([["P", 110_000_000]]), new Map([["P", 120_000_000]]));
  assert.deepEqual(paid, { amount: 0, waiting: 0, unbilled: 0, overBilled: 20_000_000, count: 1, quote: 100_000_000 });
  // 대행구매를 뺀 수주예상액과 비교
  assert.equal(overBilledAmount(100_000_000, 10_000_000, 95_000_000), 5_000_000);
  assert.equal(overBilledAmount(100_000_000, 10_000_000, 90_000_000), 0);
  // 반올림(1원 안팎) 차이는 안내 안 함, 발주액 없음("발주액 미입력")도 뺌
  assert.equal(overBilledAmount(100_000_000, 0, 100_000_002), 0);
  assert.equal(overBilledAmount(100_000_000, 0, 100_000_000 + OVER_BILLED_MIN), OVER_BILLED_MIN);
  assert.equal(overBilledAmount(0, 0, 5_000_000), 0);
});

test("계산서 초과 단위: 수금 예정액과 같은 단위(어미 + 귀속 하위 합)·상태, 대표는 어미", () => {
  const projects = [
    { id: "P", name: "가짜 어미", status: "ongoing", quote_amount: 10_000_000 },
    { id: "M", name: "가짜 귀속", status: "merged", quote_amount: 2_000_000, parent_project_id: "P" },
    { id: "Q", name: "가짜 다른", status: "done", quote_amount: 5_000_000 },
    { id: "C", name: "가짜 수금 완료", status: "collected", quote_amount: 1_000_000 },
    { id: "V", name: "가짜 선지급", status: "prepaid", quote_amount: 1_000_000 },
  ];
  // 묶음 수주예상액 1,200만 − 대행구매 100만 = 1,100만, 계산서 어미 900만 + 귀속 300만 = 1,200만 → 100만 초과
  // Q는 딱 맞음, 수금 완료·선지급 공사는 수금 예정액 밖이라 안 셈
  const agency = new Map([["M", 1_000_000]]);
  const billed = new Map([
    ["P", 9_000_000],
    ["M", 3_000_000],
    ["Q", 5_000_000],
    ["C", 9_000_000],
    ["V", 9_000_000],
  ]);
  const units = overBilledUnits(projects, agency, billed);
  assert.deepEqual(
    units.map((u) => ({ id: u.lead.id, label: u.label, amount: u.amount })),
    [{ id: "P", label: "가짜 어미 외\u00a01건", amount: 1_000_000 }]
  );
  // receivableOf의 overBilled와 같은 합
  assert.equal(receivableOf(projects, agency, new Map(), billed)?.overBilled, 1_000_000);
});

test("미수 금액: 검토중·수금 완료·귀속 하위 하나만이면 없음(null), 묶음은 대시보드처럼 단위마다 더함", () => {
  const none = new Map<string, number>();
  assert.equal(receivableOf([{ id: "R", status: "review", quote_amount: 5_000_000 }], none, none), null);
  assert.equal(receivableOf([{ id: "C", status: "collected", quote_amount: 5_000_000 }], none, none), null);
  assert.equal(receivableOf([{ id: "M", status: "merged", quote_amount: 0, parent_project_id: "X" }], none, none), null);
  // 진행중 어미(1,000만) + 귀속 하위(하위로 600만 받음) + 수금대기 하위(300만 중 100만 받음) + 수금 완료 하위(빠짐)
  const group = [
    { id: "P", status: "ongoing", quote_amount: 10_000_000 },
    { id: "M", status: "merged", quote_amount: 0, parent_project_id: "P" },
    { id: "W", status: "done_awaiting_payment", quote_amount: 3_000_000, parent_project_id: "P" },
    { id: "D", status: "collected", quote_amount: 2_000_000, parent_project_id: "P" },
  ];
  const received = new Map([
    ["M", 6_000_000],
    ["W", 1_000_000],
    ["D", 2_000_000],
  ]);
  const m = receivableOf(group, none, received);
  assert.equal(m?.amount, 4_000_000 + 2_000_000);
  assert.equal(m?.count, 2);
  const dash = expectedReceivableByStatus(group, RECEIVABLE_STATUSES, none, received);
  assert.equal(dash.reduce((s, r) => s + r.amount, 0), m?.amount);
});

test("이전 연도 수금: 앞 해 프로젝트의 남은 수금을 해마다(최근 해 먼저) — 수금 예정액과 같은 단위·금액, 다 받은 단위는 뺌, 입금 대기·미발행으로 나눔", () => {
  const projects = [
    // 2026 완료 수금대기: 발주 5,000만 − 받은 2,000만(즉시) = 3,000만, 잔금 3,000만은 외상 계산서(입금 대기)
    { id: "A", name: "가짜 26년 수금대기", status: "done_awaiting_payment", quote_amount: 50_000_000, year: 2026 },
    // 2026 진행중 + 귀속 하위: (4,000만 + 하위 1,000만) − 대행구매 500만 = 4,500만, 계산서 없음(미발행)
    { id: "B", name: "가짜 26년 진행중", status: "ongoing", quote_amount: 40_000_000, year: 2026 },
    { id: "BC", name: "가짜 귀속 하위", status: "merged", quote_amount: 10_000_000, parent_project_id: "B", year: 2026 },
    // 2026 공사 완료인데 다 받음 → 뺌
    { id: "D", name: "가짜 다 받은 공사", status: "done", quote_amount: 20_000_000, year: 2026 },
    // 2025 공사 완료: 1,000만 − 받은 400만 = 600만(그중 계산서 끊은 800만 − 받은 400만 = 입금 대기 400만, 미발행 200만)
    { id: "E", name: "가짜 25년 공사", status: "done", quote_amount: 10_000_000, year: 2025 },
  ];
  const tx = [
    sale("a1", "A", 22_000_000), // 즉시 — 받음(공급가 2,000만)
    sale("a2", "A", 33_000_000, "credit"), // 외상 정산 전
    sale("d1", "D", 22_000_000),
    sale("e1", "E", 4_400_000), // 받음 400만
    sale("e2", "E", 4_400_000, "credit"), // 끊었지만 아직 못 받음 400만
  ];
  const agency = new Map([["B", 5_000_000]]);
  const r = earlierYearReceivables(projects, agency, receivedSalesByProject(tx, []), billedSalesByProject(tx));
  assert.deepEqual(r.years, [
    { year: 2026, count: 2, amount: 75_000_000, waiting: 30_000_000, unbilled: 45_000_000 },
    { year: 2025, count: 1, amount: 6_000_000, waiting: 4_000_000, unbilled: 2_000_000 },
  ]);
  assert.equal(r.count, 3);
  assert.equal(r.amount, 81_000_000);
  assert.equal(r.waiting + r.unbilled, r.amount);
  assert.equal(earlierYearLabel(r.years[0]), "2026년 2건 75,000,000원");
  assert.equal(earlierSplitLabel(r), "입금 대기 34,000,000원 · 계산서 미발행 47,000,000원");
  assert.equal(earlierSplitLabel({ waiting: 30_000_000, unbilled: 0 }), "입금 대기 30,000,000원");
  // 외상을 정산하면(1월에 받음) 그 단위는 빠짐
  const paid = earlierYearReceivables(projects.slice(0, 1), new Map(), receivedSalesByProject(tx, [settled("a2")]), billedSalesByProject(tx));
  assert.deepEqual(paid, { years: [], count: 0, amount: 0, waiting: 0, unbilled: 0 });
  // 계산서를 발주액보다 더 끊어도 입금 대기는 남은 금액을 넘지 않음
  const over = earlierYearReceivables(
    [{ id: "F", status: "done", quote_amount: 10_000_000, year: 2026 }],
    new Map(),
    new Map([["F", 6_000_000]]),
    new Map([["F", 12_000_000]])
  );
  assert.deepEqual(over.years, [{ year: 2026, count: 1, amount: 4_000_000, waiting: 4_000_000, unbilled: 0 }]);
});
