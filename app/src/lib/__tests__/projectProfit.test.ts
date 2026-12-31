import { test } from "node:test";
import assert from "node:assert/strict";
import {
  groupProjectProfit,
  unsettledCreditPurchase,
  projectBasedProfit,
  invoiceBasedProfit,
  secondHalfOutlook,
  expectedRemainders,
  remaindersWithCarried,
  groupRevenue,
  countedQuote,
  unbilledInvoiceVat,
  unbilledRemainingByGroup,
  openMonths,
  fixedCostProjection,
  fixedCostOutlook,
  type FixedCostTx,
  type OutlookProject,
  type OutlookTx,
  type YearProject,
} from "@/lib/projectProfit";
import type { FixedCostRow } from "@/lib/fixedExpense";
import type { CreditPayment } from "@/lib/types";

// 어미 A(발주 2,000만) + 귀속 하위 B(발주 없음) + 귀속 하위 C(발주 500만), 별개 프로젝트 D(발주 없음)
const A = { id: "A", quote_amount: 20_000_000 };
const B = { id: "B", quote_amount: null };
const C = { id: "C", quote_amount: 5_000_000 };
const D = { id: "D", quote_amount: null };
const purchase = new Map([
  ["A", 4_000_000],
  ["B", 1_000_000],
  ["C", 500_000],
  ["D", 300_000],
]);
const agency = new Map([["A", 2_000_000]]);

test("귀속 하위의 발주액·매입·대행구매를 어미에 합산 (손익보고서와 같은 기준)", () => {
  const r = groupProjectProfit([A, B, C], purchase, agency);
  assert.equal(r.quote, 25_000_000);
  assert.equal(r.purchase, 5_500_000);
  assert.equal(r.agency, 2_000_000);
  assert.equal(r.profit, 17_500_000);
  assert.equal(r.rate, 70);
});

test("하위 없이 단독이면 자기 금액만, 발주액이 없으면 이익금·이익율 없음", () => {
  assert.equal(groupProjectProfit([A], purchase, agency).profit, 14_000_000);
  const none = groupProjectProfit([D], purchase, agency);
  assert.equal(none.profit, null);
  assert.equal(none.rate, null);
  assert.equal(none.purchase, 300_000);
});


test("묶음 매출: 발주액 − 대행구매, 실제로 더 끊었으면 실제 금액, 발주액 없으면 실제 매출(대행구매를 또 빼지 않음)", () => {
  assert.equal(groupRevenue(20_000_000, 2_000_000, 5_000_000), 18_000_000);
  assert.equal(groupRevenue(20_000_000, 2_000_000, 25_000_000), 25_000_000);
  assert.equal(groupRevenue(0, 3_000_000, 5_000_000), 5_000_000);
});

test("외상 미정산 매입: 완납 전 외상만 거래 전체 금액(공급가)으로, 불공제 카테고리는 부가세 포함", () => {
  const tx = (id: string, payment_type: string, total: number, nonDeductible = false) => ({
    id,
    type: "매입",
    payment_type,
    sales_amount: 0,
    sales_vat: 0,
    purchase_amount: total,
    purchase_vat: 0,
    expense_categories: { name: nonDeductible ? "차량" : "자재", vat_non_deductible: nonDeductible },
  });
  const payment = (transaction_id: string, remaining_amount: number) =>
    ({ transaction_id, remaining_amount, paid_date: "2026-09-01", created_at: "2026-09-01T00:00:00Z" }) as CreditPayment;
  const rows = [
    tx("cash", "immediate", 1_100_000), // 즉시 결제 — 제외
    tx("open", "credit", 2_200_000), // 정산 이력 없음 — 공급가 2,000,000
    tx("partial", "credit", 1_100_000), // 일부만 갚음 — 완납 전이라 거래 전체 공급가 1,000,000
    tx("paid", "credit", 3_300_000), // 완납 — 이미 매입 합계에 들어가 있어 제외
    tx("car", "credit", 550_000, true), // 불공제 카테고리 — 총액 550,000
  ];
  const payments = [payment("partial", 600_000), payment("paid", 0)];
  assert.deepEqual(unsettledCreditPurchase(rows, payments), { count: 3, cost: 2_000_000 + 1_000_000 + 550_000 });
  assert.deepEqual(unsettledCreditPurchase([tx("cash", "immediate", 1_100_000)], []), { count: 0, cost: 0 });
});

// ── 대시보드·보고서 이익 예상 공통 계산 (가짜 데이터) ──
const CAT = {
  mat: { name: "원자재", vat_exempt: false, vat_non_deductible: false },
  pay: { name: "직원급여/상여/4대보험", vat_exempt: true, vat_non_deductible: false },
};
let seq = 0;
const sale = (date: string, total: number, project_id: string | null = null, payment_type = "immediate"): OutlookTx & { id: string; payment_type: string } => ({
  id: `s${++seq}`, type: "매출", payment_type, trans_date: date, project_id,
  sales_amount: total, sales_vat: 0, purchase_amount: 0, purchase_vat: 0, expense_categories: null,
});
const buy = (date: string, total: number, project_id: string | null = null, cat = CAT.mat, payment_type = "immediate"): OutlookTx & { id: string; payment_type: string } => ({
  id: `b${++seq}`, type: "매입", payment_type, trans_date: date, project_id,
  sales_amount: 0, sales_vat: 0, purchase_amount: total, purchase_vat: 0, expense_categories: cat,
});
const inYear = (txs: OutlookTx[]) => txs.filter((t) => t.trans_date >= "2026-01-01" && t.trans_date <= "2026-12-31");
const ofProjects = (txs: OutlookTx[], ps: OutlookProject[]) => txs.filter((t) => t.project_id && ps.some((p) => p.id === t.project_id));

