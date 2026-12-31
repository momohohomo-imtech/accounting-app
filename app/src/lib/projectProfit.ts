import type { CreditPayment } from "@/lib/types";
import { isLedgerVisible, transactionTotal } from "@/lib/credit";
import { purchaseCostOf, salesSupplyOf, type VatBasisRow } from "@/lib/vatBasis";
import { one } from "@/lib/relations";
import { PAYROLL_CATEGORY_NAME } from "@/lib/vatExempt";
import { PROJECT_STATUS_AWAITING_PAYMENT, PROJECT_STATUS_MERGED, PROJECT_STATUS_PREPAID, PROJECT_STATUS_REVIEW } from "@/lib/projectStatus";
import { fixedRowRouter, type FixedCostRow } from "@/lib/fixedExpense";

type ProjectAmountRow = { id: string; quote_amount: number | null };

// 프로젝트 하나 + 귀속 하위 프로젝트들을 합친 이익 — 손익보고서(ProjectProfitReport)와 같은 기준.
// 이익금 = 발주액 합계 − 매입(공급가) 합계 − 대행구매 합계, 이익율은 발주액 대비. 발주액이 없으면 null.
export function groupProjectProfit(
  group: ProjectAmountRow[],
  purchaseByProject: Map<string, number>,
  agencyByProject: Map<string, number>
) {
  const quote = group.reduce((s, p) => s + (p.quote_amount ?? 0), 0);
  const purchase = group.reduce((s, p) => s + (purchaseByProject.get(p.id) ?? 0), 0);
  const agency = group.reduce((s, p) => s + (agencyByProject.get(p.id) ?? 0), 0);
  const profit = quote ? quote - purchase - agency : null;
  const rate = quote && profit !== null ? (profit / quote) * 100 : null;
  return { quote, purchase, agency, profit, rate };
}

// 묶음 매출(공급가) — 발주액(검토중 제외) − 대행구매액, 실제로 끊은 매출이 더 크면 그 금액(발주액보다 계산서를 더 끊은 경우),
// 발주액이 없으면(빈칸·0원·검토중) 실제로 끊은 매출. 대행구매는 발주처가 직접 사는 몫이라 우리 매출·매입이 아님 — 발주액에서만
// 빼고(실제 매출에는 처음부터 없음) 비용으로 또 빼지 않음. 프로젝트 기준 예상(projectBasedProfit)이 씀.
export function groupRevenue(quote: number, agency: number, actualSales: number) {
  return quote > 0 ? Math.max(quote - agency, actualSales) : actualSales;
}

// ── 대시보드 "예상 세전이익"·"연간 예상 이익(확정+예상)"·1월 부가세 미발행 예상분, 보고서 "예상 순이익율", 세무사 열람 "예상 매출" 공통 계산 ──
// 세금계산서 발행일 기준(12/31 사용자 결정 "세금은 세금계산서 발행일 기준") — 끊은 매출 계산서·받은 매입 계산서는 날짜대로 그 해(프로젝트
// 귀속 연도와 무관), 아직 안 끊은 몫(예정분)만 한 해에 따로(expectedRemainders). 외상 미정산도 포함한다 — 종합소득세는 계산서 기준이라, 받은
// 계산서인데 아직 안 갚은 매입은 비용, 끊었는데 아직 못 받은 매출은 매출(부가세 분기표와 같은 기준). 예전엔 프로젝트 귀속 연도 기준이라 연말까지
// 다 못 끊은 프로젝트는 귀속 연도를 다음 해로 옮겨야 했고, 해가 바뀌어도 지난 해 예상에 못 끊은 몫이 남았음.

type OutlookCategory = { name: string; vat_exempt?: boolean | null; vat_non_deductible?: boolean | null };
export type OutlookProject = {
  id: string;
  name?: string;
  status: string | null;
  quote_amount: number | null;
  parent_project_id?: string | null;
};
export type OutlookTx = VatBasisRow & {
  type: string;
  project_id: string | null;
  trans_date: string;
  expense_categories?: OutlookCategory | OutlookCategory[] | null;
};

const isPayroll = (t: OutlookTx) => one(t.expense_categories)?.name === PAYROLL_CATEGORY_NAME;

// 합계 계산에 넣는 발주액 — 검토중(아직 수주 전)은 0(사용자 요청: 검토중은 계산에 넣지 않음).
export function countedQuote(p: Pick<OutlookProject, "status" | "quote_amount">) {
  return p.status === PROJECT_STATUS_REVIEW ? 0 : p.quote_amount ?? 0;
}

