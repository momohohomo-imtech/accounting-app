import { isUnderConstruction } from "@/lib/projectStatus";
import { createClient } from "@/lib/supabase/server";
import { formatWon, moneyClass } from "@/lib/format";
import { taxEstimate } from "@/lib/tax";
import { loadProjectTxAndAgency } from "@/lib/projectTxLoad";
import {
  fixedCostOutlook,
  invoiceBasedProfit,
  projectBasedProfit,
  remaindersWithCarried,
  secondHalfOutlook,
  unbilledInvoiceVat,
  type FixedCostProjection,
  type FixedCostTx,
  type OutlookProject,
  type ProjectSet,
  type YearProject,
} from "@/lib/projectProfit";
import type { FixedCostRow } from "@/lib/fixedExpense";

/** 앞 해에서 넘어온 끝나지 않은 프로젝트와 그 거래·대행구매(lib/projectTxLoad.ts의 loadEarlierOpenProjects) */
export type CarriedProjects = ProjectSet<YearProject>;

// 대시보드의 이익·세금 추정치를 한 번에 계산 — 계산식은 lib/projectProfit.ts(자동 검사 있음), 여기서는 조회만.
// 선택 연도의 거래·프로젝트는 대시보드가 이미 받아온 것을 그대로 넘겨받아 같은 데이터를 다시 조회하지 않는다.
// 세금계산서 발행일 기준(12/31 사용자 결정) — yearTx는 정산 여부로 거르지 않은 그 해 거래 전부(외상 미정산 포함)를 넘길 것. 아직 안 끊은
// 계산서(예정분)는 그 해 귀속 프로젝트 + 올해면 앞 해에서 넘어온 끝나지 않은 프로젝트(carried — 대시보드가 이미 받아온 loadEarlierOpenProjects,
// 못 불러왔으면 null + carriedFailed: 그 예정분 없이 안내만). fixedCostRows = 고정지출 지정 줄(이익 기준 달 평균, lib/fixedExpenseLoad.ts의
// loadFixedCostRows) — 이번 달부터 12월까지 매입으로 예상(fixedCostOutlook). 불러오지 못했으면 빈 목록 + fixedCostFailed(반영 없이 안내만).
export async function loadProfitOutlook(
  year: number,
  {
    yearProjects,
    yearTx,
    today,
    fixedCostRows,
    fixedCostFailed = false,
    carried = null,
    carriedFailed = false,
  }: {
    yearProjects: OutlookProject[];
    yearTx: FixedCostTx[];
    today: string;
    fixedCostRows: FixedCostRow[];
    fixedCostFailed?: boolean;
    carried?: CarriedProjects | null;
    carriedFailed?: boolean;
  }
) {
  const supabase = await createClient();
  const projectIds = yearProjects.map((p) => p.id);
  const thisYear = Number(today.slice(0, 4));
  // 넘어온 프로젝트는 올해 예상에만(지난 해·다음 해는 그 해 귀속만)
  const carriedNow = year === thisYear ? carried : null;

  // 상반기 확정 이익 — 아래 프로젝트 거래 조회와 동시에 보내려고 먼저 시작(.then으로 바로 요청이 나가게).
  const halfYearPromise = supabase
    .from("half_year_settlements")
    .select("profit_amount")
    .eq("year", year)
    .eq("half", 1)
    .maybeSingle()
    .then((r) => r);
  // 그 해 귀속 프로젝트에 붙은 거래 전부(기간 무관, 매출·매입) + 대행구매 — 대시보드 수금 예정액도 이것으로 계산.
  const { projectTx, agencyByProject } = await loadProjectTxAndAgency(supabase, projectIds);
  const { data: halfYearRow } = await halfYearPromise;

  // 아직 안 끊은 계산서 예정분 — max(귀속 연도, 올해) 한 해에만(지난 해는 없음).
  const remainders = remaindersWithCarried(year, thisYear, { projects: yearProjects, projectTx, agencyByProject }, carriedNow);

  // 남은 달 고정지출 — 연간·프로젝트 기준은 이번 달~12월, 하반기 예상은 7월·이번 달 중 늦은 달~12월(지난 해는 반영 없음).
  const fixedCost = fixedCostOutlook(year, today, fixedCostRows, yearProjects, yearTx);

  // 계산서 발행일 기준 연간 예상 이익 = 그 해 장부 + 예정분 − 남은 달 고정지출.
  const annual = invoiceBasedProfit(year, yearTx, remainders, fixedCost.annual.added);
  const profitTax = taxEstimate(annual.profit);

  // 프로젝트 기준 예상 이익(참고 보기, 12/31 사용자 요청 "프로젝트 기준으로도 볼 수 있게") — 그 해 귀속 프로젝트의 발주액(검토중 제외) 기준,
  // 계산서 날짜 무관.
  const project = projectBasedProfit(yearProjects, projectTx, yearTx, agencyByProject, fixedCost.project.added);

  // 연간 예상 이익 = 상반기 확정 이익(세무사 결산) + 하반기 예상 이익.
  const h2 = secondHalfOutlook(year, yearTx, remainders, fixedCost.h2.added);
  const half1Profit = halfYearRow?.profit_amount ?? null;
  const combinedProfit = half1Profit != null ? Number(half1Profit) + h2.h2EstimatedProfit : null;
  const combinedTax = combinedProfit != null ? taxEstimate(combinedProfit) : null;

  return {
    // 예상 매출액 = 그 해 발행 매출(공급가액, 외상 미정산 포함) + 예정분 — 예상 이익과 같은 기준이라 프로젝트 목록 수주예상액 합계와는
    // 다를 수 있음.
    expectedRevenue: annual.revenue,
    // 계산할 자료가 있는지(그 해 거래나 예정분) — 없으면 맨 위 예상 이익을 "-"로
    hasEstimate: yearTx.length > 0 || remainders.length > 0,
    annual,
    profitEstimate: annual.profit,
    profitTax,
    // 추가 매출·매입이 더 생길 수 있는 건 아직 공사 중인 프로젝트뿐(검토중은 계산에 안 넣음) — 올해면 넘어온 프로젝트도.
    hasIncompleteProjects: [...yearProjects, ...(carriedNow?.projects ?? [])].some((p) => isUnderConstruction(p.status)),
    half1Profit: half1Profit != null ? Number(half1Profit) : null,
    ...h2,
    combinedProfit,
    combinedTax,
    // 프로젝트 기준(참고 보기) — 발주액이 있는 귀속 프로젝트가 있을 때만 보여 줌
    projectBasis: { ...project, tax: taxEstimate(project.profit) },
    hasProjectBasis: project.quoteTotal > 0,
    // 예정분 단위(화면 표시용 — 이름·금액·넘어온 단위인지)
    remainders: remainders.map((g) => ({
      label: g.label,
      quote: g.quote,
      agency: g.agency,
      billed: g.billed,
      remaining: g.remaining,
      carried: g.carried,
    })),
    // 1월 부가세(제2기 확정) 추정에 따로 더하는 미발행 계산서 예상분(= 예정분의 10%).
    unbilledVat: unbilledInvoiceVat(remainders),
    // 남은 달 고정지출(지정 줄·연간·프로젝트 기준·하반기) — 화면 표시용
    fixedCostRows,
    fixedCost,
    fixedCostFailed: fixedCostFailed && year >= thisYear,
    carriedFailed: carriedFailed && year === thisYear,
    // 대시보드 수금 예정액 계산용(같은 거래를 다시 조회하지 않게, 그 해 귀속 프로젝트 것만) — 화면에 그대로 내보내지 말 것.
    projectTx,
    agencyByProject,
  };
}