// 화면 "산출 내역"의 예시: 진행중 A(발주 9,000만, 하반기 매입 5,000만, 대행구매 500만) + 수금완료 B 매출 8,000만,
// 일반 매입 7,000만, 하반기 인건비 800만 → 하반기 예상 = 1,000만 + 3,500만 − 800만 = 3,700만
const PA: OutlookProject = { id: "PA", name: "진행중 A", status: "ongoing", quote_amount: 90_000_000 };
const PB: OutlookProject = { id: "PB", name: "수금완료 B", status: "collected", quote_amount: 80_000_000 };
const AG = new Map([["PA", 5_000_000]]);
const baseTx = () => [
  buy("2026-08-01", 55_000_000, "PA"),
  sale("2026-09-01", 88_000_000, "PB"),
  buy("2026-09-02", 77_000_000),
  buy("2026-09-25", 8_000_000, null, CAT.pay),
];
// 그 해 귀속(2026) 프로젝트의 예정분 — 올해가 2026일 때
const yearOf = (ps: OutlookProject[], year = 2026): YearProject[] => ps.map((p) => ({ ...p, year }));
const remaindersOf = (ps: OutlookProject[], txs: OutlookTx[], thisYear = 2026) =>
  expectedRemainders(2026, thisYear, yearOf(ps), ofProjects(txs, ps), AG);
const h2Of = (ps: OutlookProject[], txs: OutlookTx[]) => secondHalfOutlook(2026, inYear(txs), remaindersOf(ps, txs));

test("하반기 예상: 화면 예시와 같은 3,700만 — 장부는 그대로, 예정분은 발주액 − 대행구매 − 끊은 계산서(매입은 장부에서 한 번만)", () => {
  const h2 = h2Of([PA, PB], baseTx());
  // 하반기 장부: 매출 8,000만 − 매입(A 5,000만 + 일반 7,000만) = −4,000만
  assert.equal(h2.h2Profit, -40_000_000);
  // 예정분: A 9,000만 − 대행구매 500만 − 끊은 계산서 0 = 8,500만
  assert.equal(h2.h2Pending, 85_000_000);
  assert.equal(h2.h2PayrollCost, 8_000_000);
  // −4,000만 + 8,500만 − 800만 = 3,700만(예전 (가)/(나) 나눔과 같은 합계)
  assert.equal(h2.h2EstimatedProfit, 37_000_000);
});

test("외상 미정산도 세금계산서 기준으로 반영: 미지급 매입은 비용, 미입금 매출은 매출", () => {
  // 미지급 매입 1,100만(공급가 1,000만) → 하반기 예상 1,000만 감소
  assert.equal(h2Of([PA, PB], [...baseTx(), buy("2026-10-05", 11_000_000, null, CAT.mat, "credit")]).h2EstimatedProfit, 27_000_000);
  // 프로젝트 없는 외상 매출 8,800만(입금 전) — 매출로 들어가야 함(예전엔 빠져 하반기가 −7,000만이었음)
  const credit = baseTx().map((t) => (t.type === "매출" ? { ...t, payment_type: "credit", project_id: null } : t));
  assert.equal(h2Of([PA, PB], credit).h2EstimatedProfit, 37_000_000);
});

test("인건비 카테고리에 프로젝트를 지정해도 하반기 인건비로 한 번만 차감", () => {
  // 수금완료 B에 지정한 인건비 300만 → 인건비로 차감
  const withB = h2Of([PA, PB], [...baseTx(), buy("2026-10-10", 3_000_000, "PB", CAT.pay)]);
  assert.equal(withB.h2PayrollCost, 11_000_000);
  assert.equal(withB.h2EstimatedProfit, 34_000_000);
  // 진행중 A에 지정한 인건비 300만도 인건비로 한 번만(예정분은 매입을 빼지 않으니 두 번 안 뺌)
  const withA = h2Of([PA, PB], [...baseTx(), buy("2026-10-10", 3_000_000, "PA", CAT.pay)]);
  assert.equal(withA.h2PayrollCost, 11_000_000);
  assert.equal(withA.h2EstimatedProfit, 34_000_000);
});

test("다음 해 매입은 그 해 하반기 매입으로 빼지 않음", () => {
  assert.equal(h2Of([PA, PB], [...baseTx(), buy("2027-01-15", 5_500_000, "PA")]).h2EstimatedProfit, 37_000_000);
});

test("발주액 0원 프로젝트는 빈칸과 같게 — 실제 매출이 빠지지 않음", () => {
  const zero: OutlookProject = { id: "PD", name: "공사완료 D", status: "done", quote_amount: 0 };
  const blank: OutlookProject = { ...zero, quote_amount: null };
  const txs = [...baseTx(), sale("2026-10-20", 11_000_000, "PD")];
  assert.equal(h2Of([PA, PB, zero], txs).h2EstimatedProfit, 47_000_000);
  assert.equal(h2Of([PA, PB, blank], txs).h2EstimatedProfit, 47_000_000);
});

test("검토중 프로젝트: 발주액은 어디에도 안 넣고, 이미 쓴 매입은 비용으로", () => {
  const review: OutlookProject = { id: "PR", name: "검토중 C", status: "review", quote_amount: 20_000_000 };
  assert.equal(countedQuote(review), 0);
  const txs = [...baseTx(), buy("2026-10-01", 1_100_000, "PR")];
  const ps = [PA, PB, review];
  // 프로젝트 기준: (9,000만 − 5,000만 − 500만) + 8,000만 − 100만(검토중 매입) − 7,000만 − 800만 = 3,600만
  const est = projectBasedProfit(ps, ofProjects(txs, ps), inYear(txs), AG);
  assert.equal(est.profit, 36_000_000);
  assert.equal(est.quoteTotal, 170_000_000);
  // 하반기 예상: 검토중 매입 100만만 반영
  assert.equal(h2Of(ps, txs).h2EstimatedProfit, 36_000_000);
  // 예상 매출액(발주액 − 대행구매)에도 안 들어감
  assert.equal(est.revenue, 165_000_000);
});