// ── 어미 + 귀속 하위 묶음 ──
// 맨 위 어미 — 귀속은 한 단계지만(새로 지정은 막음) 예전에 3단(어미 ← 하위 ← 하위의 하위)으로 저장된 자료는 맨 위 어미
// 묶음으로(프로젝트 목록 표·손익보고서와 같은 기준 — 예전엔 가운데 하위가 따로 묶음이 돼 화면마다 숫자가 달랐음). 목록(byId)에
// 있는 조상까지만 올라가고, 서로를 가리키는 잘못된 자료는 묶지 않음(자기 자신).
export function topProjectOf<P extends { id: string; parent_project_id?: string | null }>(p: P, byId: Map<string, P>): P {
  let top = p;
  const seen = new Set([p.id]);
  for (let parentId = p.parent_project_id; parentId; ) {
    const parent = byId.get(parentId);
    if (!parent) break;
    if (seen.has(parent.id)) return p;
    seen.add(parent.id);
    top = parent;
    parentId = parent.parent_project_id;
  }
  return top;
}

// 손익보고서·프로젝트 목록과 같은 묶음: 어미가 같은 목록(그 해 프로젝트)에 있는 하위만 어미 묶음에 들어간다.
export function projectGroups<P extends OutlookProject>(projects: P[]) {
  const byId = new Map(projects.map((p) => [p.id, p]));
  const groups = new Map<string, { root: P; members: P[] }>();
  for (const p of projects) {
    const root = topProjectOf(p, byId);
    const group = groups.get(root.id) ?? { root, members: [] };
    group.members.push(p);
    groups.set(root.id, group);
  }
  return Array.from(groups.values());
}

// 묶음 안 "타 프로젝트 귀속" 하위는 어미 상태를 물려받음(프로젝트 목록 상태색과 같은 규칙) — 검토중 어미의 하위 발주액은
// 합계에서 빠지고, 진행중 어미의 하위는 미발행·수금 예정 계산에 같이 들어간다.
export function effectiveStatus(p: OutlookProject, root: OutlookProject) {
  return p.id !== root.id && p.status === PROJECT_STATUS_MERGED ? root.status : p.status;
}

export function sumByProject(projects: { id: string }[], amountByProject: Map<string, number>) {
  return projects.reduce((s, p) => s + (amountByProject.get(p.id) ?? 0), 0);
}

// 하반기 미발행 예상·1월 부가세 미발행 예상분·수금 예정액·연말 점검의 계산 단위 중 그 상태들인 것. 단위 = 어미 + "타 프로젝트
// 귀속" 하위(어미 상태) — 발주액·매출·매입·대행구매를 단위 안에서 합쳐서 봐서, 하위에 끊은 매출은 어미 발주액에서 빠지고 하위
// 발주액도 들어간다(예전엔 프로젝트마다 따로라 하위 매출이 두 번 잡히고 귀속 하위 발주액은 빠졌음). 자기 상태가 있는 하위는
// 따로 한 단위(프로젝트 목록 상태와 같게 — 예전엔 진행중 어미 아래 "완료 수금대기" 하위 금액이 진행중 칸으로 들어갔음).
// 대표(상태·이름)는 단위의 맨 앞(어미 단위면 어미). rootId = 묶음 맨 위 어미.
export function activeGroups<P extends OutlookProject>(projects: P[], statuses: readonly string[]) {
  return projectGroups(projects).flatMap(({ root, members }) => {
    const units = new Map<string, P[]>();
    for (const p of members) {
      const unitId = p.id !== root.id && p.status === PROJECT_STATUS_MERGED ? root.id : p.id;
      units.set(unitId, [...(units.get(unitId) ?? []), p]);
    }
    return Array.from(units.entries()).flatMap(([unitId, unit]) => {
      const lead = unit.find((p) => p.id === unitId) ?? unit[0];
      const status = effectiveStatus(lead, root) ?? "";
      if (!statuses.includes(status)) return [];
      const ordered = [lead, ...unit.filter((p) => p !== lead)];
      return [
        {
          rootId: root.id,
          status,
          label: ordered.length > 1 ? `${lead.name ?? ""} 외\u00a0${ordered.length - 1}건` : lead.name ?? "",
          members: ordered,
          quote: ordered.reduce((s, p) => s + (p.quote_amount ?? 0), 0),
        },
      ];
    });
  });
}