export type ProfitOutlook = Awaited<ReturnType<typeof loadProfitOutlook>>;

/** 반영한 달 범위 글자("11~12월", "12월") */
export function fixedCostMonthsLabel(months: string[]) {
  if (months.length === 0) return "";
  const first = Number(months[0].slice(5, 7));
  const last = Number(months[months.length - 1].slice(5, 7));
  return first === last ? `${first}월` : `${first}~${last}월`;
}

/** 예상 이익 칸 아래 한 줄 — "고정지출 ○원 차감(11~12월)" */
export function fixedCostNote(p: FixedCostProjection) {
  return p.applied ? `남은 기간 고정지출 ${formatWon(p.added)} 차감 (${fixedCostMonthsLabel(p.months)})` : undefined;
}

/** 남은 기간 고정지출 한 줄(연간·하반기 공용) */
function FixedCostLine({ label, p, rows }: { label: string; p: FixedCostProjection; rows: FixedCostRow[] }) {
  if (!p.applied) return null;
  return (
    <>
      <p>
        <span className="font-semibold">
          {label} ({fixedCostMonthsLabel(p.months)})
        </span>
        {" — 예상 "}
        <span className="tabular-nums font-semibold">{formatWon(p.planned)}</span>
        {" − 장부 반영분 "}
        <span className="tabular-nums font-semibold">{formatWon(p.booked)}</span>
        {" = 추가 차감 "}
        <span className="tabular-nums font-semibold">{formatWon(p.added)}</span>
        {` (지정 고정지출 달 평균 ${formatWon(p.monthlyAvg)} × ${p.months.length}개월, 장부 반영분이 더 큰 달은 장부 금액 · 공급가액 기준)`}
      </p>
      <p className="pl-4 text-xs text-slate-500">{rows.map((r) => `${r.name} ${formatWon(r.monthlyAvg)}`).join(", ")}</p>
    </>
  );
}