test("프로젝트 기준: 발주액 없는 묶음은 실제 매출로, 귀속 하위 매출은 어미 발주액에 포함된 것으로 봄", () => {
  const solo: OutlookProject = { id: "PS", name: "발주액 없음", status: "collected", quote_amount: null };
  const child: OutlookProject = { id: "PC", name: "귀속 하위", status: "merged", quote_amount: null, parent_project_id: "PA" };
  const txs = [
    ...baseTx(),
    sale("2026-05-01", 5_500_000, "PS"), // 발주액 없는 단독 프로젝트 매출 500만
    buy("2026-05-02", 1_100_000, "PS"), // 그 매입 100만
    sale("2026-06-01", 2_200_000, "PC"), // 귀속 하위에 붙은 매출 200만 — 어미 발주액에 포함
    buy("2026-06-02", 3_300_000, "PC"), // 귀속 하위 매입 300만 — 어미 묶음 비용
  ];
  const ps = [PA, PB, solo, child];
  const est = projectBasedProfit(ps, ofProjects(txs, ps), inYear(txs), AG);
  // A 묶음: 9,000만 − (5,000만 + 300만) − 500만 = 3,200만 / B: 8,000만 / 단독: 500만 − 100만 = 400만 → 1억 1,600만
  assert.equal(est.projectProfit, 116_000_000);
  assert.equal(est.generalExpense, 70_000_000);
  assert.equal(est.payrollCost, 8_000_000);
  assert.equal(est.profit, 38_000_000);
});

test("프로젝트 기준: 프로젝트 없이 등록한 매출도 더하고(매입은 원래 일반경비), 발주액보다 더 끊은 계산서는 실제 금액", () => {
  const ps = [PA, PB];
  // 프로젝트 없는 매출 330만(공급가 300만) → 이익·예상 매출액 300만 증가(예전엔 매입만 빠지고 매출은 빠졌음)
  const withGeneral = [...baseTx(), sale("2026-10-22", 3_300_000)];
  const est = projectBasedProfit(ps, ofProjects(withGeneral, ps), inYear(withGeneral), AG);
  assert.equal(est.generalSales, 3_000_000);
  // 기본: A 3,500만 + B 8,000만 − 일반 매입 7,000만 − 인건비 800만 = 3,700만
  assert.equal(est.profit, 37_000_000 + 3_000_000);
  assert.equal(est.revenue, 165_000_000 + 3_000_000);
  // 수금완료 B(발주 8,000만)에 계산서를 9,900만(공급가 9,000만)까지 끊음 → B 매출 9,000만으로
  const over = [...baseTx(), sale("2026-10-25", 11_000_000, "PB")];
  const estOver = projectBasedProfit(ps, ofProjects(over, ps), inYear(over), AG);
  assert.equal(estOver.profit, 37_000_000 + 10_000_000);
  assert.equal(estOver.revenue, 175_000_000);
});

test("하반기 예상: 발주액보다 더 끊은 계산서는 실제 금액으로(미발행 묶음 매출은 하반기 장부에서 빠지므로)", () => {
  const awaiting: OutlookProject = { id: "PW", name: "수금대기 W", status: "done_awaiting_payment", quote_amount: 20_000_000 };
  const txs = [...baseTx(), buy("2026-10-10", 2_200_000, "PW"), sale("2026-10-28", 27_500_000, "PW", "credit")];
  const h2 = h2Of([PA, PB, awaiting], txs);
  // W는 발주액(2,000만)보다 더 끊어서(2,500만, 장부에 그대로) 예정분 없음 → 예정분은 A 8,500만만
  assert.equal(h2.h2Pending, 85_000_000);
  // 장부: 매출(8,000만 + 2,500만) − 매입(5,000만 + 7,000만 + 200만) = −1,700만 → −1,700만 + 8,500만 − 800만 = 6,000만(예전과 같음)
  assert.equal(h2.h2Profit, -17_000_000);
  assert.equal(h2.h2EstimatedProfit, 60_000_000);
});

test("프로젝트 기준: 외상 미정산 매입도 비용으로(세금계산서 기준)", () => {
  const txs = [...baseTx(), buy("2026-10-05", 11_000_000, "PB", CAT.mat, "credit")];
  const ps = [PA, PB];
  const est = projectBasedProfit(ps, ofProjects(txs, ps), inYear(txs), AG);
  // (9,000만 − 5,000만 − 500만) + (8,000만 − 1,000만) − 7,000만 − 800만 = 2,700만
  assert.equal(est.profit, 27_000_000);
});