// 세금계산서를 아직 다 안 끊었을 수 있는 "미발행" 묶음 — 진행중·선지급 공사·공사 완료·완료 수금대기(귀속 하위는 어미 상태)이고 발주액
// 합계가 있는(0원·검토중 제외) 것. 예정분(expectedRemainders — 연간·하반기 예상 이익과 1월 부가세 미발행 예상분)과 연말 점검이 같은 대상을
// 쓴다. 선지급 공사는 수금 예정액(RECEIVABLE_STATUSES)에는 안 넣지만 계산서는 다 안 끊었을 수 있어 여기엔 넣음(12/31 사용자 결정 — 단 앞
// 해에서 넘어온 선지급 공사는 예정분에서 뺌).
export const UNBILLED_STATUSES = ["ongoing", PROJECT_STATUS_PREPAID, "done", PROJECT_STATUS_AWAITING_PAYMENT];

// 프로젝트 기준 예상 이익(참고 보기 — 12/31 사용자 요청 "프로젝트 기준으로도 볼 수 있게", 맨 위 숫자는 발행일 기준) = Σ 그 해 귀속 프로젝트
// (어미 + 귀속 하위 묶음) 이익 + 프로젝트 없는 매출 − 프로젝트 없는 일반경비 − 직원급여/상여/4대보험. 묶음 이익 = 묶음 매출(groupRevenue — 계산서
// 날짜 무관) − 매입(공급가, 날짜 무관) — 매입은 발주액과 상관없이 실제로 나간 돈이라 빠짐없이 뺀다. 프로젝트 없이 등록한 매출도 그 해 매출로
// 더함. revenue = 그 매출 합계. projectTx = 이 프로젝트들에 붙은 거래 전부(기간 무관), yearTx = 그 해 거래 전부. fixedCost = 남은 달 고정지출
// 중 장부에 아직 없는 만큼(fixedCostOutlook의 project.added) — 이익에서 뺌. 다음 해에 계산서를 끊을 프로젝트는 귀속 연도를 다음 해로 바꿔야 이
// 기준이 맞음(발행일 기준은 옮기지 않아도 됨).
export function projectBasedProfit(
  projects: OutlookProject[],
  projectTx: OutlookTx[],
  yearTx: OutlookTx[],
  agencyByProject: Map<string, number>,
  fixedCost = 0
) {
  const ids = new Set(projects.map((p) => p.id));
  const salesBy = new Map<string, number>();
  const purchaseBy = new Map<string, number>();
  for (const t of projectTx) {
    if (!t.project_id || !ids.has(t.project_id)) continue;
    salesBy.set(t.project_id, (salesBy.get(t.project_id) ?? 0) + salesSupplyOf(t));
    purchaseBy.set(t.project_id, (purchaseBy.get(t.project_id) ?? 0) + purchaseCostOf(t));
  }

  let projectProfit = 0;
  let projectRevenue = 0;
  let quoteTotal = 0;
  for (const { root, members } of projectGroups(projects)) {
    const quote = members.reduce((s, p) => s + countedQuote({ status: effectiveStatus(p, root), quote_amount: p.quote_amount }), 0);
    const revenue = groupRevenue(quote, sumByProject(members, agencyByProject), sumByProject(members, salesBy));
    projectRevenue += revenue;
    projectProfit += revenue - sumByProject(members, purchaseBy);
    quoteTotal += quote;
  }

  const generalSales = yearTx.filter((t) => t.type === "매출" && !t.project_id).reduce((s, t) => s + salesSupplyOf(t), 0);
  const nullProjectPurchases = yearTx.filter((t) => t.type === "매입" && !t.project_id);
  const payrollCost = nullProjectPurchases.filter(isPayroll).reduce((s, t) => s + purchaseCostOf(t), 0);
  const generalExpense = nullProjectPurchases.filter((t) => !isPayroll(t)).reduce((s, t) => s + purchaseCostOf(t), 0);
  return {
    projectProfit,
    generalSales,
    generalExpense,
    payrollCost,
    fixedCost,
    profit: projectProfit + generalSales - generalExpense - payrollCost - fixedCost,
    quoteTotal,
    revenue: projectRevenue + generalSales,
  };
}