/** 예정분 한 줄 — "발주액 − 대행구매 − 이미 발행 = 예정분"(남은 금액이 있는 단위만이라 합이 맞음) + 단위 이름 */
function RemainderLine({ year, o }: { year: number; o: ProfitOutlook }) {
  const sum = (key: "quote" | "agency" | "billed" | "remaining") => o.remainders.reduce((s, g) => s + g[key], 0);
  const carriedCount = o.remainders.filter((g) => g.carried).length;
  return (
    <>
      <p>
        <span className="font-semibold">아직 안 끊은 계산서 예정분</span>
        {" — "}
        {o.remainders.length > 0 ? (
          <>
            {"발주액 "}
            <span className="tabular-nums">{formatWon(sum("quote"))}</span>
            {" − 대행구매 "}
            <span className="tabular-nums">{formatWon(sum("agency"))}</span>
            {" − 이미 발행한 계산서 "}
            <span className="tabular-nums">{formatWon(sum("billed"))}</span>
            {" = "}
            <span className="tabular-nums font-semibold">{formatWon(sum("remaining"))}</span>
            {` (${o.remainders.length}건${carriedCount > 0 ? `, 앞 해에서 넘어온 프로젝트 ${carriedCount}건 포함` : ""})`}
          </>
        ) : (
          <>
            <span className="tabular-nums font-semibold">{formatWon(0)}</span>
            {` (${year}년 예상에 넣을 미발행 계산서 없음)`}
          </>
        )}
        {o.carriedFailed && (
          <span className="font-semibold text-amber-600"> · 앞 해에서 넘어온 프로젝트를 불러오지 못해 그 예정분은 미반영</span>
        )}
      </p>
      {o.remainders.length > 0 && (
        <p className="pl-4 text-xs text-slate-500">
          {o.remainders.map((g) => `${g.label}${g.carried ? "(넘어옴)" : ""} ${formatWon(g.remaining)}`).join(", ")}
        </p>
      )}
    </>
  );
}