test("1월 부가세 미발행 예상분: 남은 발주액(대행구매·이미 끊은 매출 차감)의 10%", () => {
  const awaiting: OutlookProject = { id: "PD", name: "수금대기 D", status: "done_awaiting_payment", quote_amount: 30_000_000 };
  const billed: OutlookProject = { id: "PE", name: "다 끊은 E", status: "done", quote_amount: 10_000_000 };
  const over: OutlookProject = { id: "PF", name: "더 끊은 F", status: "done", quote_amount: 10_000_000 };
  const review: OutlookProject = { id: "PR", name: "검토중 G", status: "review", quote_amount: 20_000_000 };
  const zero: OutlookProject = { id: "PZ", name: "발주액 0원 H", status: "ongoing", quote_amount: 0 };
  const ps = [PA, PB, awaiting, billed, over, review, zero];
  const txs = [
    ...baseTx(),
    sale("2026-10-01", 22_000_000, "PD", "credit"), // 입금 전 외상도 끊은 계산서 — 공급가 2,000만 차감
    sale("2026-05-01", 11_000_000, "PE"), // 상반기에 다 끊음
    sale("2026-09-01", 11_550_000, "PF"), // 발주액보다 더 끊음(추가 공사 등) — 0 아래로 안 내려감
  ];
  // A: 9,000만 − 대행구매 500만 = 8,500만 → 850만 / D: 3,000만 − 2,000만 = 1,000만 → 100만
  // E·F: 남은 것 없음 / 수금완료 B·검토중·발주액 0원: 대상 아님
  assert.deepEqual(unbilledInvoiceVat(remaindersOf(ps, txs)), { count: 2, supply: 95_000_000, vat: 9_500_000 });
  assert.deepEqual(unbilledInvoiceVat(remaindersOf([PB], txs)), { count: 0, supply: 0, vat: 0 });
  // 해가 지나면(올해 2027에 2026년을 볼 때) 그 해 예정분 없음 — 1월 부가세에 못 끊은 몫을 더하지 않음
  assert.deepEqual(unbilledInvoiceVat(remaindersOf(ps, txs, 2027)), { count: 0, supply: 0, vat: 0 });
});

// ── 어미 + 귀속 하위 묶음 (가짜 데이터) ──
const childOf = (id: string, parent: string, quote: number | null, status = "merged"): OutlookProject => ({
  id,
  name: `귀속 하위 ${id}`,
  status,
  quote_amount: quote,
  parent_project_id: parent,
});

test("하반기 예상: 귀속 하위에 끊은 매출은 어미 발주액에 포함된 것으로 — 두 번 안 잡음", () => {
  const child = childOf("PC", "PA", null);
  const txs = [
    ...baseTx(),
    sale("2026-05-01", 11_000_000, "PC"), // 상반기에 하위로 끊은 기성금 1,000만 — 상반기 확정 이익에 이미 있음
    sale("2026-09-10", 11_000_000, "PC"), // 하반기에 하위로 끊은 1,000만 — 어미 발주액의 일부
  ];
  const h2 = h2Of([PA, PB, child], txs);
  // 하반기 장부: 매출(8,000만 + 하위 1,000만) − 매입 1억 2,000만 = −3,000만, 예정분 = 9,000만 − 500만 − 하위로 끊은 2,000만(상반기분은 상반기
  // 확정 이익에, 하반기분은 장부에 있음) = 6,500만
  assert.equal(h2.h2Profit, -30_000_000);
  assert.equal(h2.h2Pending, 65_000_000);
  assert.equal(h2.h2EstimatedProfit, 27_000_000);
  assert.deepEqual(
    remaindersOf([PA, PB, child], txs).map((g) => g.label),
    ["진행중 A 외\u00a01건"]
  );
});

test("하반기 예상: 타 프로젝트 귀속 하위의 발주액도 어미 묶음 발주액으로(예전엔 빠졌음), 하위 매입은 한 번만", () => {
  const child = childOf("PC", "PA", 10_000_000);
  const txs = [...baseTx(), buy("2026-10-01", 2_200_000, "PC")];
  const h2 = h2Of([PA, PB, child], txs);
  // 예정분 = (9,000만 + 1,000만) − 500만 = 9,500만, 하위 매입 200만은 장부에서만 차감
  assert.equal(h2.h2Pending, 95_000_000);
  assert.equal(h2.h2Profit, -42_000_000);
  assert.equal(h2.h2EstimatedProfit, 45_000_000);
});

test("하반기 예상: 작년에 끊은 계산서도 발주액에서 뺌(그 해 이익에 이미 들어감)", () => {
  const txs = [...baseTx(), sale("2025-12-15", 22_000_000, "PA")];
  const h2 = h2Of([PA, PB], txs);
  // 예정분 = 9,000만 − 500만 − 2,000만(작년분 — 작년 이익에 있음) = 6,500만, 올해 장부엔 작년 계산서가 없음
  assert.equal(h2.h2Pending, 65_000_000);
  assert.equal(h2.h2Profit, -40_000_000);
  assert.equal(h2.h2EstimatedProfit, 17_000_000);
});

test("1월 부가세 미발행 예상분: 하위 발주액은 더하고 하위로 끊은 매출은 빼서 묶음 하나로", () => {
  const child = childOf("PC", "PA", 10_000_000);
  const ps = [PA, PB, child];
  const txs = [...baseTx(), sale("2026-09-10", 11_000_000, "PC")];
  // (9,000만 + 1,000만) − 대행구매 500만 − 하위 매출 1,000만 = 8,500만 → 850만, 묶음 1건
  assert.deepEqual(unbilledInvoiceVat(remaindersOf(ps, txs)), { count: 1, supply: 85_000_000, vat: 8_500_000 });
});

test("묶음 상태: 귀속 하위는 어미 상태를 따르고, 자기 상태가 있는 하위는 자기 상태로", () => {
  // 어미가 수금 완료면 귀속 하위도 끝난 것 — 미발행 대상 아님
  const doneRoot: OutlookProject = { id: "PX", name: "수금완료 X", status: "collected", quote_amount: 30_000_000 };
  const merged = childOf("PXC", "PX", 5_000_000);
  // 자기 상태가 진행중인 하위는 그 하위만 미발행 대상(어미 없이 하위 이름으로)
  const ongoingChild = childOf("PXO", "PX", 4_000_000, "ongoing");
  const ps = [doneRoot, merged, ongoingChild];
  const remainders = expectedRemainders(2026, 2026, yearOf(ps), [], new Map());
  assert.deepEqual(unbilledInvoiceVat(remainders), { count: 1, supply: 4_000_000, vat: 400_000 });
  assert.deepEqual(remainders.map((g) => g.label), ["귀속 하위 PXO"]);
});