/** 예상에 넣는 예정분 한 단위 — 남은 금액(remaining)과 이름(label), 앞 해에서 넘어온 단위인지(carried) */
export type RemainderUnit = { label: string; quote: number; agency: number; billed: number; remaining: number; carried?: boolean };

/**
 * 계산서 발행일 기준 연간 예상 이익(대시보드 맨 위 "예상 세전이익"(상반기 확정치가 없을 때)·보고서 "예상 순이익율"·세무사 열람 "예상 매출") =
 * 그 해 장부(매출 공급가액 − 매입 비용 — 날짜가 그 해인 거래 전부, 외상 미정산·프로젝트 없는 거래 포함, 직원급여/상여/4대보험은 따로 보여 줌)
 * + 아직 안 끊은 계산서 예정분(expectedRemainders) − 남은 달 고정지출 중 장부에 아직 없는 만큼(fixedCostOutlook의 annual.added).
 * 매입은 장부에 이미 있어서 예정분에서 다시 빼지 않음(한 번만 차감). revenue = 그 해 매출 + 예정분(대시보드 "예상 매출액").
 */
export function invoiceBasedProfit(year: number, yearTx: OutlookTx[], remainders: Pick<RemainderUnit, "remaining">[], fixedCost = 0) {
  const inYear = yearTx.filter((t) => t.trans_date >= `${year}-01-01` && t.trans_date <= `${year}-12-31`);
  const sales = inYear.reduce((s, t) => s + salesSupplyOf(t), 0);
  const purchase = inYear.filter((t) => !isPayroll(t)).reduce((s, t) => s + purchaseCostOf(t), 0);
  const payrollCost = inYear.filter(isPayroll).reduce((s, t) => s + purchaseCostOf(t), 0);
  const pending = remainders.reduce((s, g) => s + g.remaining, 0);
  const ledgerProfit = sales - purchase - payrollCost;
  return {
    sales,
    purchase,
    payrollCost,
    ledgerProfit,
    pending,
    fixedCost,
    profit: ledgerProfit + pending - fixedCost,
    revenue: sales + pending,
  };
}

// 연간 예상 이익(상반기 확정 + 하반기 예상)의 하반기 부분 — 발행일 기준(invoiceBasedProfit과 같은 규칙, 기간만 7~12월).
// - 하반기 매출−매입: 7~12월 거래 전부(세금계산서 기준·외상 미정산 포함·공급가액), 직원급여/상여/4대보험은 따로(하반기 인건비).
// - 예정분: 아직 안 끊은 계산서(expectedRemainders) — 발주액 − 대행구매 − 지금까지 끊은 매출(날짜 무관)이라 상반기에 끊은 기성금(상반기 확정
//   이익에 있음)·작년까지 끊은 것(그 해 이익에 있음)·하반기에 끊은 것(하반기 장부에 있음)이 두 번 잡히지 않음. 매입은 장부에만.
// - 남은 달 고정지출(fixedCost): 7월·이번 달 중 늦은 달부터 12월까지 고정지출 중 장부에 아직 없는 만큼(fixedCostOutlook의 h2.added).
export function secondHalfOutlook(year: number, yearTx: OutlookTx[], remainders: Pick<RemainderUnit, "remaining">[], fixedCost = 0) {
  const h2Start = `${year}-07-01`;
  const yearEnd = `${year}-12-31`;
  const h2Tx = yearTx.filter((t) => t.trans_date >= h2Start && t.trans_date <= yearEnd);
  const ledgerTx = h2Tx.filter((t) => !isPayroll(t));
  const h2Sales = ledgerTx.reduce((s, t) => s + salesSupplyOf(t), 0);
  const h2Purchase = ledgerTx.reduce((s, t) => s + purchaseCostOf(t), 0);
  const h2PayrollCost = h2Tx.filter(isPayroll).reduce((s, t) => s + purchaseCostOf(t), 0);
  const h2Profit = h2Sales - h2Purchase;
  const h2Pending = remainders.reduce((s, g) => s + g.remaining, 0);
  return {
    h2Sales,
    h2Purchase,
    h2Profit,
    h2Pending,
    h2PayrollCost,
    h2FixedCost: fixedCost,
    h2EstimatedProfit: h2Profit + h2Pending - h2PayrollCost - fixedCost,
  };
}