export function ProfitCalculationDetail({ year, o }: { year: number; o: ProfitOutlook }) {
  const a = o.annual;
  return (
    <div className="space-y-1 text-sm text-slate-700">
      <p className="font-semibold text-slate-900">연간 예상 이익 (계산서 발행일 기준)</p>
      <p>
        <span className="font-semibold">{year}년 장부</span>
        {" — 매출 "}
        <span className="tabular-nums font-semibold">{formatWon(a.sales)}</span>
        {" − 매입 "}
        <span className="tabular-nums font-semibold">{formatWon(a.purchase)}</span>
        {" − 직원급여/상여/4대보험 "}
        <span className="tabular-nums font-semibold">{formatWon(a.payrollCost)}</span>
        {" = "}
        <span className={`tabular-nums font-semibold ${moneyClass(a.ledgerProfit)}`}>{formatWon(a.ledgerProfit)}</span>
        {" (거래일이 그 해인 세금계산서 기준·외상 미정산 포함, 공급가액, 일반경비 포함)"}
      </p>
      <RemainderLine year={year} o={o} />
      <FixedCostLine label={`${year}년 남은 기간 고정지출`} p={o.fixedCost.annual} rows={o.fixedCostRows} />
      <p className="text-slate-500">
        연간 예상 이익 = 장부 + 예정분{o.fixedCost.annual.applied && " − 남은 기간 고정지출"} ={" "}
        <span className={`tabular-nums font-semibold ${moneyClass(o.profitEstimate)}`}>{formatWon(o.profitEstimate)}</span>
      </p>

      <p className="pt-2 font-semibold text-slate-900">하반기 예상 이익 (상반기 확정 이익과 합산)</p>
      <p>
        <span className="font-semibold">{year}년 하반기 매출-매입</span>
        {" — 매출 "}
        <span className="tabular-nums font-semibold">{formatWon(o.h2Sales)}</span>
        {" − 매입 "}
        <span className="tabular-nums font-semibold">{formatWon(o.h2Purchase)}</span>
        {" = "}
        <span className={`tabular-nums font-semibold ${moneyClass(o.h2Profit)}`}>{formatWon(o.h2Profit)}</span>
        {" (7~12월 세금계산서 기준·외상 미정산 포함, 공급가액, 일반경비 포함)"}
      </p>
      <p>
        <span className="font-semibold">아직 안 끊은 계산서 예정분</span>
        {" — "}
        <span className="tabular-nums font-semibold">{formatWon(o.h2Pending)}</span>
        {" (위와 같은 금액)"}
      </p>
      <p>
        <span className="font-semibold">{year}년 하반기 직원급여/상여/4대보험</span>
        {" — "}
        <span className="tabular-nums font-semibold">{formatWon(o.h2PayrollCost)}</span>
      </p>
      <FixedCostLine label={`${year}년 하반기 남은 기간 고정지출`} p={o.fixedCost.h2} rows={o.fixedCostRows} />
      <p className="text-slate-500">
        하반기 예상 이익 = 하반기 매출-매입 + 예정분 − 하반기 인건비
        {o.fixedCost.h2.applied && " − 남은 기간 고정지출"}
        <br />
        연간 예상 이익(확정+예상) = 상반기 확정 이익 + 하반기 예상 이익
      </p>

      {o.hasProjectBasis && (
        <>
          <p className="pt-2 font-semibold text-slate-900">프로젝트 기준 예상 이익 (참고 — {year}년 귀속 프로젝트)</p>
          <p>
            {"프로젝트 총이익 "}
            <span className="tabular-nums font-semibold">{formatWon(o.projectBasis.projectProfit)}</span>
            {" + 프로젝트 미지정 매출 "}
            <span className="tabular-nums font-semibold">{formatWon(o.projectBasis.generalSales)}</span>
            {" − 일반경비 "}
            <span className="tabular-nums font-semibold">{formatWon(o.projectBasis.generalExpense)}</span>
            {" − 직원급여/상여/4대보험 "}
            <span className="tabular-nums font-semibold">{formatWon(o.projectBasis.payrollCost)}</span>
            {o.fixedCost.project.applied && (
              <>
                {" − 남은 기간 고정지출 "}
                <span className="tabular-nums font-semibold">{formatWon(o.projectBasis.fixedCost)}</span>
              </>
            )}
            {" = "}
            <span className={`tabular-nums font-semibold ${moneyClass(o.projectBasis.profit)}`}>{formatWon(o.projectBasis.profit)}</span>
          </p>
          <p className="text-slate-500">
            프로젝트 총이익 = 귀속 프로젝트(어미 + 귀속 하위 묶음)마다 발주액 − 대행구매액(발행 세금계산서가 더 많거나 발주액이 없으면
            실제 매출) − 매입, 계산서·매입 날짜와 무관 · 검토중 발주액 미반영 · 다음 해에 계산서를 발행할 프로젝트는 귀속 연도를 다음
            해로 옮겨야 이 기준이 맞음(맨 위 예상 이익은 발행일 기준이라 옮기지 않아도 됨)
          </p>
        </>
      )}

      <div className="mt-2 space-y-2 rounded-lg bg-slate-50 p-3 text-xs leading-relaxed text-slate-700">
        <p className="font-semibold text-slate-900">산출 방식 안내 (세금계산서 발행일 기준)</p>
        <p>
          발행한 매출 세금계산서와 받은 매입 세금계산서는 거래일이 속한 해의 이익에 반영합니다(프로젝트 귀속 연도와 무관, 외상
          미정산 포함). 프로젝트 없이 등록한 매출·일반경비도 같은 기준입니다.
        </p>
        <p>
          아직 발행하지 않은 계산서(예정분) = 프로젝트(어미 + 귀속 하위 묶음)마다 발주액 − 대행구매액 − 지금까지 발행한 계산서(날짜
          무관, 0 아래로 내려가지 않음). 올해 안에 발행한다고 보고 올해 예상에 한 번만 반영합니다(귀속 연도가 다음 해인 프로젝트는 그
          해). 지난 연도 예상에는 넣지 않습니다(실제 발행분만). 앞 해에서 넘어온 끝나지 않은 프로젝트(진행중·공사 완료·완료
          수금대기)의 예정분도 올해 예상에 넣고, 넘어온 선지급 공사는 계산서를 이미 발행한 것으로 보아 제외합니다. 검토중·수금
          완료·기타 프로젝트는 예정분이 없습니다. 해가 바뀌면 귀속 연도를 옮기든 안 옮기든 같은 결과입니다(12월에 다음 해로 옮기면
          올해 예상에서 바로 빠집니다).
        </p>
        <p>
          프로젝트 매입은 매입일이 속한 해의 장부에 이미 있으므로 예정분에서 다시 빼지 않습니다(한 번만 차감). 상반기·지난해에
          발행한 기성금은 그때의 이익(상반기 확정 이익·지난해 이익)에 들어가 있어 예정분에서 빠집니다.
        </p>
        <p>
          남은 기간 고정지출: 지난달까지는 장부 금액(마감)을 그대로 쓰고, 이번 달부터 12월까지는 보고서 → 거래처·카테고리
          집계에서 지정한 고정지출의 달 평균(최근 12개월 기준, 공급가액 — 매입세액 불공제 카테고리는 부가세 포함)을 매입으로
          예상합니다. 이번 달은 지정 고정지출마다 달 평균과 이미 등록한 금액 중 큰 쪽을 한 번만 반영하며(이미 등록한 금액은
          장부에 있으므로 부족분만 추가 차감), 지정하지 않은 거래는 장부 그대로 반영합니다. 하반기 예상 이익은 7월부터(상반기는
          확정 이익 기준) 반영하고, 지난 연도는 반영하지 않습니다.
        </p>
        <p className="font-semibold text-slate-900">산출 예시</p>
        <p>
          발주액 5,000만원 · 대행구매 500만원인 진행중 프로젝트에 지난해 12월 계산서 1,000만원, 올해 5월 2,000만원을
          발행했다면:
        </p>
        <ul className="ml-4 list-disc space-y-1">
          <li>지난해 이익에 1,000만원, 올해 장부에 2,000만원(각 발행일 기준)</li>
          <li>
            올해 예정분 = 5,000만원 − 500만원 − 1,000만원 − 2,000만원 = <span className="font-semibold">1,500만원</span>
          </li>
          <li>이 프로젝트의 매입은 매입일이 속한 해의 장부에서 한 번만 차감</li>
          <li>올해 안에 다 발행하지 못하면 해가 바뀐 뒤 남은 몫이 다음 해 예상으로 넘어감</li>
        </ul>
      </div>
    </div>
  );
}