test("검토중 어미의 귀속 하위 발주액도 합계에서 뺌(이미 쓴 매입은 비용)", () => {
  const reviewRoot: OutlookProject = { id: "PR", name: "검토중 R", status: "review", quote_amount: 20_000_000 };
  const child = childOf("PRC", "PR", 5_000_000);
  const ps = [reviewRoot, child];
  const txs = [buy("2026-10-01", 1_100_000, "PRC")];
  const est = projectBasedProfit(ps, ofProjects(txs, ps), inYear(txs), new Map());
  assert.equal(est.quoteTotal, 0);
  assert.equal(est.profit, -1_000_000);
  assert.equal(est.revenue, 0);
  // 발행일 기준도 같음 — 검토중 묶음은 예정분 없음, 이미 쓴 매입만 장부에
  const remainders = expectedRemainders(2026, 2026, yearOf(ps), ofProjects(txs, ps), new Map());
  assert.deepEqual(remainders, []);
  assert.equal(invoiceBasedProfit(2026, inYear(txs), remainders).profit, -1_000_000);
  // 진행중 어미면 하위 발주액까지 예상 매출액
  assert.equal(projectBasedProfit([{ ...reviewRoot, status: "ongoing" }, child], [], [], new Map()).revenue, 25_000_000);
});

test("연말 점검: 미발행 묶음마다 남은 발행 예정액·발행한 매출·마지막 발행일(어미 + 귀속 하위)", () => {
  const child = childOf("PC", "PA", 10_000_000);
  const done: OutlookProject = { id: "PD", name: "다 끊은 D", status: "done", quote_amount: 10_000_000 };
  const ps = [PA, PB, child, done];
  const txs = [
    ...baseTx(),
    sale("2026-05-10", 6_600_000, "PC"), // 하위로 끊은 600만
    sale("2026-09-20", 3_300_000, "PA"), // 어미로 끊은 300만 — 마지막 발행일
    sale("2026-08-01", 11_000_000, "PD"), // 다 끊음 → 남은 것 0
  ];
  const rows = unbilledRemainingByGroup(ps, ofProjects(txs, ps), AG).map((g) => ({
    label: g.label,
    members: g.members.map((p) => p.id),
    quote: g.quote,
    agency: g.agency,
    billed: g.billed,
    remaining: g.remaining,
    lastBilled: g.lastBilled,
  }));
  assert.deepEqual(rows, [
    // (9,000만 + 1,000만) − 대행구매 500만 − (300만 + 600만) = 8,600만
    { label: "진행중 A 외\u00a01건", members: ["PA", "PC"], quote: 100_000_000, agency: 5_000_000, billed: 9_000_000, remaining: 86_000_000, lastBilled: "2026-09-20" },
    { label: "다 끊은 D", members: ["PD"], quote: 10_000_000, agency: 0, billed: 10_000_000, remaining: 0, lastBilled: "2026-08-01" },
  ]);
});

test("예전 3단 귀속(어미 ← 하위 ← 하위의 하위)은 맨 위 어미 묶음으로 — 상태도 맨 위 어미를 따름", () => {
  const middle = childOf("PM", "PA", 10_000_000);
  const grandchild = childOf("PG", "PM", 5_000_000);
  const ps = [PA, middle, grandchild];
  const txs = [sale("2026-09-10", 11_000_000, "PG")];
  const rows = unbilledRemainingByGroup(ps, ofProjects(txs, ps), AG);
  // (9,000만 + 1,000만 + 500만) − 대행구매 500만 − 하위의 하위 매출 1,000만 = 9,000만, 한 묶음
  assert.deepEqual(
    rows.map((g) => [g.rootId, g.members.map((p) => p.id), g.remaining]),
    [["PA", ["PA", "PM", "PG"], 90_000_000]]
  );
  // 검토중 맨 위 어미면 하위의 하위 발주액도 합계에서 빠짐
  const reviewTop = { ...PA, status: "review" };
  assert.equal(projectBasedProfit([reviewTop, middle, grandchild], [], [], new Map()).quoteTotal, 0);
  // 서로를 가리키는 잘못된 자료는 묶지 않고 각자
  const loopA = childOf("LA", "LB", 1_000_000, "ongoing");
  const loopB = childOf("LB", "LA", 2_000_000, "ongoing");
  assert.equal(unbilledRemainingByGroup([loopA, loopB], [], new Map()).length, 2);
});

// ── 예상 세전이익에 남은 달 고정지출 (가짜 자료) ──
const RENT: FixedCostRow = { key: "client:c-rent", kind: "client", id: "c-rent", name: "가짜 임대", monthlyAvg: 1_000_000 };
const LODGING: FixedCostRow = { key: "category:k-lodge", kind: "category", id: "k-lodge", name: "가짜 숙박비", monthlyAvg: 2_000_000 };
const LODGE_CAT = { name: "가짜 숙박비", vat_exempt: false, vat_non_deductible: false };
const CAR_CAT = { name: "가짜 차량", vat_exempt: false, vat_non_deductible: true };
const fbuy = (
  date: string,
  total: number,
  o: { client?: string | null; category?: string | null; project?: string | null; cat?: typeof LODGE_CAT; type?: string } = {}
): FixedCostTx => ({
  type: o.type ?? "매입",
  trans_date: date,
  project_id: o.project ?? null,
  client_id: o.client ?? null,
  category_id: o.category ?? null,
  sales_amount: o.type === "매출" ? total : 0,
  sales_vat: 0,
  purchase_amount: o.type === "매출" ? 0 : total,
  purchase_vat: 0,
  expense_categories: o.cat ?? CAT.mat,
});