// ── 남은 달 고정지출(11/4 사용자 결정 "이전 달까지는 마감, 이번 달과 남은 달은 고정지출을 매입으로") ──
// 예상 이익 = 장부(그대로) − 장부에 아직 없는 고정지출. 남은 달마다·지정 줄마다 "달 평균과 그 달에 이미 장부에 있는 매입 중 큰 쪽"을
// 그 달 고정지출로 봄 — 이번 달은 얼마나 더 나갈지 몰라서 큰 쪽 한 번만(이미 나간 돈은 장부에 있으니 모자란 만큼만 더 뺌), 미리
// 등록한 다음 달 매입도 같은 규칙. 지정하지 않은 거래는 장부 그대로. 지난 해는 장부가 마감돼 반영 안 함. 금액은 이익 기준(공급가액,
// 불공제 카테고리는 부가세 포함), 지정 줄·달 평균은 보고서 고정지출 표(lib/fixedExpense.ts — 최근 12개월 기준)와 같음.

export type FixedCostTx = OutlookTx & { client_id: string | null; category_id: string | null };

/** 고정지출을 매입으로 예상할 달(YYYY-MM) — 지난 해는 없음, 올해는 이번 달(fromMonth가 더 늦으면 그 달)부터 12월, 다음 해부터는 fromMonth부터 */
export function openMonths(year: number, today: string, fromMonth = 1): string[] {
  const thisYear = Number(today.slice(0, 4));
  if (year < thisYear) return [];
  const start = year === thisYear ? Math.max(fromMonth, Number(today.slice(5, 7))) : fromMonth;
  return Array.from({ length: Math.max(0, 13 - start) }, (_, i) => `${year}-${String(start + i).padStart(2, "0")}`);
}

export type FixedCostProjection = {
  /** 반영한 달(YYYY-MM) */
  months: string[];
  /** 지정 줄 달 평균 합(이익 기준) */
  monthlyAvg: number;
  /** 남은 달 고정지출 예상 = Σ 달 Σ 줄 max(달 평균, 그 달 장부) */
  planned: number;
  /** 그중 이미 장부에 있는 지정 줄 매입(이미 이익에 들어가 있음) */
  booked: number;
  /** 이익에서 더 빼는 금액 = planned − booked(0 이상) */
  added: number;
  /** 지정 줄 달 평균 매입세액 합(돌려받는 부가세 — 비과세·불공제 제외) */
  monthlyVat: number;
  /** 1월 부가세 예상에서 더 빼는 매입세액 = Σ 달 Σ 줄 max(0, 달 평균 매입세액 − 그 달 장부 매입세액) — 이익과 같은 "모자란 만큼만" */
  vatAdded: number;
  /** 반영 대상(지정 줄과 남은 달)이 있는지 — 없으면 화면에 표시 안 함 */
  applied: boolean;
};

/** tx = 그 이익에 들어간 거래(매입만 셈) */
export function fixedCostProjection(months: string[], rows: FixedCostRow[], tx: FixedCostTx[]): FixedCostProjection {
  const route = fixedRowRouter(rows);
  const monthSet = new Set(months);
  const bookedBy = new Map<string, number>();
  const bookedVatBy = new Map<string, number>();
  for (const t of tx) {
    if (t.type !== "매입") continue;
    const month = t.trans_date.slice(0, 7);
    if (!monthSet.has(month)) continue;
    const key = route(t);
    if (!key) continue;
    const k = `${month}|${key}`;
    const cost = purchaseCostOf(t);
    bookedBy.set(k, (bookedBy.get(k) ?? 0) + cost);
    // 돌려받는 매입세액 = 총액 − 이익 기준 비용(비과세·불공제는 0)
    bookedVatBy.set(k, (bookedVatBy.get(k) ?? 0) + transactionTotal(t) - cost);
  }
  let planned = 0;
  let booked = 0;
  let vatAdded = 0;
  for (const month of months) {
    for (const r of rows) {
      const b = bookedBy.get(`${month}|${r.key}`) ?? 0;
      planned += Math.max(r.monthlyAvg, b);
      booked += b;
      vatAdded += Math.max(0, (r.monthlyVat ?? 0) - (bookedVatBy.get(`${month}|${r.key}`) ?? 0));
    }
  }
  return {
    months,
    monthlyAvg: rows.reduce((s, r) => s + r.monthlyAvg, 0),
    planned,
    booked,
    added: planned - booked,
    monthlyVat: rows.reduce((s, r) => s + (r.monthlyVat ?? 0), 0),
    vatAdded,
    applied: rows.length > 0 && months.length > 0,
  };
}