test("남은 달: 지난 해는 없음, 올해는 이번 달부터 12월, 하반기는 7월·이번 달 중 늦은 달부터, 다음 해는 전부", () => {
  assert.deepEqual(openMonths(2026, "2026-11-04"), ["2026-11", "2026-12"]);
  assert.deepEqual(openMonths(2026, "2026-11-04", 7), ["2026-11", "2026-12"]);
  assert.equal(openMonths(2026, "2026-03-10").length, 10);
  assert.deepEqual(openMonths(2026, "2026-03-10", 7), ["2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"]);
  assert.deepEqual(openMonths(2026, "2026-12-31"), ["2026-12"]);
  assert.deepEqual(openMonths(2025, "2026-01-02"), []);
  assert.equal(openMonths(2027, "2026-11-04").length, 12);
  assert.equal(openMonths(2027, "2026-11-04", 7).length, 6);
});

test("남은 달 고정지출: 줄마다 달 평균과 그 달 장부 중 큰 쪽, 장부에 있는 만큼은 빼고 모자란 만큼만 — 한 거래는 한 줄에만", () => {
  const tx = [
    fbuy("2026-11-01", 1_100_000, { client: "c-rent" }), // 임대 이번 달 공급가 100만 — 평균만큼 이미 나감
    fbuy("2026-11-02", 550_000, { category: "k-lodge", cat: LODGE_CAT }), // 숙박비 이번 달 공급가 50만
    fbuy("2026-11-03", 220_000, { client: "c-rent", category: "k-lodge", cat: LODGE_CAT }), // 지정 거래처 우선 → 임대 줄(20만)
    fbuy("2026-10-15", 1_100_000, { category: "k-lodge", cat: LODGE_CAT }), // 지난달 — 마감, 안 셈
    fbuy("2026-12-20", 1_100_000, { client: "c-rent" }), // 미리 등록한 12월 임대 100만
    fbuy("2026-11-04", 5_500_000, { client: "c-other" }), // 지정 안 한 거래 — 장부 그대로
    fbuy("2026-11-04", 9_900_000, { client: "c-rent", type: "매출" }), // 매출은 안 셈
  ];
  const r = fixedCostProjection(["2026-11", "2026-12"], [RENT, LODGING], tx);
  // 11월: 임대 max(100만, 120만) + 숙박 max(200만, 50만), 12월: 임대 max(100만, 100만) + 숙박 200만
  assert.equal(r.planned, 1_200_000 + 2_000_000 + 1_000_000 + 2_000_000);
  assert.equal(r.booked, 1_200_000 + 500_000 + 1_000_000);
  assert.equal(r.added, 1_500_000 + 2_000_000);
  assert.equal(r.monthlyAvg, 3_000_000);
  assert.equal(r.applied, true);
  // 불공제 카테고리 매입은 부가세 포함 금액이 비용(이익 기준)
  const CAR: FixedCostRow = { key: "category:k-car", kind: "category", id: "k-car", name: "가짜 차량", monthlyAvg: 330_000 };
  const car = fixedCostProjection(["2026-11", "2026-12"], [CAR], [fbuy("2026-11-02", 330_000, { category: "k-car", cat: CAR_CAT })]);
  assert.deepEqual([car.booked, car.added], [330_000, 330_000]);
  // 지정 줄이나 남은 달이 없으면 반영 없음
  assert.deepEqual(
    [fixedCostProjection([], [RENT], tx).added, fixedCostProjection([], [RENT], tx).applied],
    [0, false]
  );
  assert.equal(fixedCostProjection(["2026-11"], [], tx).applied, false);
});

test("남은 달 고정지출: 발행일 기준 연간은 그 해 매입 전부, 프로젝트 기준은 그 해 귀속 프로젝트·프로젝트 없는 매입만 장부로, 하반기는 7월부터", () => {
  const ps: OutlookProject[] = [{ id: "P26", name: "가짜 올해", status: "ongoing", quote_amount: 10_000_000 }];
  const tx = [
    fbuy("2026-03-05", 1_100_000, { category: "k-lodge", cat: LODGE_CAT, project: "OLD" }), // 다른 해 귀속 프로젝트 숙박비
    fbuy("2026-04-05", 2_200_000, { category: "k-lodge", cat: LODGE_CAT, project: "P26" }), // 올해 프로젝트 숙박비 200만
    fbuy("2026-08-01", 1_100_000, { category: "k-lodge", cat: LODGE_CAT, project: "OLD" }),
  ];
  const o = fixedCostOutlook(2026, "2026-03-10", [LODGING], ps, tx);
  // 프로젝트 기준 3~12월 10달 × 200만 − 장부(4월 올해 프로젝트 200만, 다른 해 프로젝트 것은 이 이익에 없어서 장부로 안 봄)
  assert.equal(o.project.months.length, 10);
  assert.deepEqual([o.project.planned, o.project.booked, o.project.added], [20_000_000, 2_000_000, 18_000_000]);
  // 하반기 7~12월 6달 × 200만 − 8월 장부 100만(하반기 예상에는 그 해 하반기 매입이 전부 들어가 있음)
  assert.deepEqual([o.h2.planned, o.h2.booked, o.h2.added], [12_000_000, 1_000_000, 11_000_000]);
  // 발행일 기준 연간 3~12월 10달 × 200만 − 장부(3월 100만 + 4월 200만 + 8월 100만 — 그 해 매입이 전부 장부에 있음)
  assert.deepEqual([o.annual.planned, o.annual.booked, o.annual.added], [20_000_000, 4_000_000, 16_000_000]);
  // 지난 해는 장부 마감 — 반영 없음
  const past = fixedCostOutlook(2025, "2026-03-10", [LODGING], ps, tx);
  assert.deepEqual(
    [past.project.added, past.h2.added, past.annual.added, past.project.applied, past.annual.applied],
    [0, 0, 0, false, false]
  );
});