// 대시보드 예상 세전이익·보고서 예상 순이익율 공통 — annual: 발행일 기준 연간 예상 이익(이번 달~12월), project: 프로젝트 기준 예상 이익(참고
// 보기, 이번 달~12월), h2: 하반기 예상 이익(7월·이번 달 중 늦은 달~12월, 상반기는 세무사 확정치라). 장부로 보는 매입은 그 이익에 실제로 들어간
// 것만 — 발행일 기준·하반기 예상은 그 해 매입 전부(날짜가 그 해인 거래), 프로젝트 기준은 프로젝트 없는 매입 + 그 해 귀속 프로젝트 매입(다른 해
// 귀속 프로젝트의 매입은 그 해 이익). today = 한국 시각 오늘(YYYY-MM-DD), yearTx = 그 해 거래 전부(client_id·category_id 포함).
export function fixedCostOutlook(
  year: number,
  today: string,
  rows: FixedCostRow[],
  projects: OutlookProject[],
  yearTx: FixedCostTx[]
) {
  const ids = new Set(projects.map((p) => p.id));
  return {
    annual: fixedCostProjection(openMonths(year, today), rows, yearTx),
    project: fixedCostProjection(
      openMonths(year, today),
      rows,
      yearTx.filter((t) => !t.project_id || ids.has(t.project_id))
    ),
    h2: fixedCostProjection(openMonths(year, today, 7), rows, yearTx),
  };
}

// 미발행 묶음마다 남은 계산서 공급가액 = 발주액 − 대행구매액 − 이미 끊은 매출(날짜·외상 정산 무관, 0 아래로는 안 내려감 —
// 수금 예정액과 같은 기준). lastBilled = 마지막으로 끊은 매출 날짜. 예정분(expectedRemainders)과 프로젝트 목록 "연말 점검"이 같이 씀.
export function unbilledRemainingByGroup<P extends OutlookProject>(
  projects: P[],
  projectTx: OutlookTx[],
  agencyByProject: Map<string, number>
) {
  const billedBy = new Map<string, number>();
  const lastBilledBy = new Map<string, string>();
  for (const t of projectTx) {
    if (t.type !== "매출" || !t.project_id) continue;
    billedBy.set(t.project_id, (billedBy.get(t.project_id) ?? 0) + salesSupplyOf(t));
    if (t.trans_date > (lastBilledBy.get(t.project_id) ?? "")) lastBilledBy.set(t.project_id, t.trans_date);
  }
  return activeGroups(projects, UNBILLED_STATUSES)
    .filter((g) => g.quote > 0)
    .map((g) => {
      const agency = sumByProject(g.members, agencyByProject);
      const billed = sumByProject(g.members, billedBy);
      const lastBilled = g.members.map((p) => lastBilledBy.get(p.id) ?? "").sort().at(-1) || null;
      return { ...g, agency, billed, lastBilled, remaining: Math.max(0, g.quote - agency - billed) };
    });
}

// 프로젝트 귀속 연도가 들어 있는 프로젝트(예정분을 어느 해에 넣을지 정할 때)
export type YearProject = OutlookProject & { year: number };

// 예정분에서 빼는 넘어온 상태 — 앞 해에서 넘어온 선지급 공사는 계산서를 이미 끊은 것으로 봄(12/31 사용자 결정 "선지급 프로젝트는 계산서가
// 2026에 처리 됐으니 표에만 나오게 하고 다른 금액에는 합산 안 함").
const CARRIED_EXCLUDED_STATUSES: readonly string[] = [PROJECT_STATUS_PREPAID];

/**
 * 그 해(year) 예상에 넣는 "아직 안 끊은 계산서 예정분" 단위들(12/31 사용자 결정 "세금은 세금계산서 발행일 기준"). 단위(어미 + 귀속 하위)마다
 * 발주액 − 대행구매 − 지금까지 끊은 매출(날짜 무관, 0 아래로 안 내려감 — unbilledRemainingByGroup)을 max(귀속 연도, 올해) 한 해에만 넣음:
 * - 지난 해(year < 올해): 없음 — 실제로 끊은 계산서만(해가 지나면 그 해 예상에서 빠짐).
 * - 올해: 올해 귀속 미발행 단위(진행중·선지급 공사·공사 완료·완료 수금대기) + 앞 해에서 넘어온 끝나지 않은 단위(진행중·공사 완료·완료
 *   수금대기 — 넘어온 선지급 공사는 뺌). 귀속 연도를 다음 해로 옮기든 안 옮기든 같은 해에 한 번만 들어감.
 * - 다음 해부터: 그 해 귀속 단위만.
 * projects = 그 해 귀속 프로젝트(+ 올해면 앞 해의 끝나지 않은 프로젝트·그 귀속 하위 — loadEarlierOpenProjects), projectTx = 그 프로젝트들의
 * 거래 전부(기간 무관), thisYear = 한국 시각 올해. 남은 금액이 0인 단위는 뺌. 단위의 해 = 대표(어미 단위면 어미)의 귀속 연도.
 */
export function expectedRemainders<P extends YearProject>(
  year: number,
  thisYear: number,
  projects: P[],
  projectTx: OutlookTx[],
  agencyByProject: Map<string, number>
) {
  if (year < thisYear) return [];
  return unbilledRemainingByGroup(projects, projectTx, agencyByProject).flatMap((g) => {
    const unitYear = g.members[0].year;
    const carried = unitYear < year;
    const counted = carried ? year === thisYear && !CARRIED_EXCLUDED_STATUSES.includes(g.status) : unitYear === year;
    return counted && g.remaining > 0 ? [{ ...g, carried }] : [];
  });
}

/** 예정분을 셀 프로젝트 묶음 — 프로젝트와 그 거래 전부(기간 무관)·프로젝트별 대행구매 합계 */
export type ProjectSet<P extends OutlookProject = OutlookProject> = {
  projects: P[];
  projectTx: OutlookTx[];
  agencyByProject: Map<string, number>;
};

/**
 * 그 해 예정분(expectedRemainders)을 그 해 귀속 프로젝트(own) + 앞 해에서 넘어온 끝나지 않은 프로젝트(carried — loadEarlierOpenProjects, 올해만
 * 씀)로 — 대시보드·보고서·세무사 열람이 같은 규칙으로 셈. 두 목록은 프로젝트가 겹치지 않음(귀속 연도가 다름).
 */
export function remaindersWithCarried(
  year: number,
  thisYear: number,
  own: ProjectSet,
  carried?: ProjectSet<YearProject> | null
) {
  const extra = year === thisYear ? carried : null;
  const agency = new Map(own.agencyByProject);
  for (const [id, amount] of extra?.agencyByProject ?? []) agency.set(id, (agency.get(id) ?? 0) + amount);
  return expectedRemainders(
    year,
    thisYear,
    [...own.projects.map((p) => ({ ...p, year })), ...(extra?.projects ?? [])],
    [...own.projectTx, ...(extra?.projectTx ?? [])],
    agency
  );
}

// 1월 부가세(제2기 확정) 추정에 따로 더하는 "미발행 계산서 예상분"(사용자 결정). 그 해 예정분(expectedRemainders — 지난 해는 없음)을
// 12월까지 끊는다고 보고 그 10%. 그 프로젝트에 앞으로 받을 매입 계산서의 부가세는 알 수 없어 빼지 않음(실제로는 그만큼 줄어듦).
export function unbilledInvoiceVat(remainders: Pick<RemainderUnit, "remaining">[]) {
  let count = 0;
  let supply = 0;
  let vat = 0;
  for (const g of remainders) {
    if (g.remaining <= 0) continue;
    count += 1;
    supply += g.remaining;
    vat += Math.round(g.remaining * 0.1);
  }
  return { count, supply, vat };
}

// 외상 미정산(완납 전) 매입 — 손익보고서의 매입 합계·이익금에는 빠져 있어서 따로 합산한다. 이익금과 같은
// 기준(공급가, 매입세액 불공제 카테고리는 부가세 포함 — purchaseCostOf). 일부만 갚은 외상도 완납 전까지는
// 거래 전체가 장부에서 빠지므로 거래 전체 금액을 센다.
export function unsettledCreditPurchase(
  rows: (Parameters<typeof isLedgerVisible>[0] & Parameters<typeof purchaseCostOf>[0])[],
  payments: CreditPayment[]
) {
  const unsettled = rows.filter((t) => t.type === "매입" && !isLedgerVisible(t, payments));
  return { count: unsettled.length, cost: unsettled.reduce((s, t) => s + purchaseCostOf(t), 0) };
}