test("남은 달 고정지출을 발행일 기준·프로젝트 기준 예상 이익·하반기 예상 이익에서 뺌(넘기지 않으면 예전과 같음)", () => {
  const txs = baseTx();
  const base = projectBasedProfit([PA, PB], ofProjects(txs, [PA, PB]), inYear(txs), AG);
  const withFixed = projectBasedProfit([PA, PB], ofProjects(txs, [PA, PB]), inYear(txs), AG, 3_000_000);
  assert.equal(base.fixedCost, 0);
  assert.equal(withFixed.fixedCost, 3_000_000);
  assert.equal(withFixed.profit, base.profit - 3_000_000);
  assert.equal(withFixed.revenue, base.revenue);
  const h2 = secondHalfOutlook(2026, inYear(txs), remaindersOf([PA, PB], txs), 2_000_000);
  assert.equal(h2.h2FixedCost, 2_000_000);
  assert.equal(h2.h2EstimatedProfit, 37_000_000 - 2_000_000);
  assert.equal(h2Of([PA, PB], txs).h2FixedCost, 0);
  const annual = invoiceBasedProfit(2026, inYear(txs), remaindersOf([PA, PB], txs), 3_000_000);
  assert.equal(annual.fixedCost, 3_000_000);
  assert.equal(annual.profit, 37_000_000 - 3_000_000);
  assert.equal(annual.revenue, 165_000_000);
});

test("남은 달 고정지출 매입세액(1월 부가세용): 줄마다·달마다 달 평균 매입세액 중 장부에 없는 만큼, 불공제·비과세는 0", () => {
  const rent: FixedCostRow = { ...RENT, monthlyVat: 100_000 };
  const lodging: FixedCostRow = { ...LODGING, monthlyVat: 200_000 };
  const tx = [
    fbuy("2026-11-01", 1_100_000, { client: "c-rent" }), // 11월 임대 매입세액 10만 이미 장부에
    fbuy("2026-11-02", 550_000, { category: "k-lodge", cat: LODGE_CAT }), // 숙박 매입세액 5만
    fbuy("2026-11-03", 330_000, { client: "c-rent", category: "k-lodge", cat: CAR_CAT }), // 임대 줄이지만 불공제 → 매입세액 0
  ];
  const r = fixedCostProjection(["2026-11", "2026-12"], [rent, lodging], tx);
  // 11월: 임대 max(0, 10만 − 10만) + 숙박 max(0, 20만 − 5만), 12월: 10만 + 20만
  assert.equal(r.vatAdded, 0 + 150_000 + 100_000 + 200_000);
  assert.equal(r.monthlyVat, 300_000);
  // 매입세액 칸이 없는 줄(예전 형태)은 0
  assert.equal(fixedCostProjection(["2026-12"], [RENT], []).vatAdded, 0);
});

// ── 계산서 발행일 기준 예상(12/31 사용자 결정) — 끊은 계산서는 날짜대로, 못 끊은 몫(예정분)은 max(귀속 연도, 올해) 한 해에만 (가짜 자료) ──
test("발행일 기준 연간: 장부(그 해 거래 전부) + 예정분 — 모두 올해에 끊었으면 프로젝트 기준과 같은 숫자", () => {
  const txs = baseTx();
  const annual = invoiceBasedProfit(2026, inYear(txs), remaindersOf([PA, PB], txs));
  // 장부: 매출 8,000만 − 매입 1억 2,000만 − 인건비 800만 = −4,800만, 예정분 8,500만 → 3,700만
  assert.deepEqual(
    [annual.sales, annual.purchase, annual.payrollCost, annual.ledgerProfit, annual.pending],
    [80_000_000, 120_000_000, 8_000_000, -48_000_000, 85_000_000]
  );
  assert.equal(annual.profit, 37_000_000);
  assert.equal(annual.revenue, 165_000_000);
  const project = projectBasedProfit([PA, PB], ofProjects(txs, [PA, PB]), inYear(txs), AG);
  assert.deepEqual([project.profit, project.revenue], [annual.profit, annual.revenue]);
  // 다른 해 거래가 섞여 들어와도 그 해 것만
  assert.equal(invoiceBasedProfit(2026, [...txs, sale("2027-01-05", 11_000_000)], remaindersOf([PA, PB], txs)).sales, 80_000_000);
});

test("발행일 기준: 작년에 끊은 계산서는 작년 이익 — 올해는 남은 몫만(프로젝트 기준은 귀속 연도라 올해에 다 넣음)", () => {
  const txs = [...baseTx(), sale("2025-12-15", 22_000_000, "PA")];
  const annual = invoiceBasedProfit(2026, inYear(txs), remaindersOf([PA, PB], txs));
  // 예정분 = 9,000만 − 500만 − 작년 2,000만 = 6,500만 → −4,800만 + 6,500만 = 1,700만
  assert.equal(annual.profit, 17_000_000);
  assert.equal(annual.revenue, 80_000_000 + 65_000_000);
  // 프로젝트 기준은 작년 계산서도 발주액 안이라 3,700만 그대로 — 두 기준 차이 = 작년에 끊은 2,000만
  assert.equal(projectBasedProfit([PA, PB], ofProjects(txs, [PA, PB]), inYear(txs), AG).profit, 37_000_000);
});

test("예정분 연도: 지난 해는 없음, 올해는 올해 귀속(선지급 포함) + 넘어온 끝나지 않은 단위(넘어온 선지급 제외), 다음 해는 그 해 귀속만", () => {
  const p = (id: string, status: string, year: number, quote = 10_000_000, parent: string | null = null): YearProject => ({
    id,
    name: id,
    status,
    quote_amount: quote,
    parent_project_id: parent,
    year,
  });
  const ps = [
    p("N-ONGOING", "ongoing", 2027),
    p("N-PREPAID", "prepaid", 2027), // 올해 귀속 선지급 — 넣음
    p("O-ONGOING", "ongoing", 2026), // 넘어온 진행중 — 넣음
    p("O-DONE", "done", 2026),
    p("O-AWAIT", "done_awaiting_payment", 2025), // 두 해 전 것도 끝나지 않았으면 넣음
    p("O-PREPAID", "prepaid", 2026), // 넘어온 선지급 — 뺌(사용자 결정)
    p("O-COLLECTED", "collected", 2026), // 수금 완료 — 대상 아님
    p("O-REVIEW", "review", 2026), // 검토중 — 대상 아님
    p("FUTURE", "ongoing", 2028), // 다음 해 귀속 — 올해엔 안 넣음
  ];
  const ids = (year: number, thisYear: number) => expectedRemainders(year, thisYear, ps, [], new Map()).map((g) => g.members[0].id);
  assert.deepEqual(ids(2027, 2027), ["N-ONGOING", "N-PREPAID", "O-ONGOING", "O-DONE", "O-AWAIT"]);
  assert.deepEqual(
    expectedRemainders(2027, 2027, ps, [], new Map()).map((g) => g.carried),
    [false, false, true, true, true]
  );
  // 지난 해(2026)를 올해(2027)에 보면 예정분 없음 — 실제로 끊은 계산서만
  assert.deepEqual(ids(2026, 2027), []);
  // 다음 해(2028)는 그 해 귀속만 — 넘어온 것은 올해(2027)에 이미 들어감
  assert.deepEqual(ids(2028, 2027), ["FUTURE"]);
  // 남은 금액이 없는 단위는 뺌(발주액만큼 끊음)
  const billedAll = [sale("2027-03-01", 11_000_000, "N-ONGOING")];
  assert.ok(!expectedRemainders(2027, 2027, ps, billedAll, new Map()).some((g) => g.members[0].id === "N-ONGOING"));
});

test("예정분: 넘어온 어미의 올해 귀속 하위(타 프로젝트 귀속)는 어미 묶음으로 한 번만 — 어미 상태·어미 연도를 따름", () => {
  const parent: YearProject = { id: "OP", name: "넘어온 어미", status: "ongoing", quote_amount: 30_000_000, parent_project_id: null, year: 2026 };
  const child: YearProject = { id: "NC", name: "올해 하위", status: "merged", quote_amount: 5_000_000, parent_project_id: "OP", year: 2027 };
  const txs = [sale("2026-11-01", 11_000_000, "OP"), sale("2027-02-01", 5_500_000, "NC")];
  const units = expectedRemainders(2027, 2027, [parent, child], txs, new Map([["OP", 2_000_000]]));
  // (3,000만 + 500만) − 대행구매 200만 − (1,000만 + 500만) = 1,800만, 넘어온 단위 하나
  assert.deepEqual(
    units.map((g) => [g.members.map((m) => m.id), g.remaining, g.carried]),
    [[["OP", "NC"], 18_000_000, true]]
  );
  // 넘어온 어미가 선지급이면 하위까지 뺌
  assert.deepEqual(expectedRemainders(2027, 2027, [{ ...parent, status: "prepaid" }, child], txs, new Map()), []);
});

test("귀속 연도를 다음 해로 옮기든 안 옮기든 같은 해(올해)에 같은 예정분 — 지난 해 예상에서는 빠짐", () => {
  const stay: OutlookProject = { id: "X", name: "가짜 공사", status: "ongoing", quote_amount: 50_000_000 };
  const txs = [sale("2026-10-01", 11_000_000, "X"), buy("2026-10-02", 22_000_000, "X")];
  const carried = { projects: [{ ...stay, year: 2026 }], projectTx: ofProjects(txs, [stay]), agencyByProject: new Map<string, number>() };
  const none = { projects: [] as OutlookProject[], projectTx: [] as OutlookTx[], agencyByProject: new Map<string, number>() };
  // 옮기지 않음: 2027년(올해)에 넘어온 프로젝트로 예정분 4,000만
  const notMoved = remaindersWithCarried(2027, 2027, none, carried);
  // 옮김: 2027년 귀속 프로젝트로 같은 4,000만
  const moved = remaindersWithCarried(2027, 2027, { projects: [stay], projectTx: ofProjects(txs, [stay]), agencyByProject: new Map() }, null);
  assert.deepEqual([notMoved.map((g) => g.remaining), moved.map((g) => g.remaining)], [[40_000_000], [40_000_000]]);
  assert.deepEqual([notMoved[0].carried, moved[0].carried], [true, false]);
  // 2026년(지난 해)은 어느 쪽이든 예정분 없음 — 2026년 이익은 그 해에 끊은 1,000만·매입 2,000만만
  const past = remaindersWithCarried(2026, 2027, { projects: [stay], projectTx: ofProjects(txs, [stay]), agencyByProject: new Map() }, carried);
  assert.deepEqual(past, []);
  assert.equal(invoiceBasedProfit(2026, txs, past).profit, 10_000_000 - 20_000_000);
  // 넘어온 프로젝트는 올해를 볼 때만 — 다음 해를 미리 볼 땐 안 넣음
  assert.deepEqual(remaindersWithCarried(2028, 2027, none, carried), []);
  // 대행구매는 두 목록에서 합쳐서(겹치지 않는 프로젝트)
  const withAgency = remaindersWithCarried(2027, 2027, none, { ...carried, agencyByProject: new Map([["X", 3_000_000]]) });
  assert.deepEqual(withAgency.map((g) => g.remaining), [37_000_000]);
});
