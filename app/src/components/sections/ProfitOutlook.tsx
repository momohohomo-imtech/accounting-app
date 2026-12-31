import { isUnderConstruction } from "@/lib/projectStatus";
import { createClient } from "@/lib/supabase/server";
import { formatWon, moneyClass } from "@/lib/format";
import { taxEstimate } from "@/lib/tax";
import { loadProjectTxAndAgency } from "@/lib/projectTxLoad";
import {
  fixedCostOutlook,
  projectBasedProfit,
  secondHalfOutlook,
  unbilledInvoiceVat,
  type FixedCostProjection,
  type FixedCostTx,
  type OutlookProject,
} from "@/lib/projectProfit";
import type { FixedCostRow } from "@/lib/fixedExpense";

// 대시보드의 이익·세금 추정치를 한 번에 계산 — 계산식은 lib/projectProfit.ts(자동 검사 있음), 여기서는 조회만.
// 선택 연도의 거래·프로젝트는 대시보드가 이미 받아온 것을 그대로 넘겨받아 같은 데이터를 다시 조회하지 않는다.
// 거래는 세금계산서 기준(외상 미정산 포함) — yearTx도 정산 여부로 거르지 않은 그 해 거래 전부를 넘길 것.
// fixedCostRows = 고정지출 지정 줄(이익 기준 달 평균, lib/fixedExpenseLoad.ts의 loadFixedCostRows) — 이번 달부터 12월까지 매입으로
// 예상(fixedCostOutlook). 불러오지 못했으면 빈 목록 + fixedCostFailed(반영 없이 안내만).
export async function loadProfitOutlook(
  year: number,
  {
    yearProjects,
    yearTx,
    today,
    fixedCostRows,
    fixedCostFailed = false,
  }: {
    yearProjects: OutlookProject[];
    yearTx: FixedCostTx[];
    today: string;
    fixedCostRows: FixedCostRow[];
    fixedCostFailed?: boolean;
  }
) {
  const supabase = await createClient();
  const projectIds = yearProjects.map((p) => p.id);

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

  // 남은 달 고정지출 — 프로젝트 기준은 이번 달~12월, 하반기 예상은 7월·이번 달 중 늦은 달~12월(지난 해는 반영 없음).
  const fixedCost = fixedCostOutlook(year, today, fixedCostRows, yearProjects, yearTx);

  // 프로젝트 기준 예상 이익(진행 중 포함) — 귀속 연도 프로젝트의 발주액(검토중 제외) 기준.
  const estimate = projectBasedProfit(yearProjects, projectTx, yearTx, agencyByProject, fixedCost.project.added);
  const profitTax = taxEstimate(estimate.profit);

  // 연간 예상 이익 = 상반기 확정 이익(세무사 결산) + 하반기 예상 이익.
  const h2 = secondHalfOutlook(year, yearProjects, projectTx, yearTx, agencyByProject, fixedCost.h2.added);
  const half1Profit = halfYearRow?.profit_amount ?? null;
  const combinedProfit = half1Profit != null ? Number(half1Profit) + h2.h2EstimatedProfit : null;
  const combinedTax = combinedProfit != null ? taxEstimate(combinedProfit) : null;

  return {
    // 예상 매출액 = 이익 예상에 쓰는 매출(발주액 − 대행구매액, 실제 발행분이 더 크면 그 금액, 발주액 없으면 실제 매출 + 프로젝트
    // 없는 매출) — 예상 이익과 같은 기준이라 프로젝트 목록 수주예상액 합계와는 그만큼 다를 수 있음.
    expectedRevenue: estimate.revenue,
    hasProjectsWithProfit: estimate.quoteTotal > 0,
    profitEstimate: estimate.profit,
    profitTax,
    // 추가 매출·매입이 더 생길 수 있는 건 아직 공사 중인 프로젝트뿐(검토중은 계산에 안 넣음).
    hasIncompleteProjects: yearProjects.some((p) => isUnderConstruction(p.status)),
    half1Profit: half1Profit != null ? Number(half1Profit) : null,
    ...h2,
    combinedProfit,
    combinedTax,
    // 1월 부가세(제2기 확정) 추정에 따로 더하는 미발행 계산서 예상분.
    unbilledVat: unbilledInvoiceVat(yearProjects, projectTx, agencyByProject),
    // 남은 달 고정지출(지정 줄·프로젝트 기준·하반기) — 화면 표시용
    fixedCostRows,
    fixedCost,
    fixedCostFailed: fixedCostFailed && year >= Number(today.slice(0, 4)),
    // 대시보드 수금 예정액 계산용(같은 거래를 다시 조회하지 않게) — 화면에 그대로 내보내지 말 것.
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

export function ProfitCalculationDetail({ year, o }: { year: number; o: ProfitOutlook }) {
  const h2Fixed = o.fixedCost.h2;
  return (
    <div className="space-y-1 text-sm text-slate-700">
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
        <span className="font-semibold">{year}년 세금계산서 미발행분 예상 이익</span>
        {" — "}
        <span className={`tabular-nums font-semibold ${moneyClass(o.unbilledPendingProfit)}`}>
          {formatWon(o.unbilledPendingProfit)}
        </span>
        {` (수금 대기·공사 완료·진행중 ${o.unbilledProjectNames.length}건)`}
        {o.h1BilledSales > 0 && (
          <span className="text-slate-500">
            {" — 상반기에 이미 발행한 기성금 "}
            <span className="tabular-nums">{formatWon(o.h1BilledSales)}</span>
            {"은 상반기 확정 이익에 포함되어 차감"}
          </span>
        )}
        {o.priorBilledSales > 0 && (
          <span className="text-slate-500">
            {" — 전년도 이전에 발행한 기성금 "}
            <span className="tabular-nums">{formatWon(o.priorBilledSales)}</span>
            {"은 해당 연도 이익에 포함되어 차감"}
          </span>
        )}
      </p>
      {o.unbilledProjectNames.length > 0 && (
        <p className="pl-4 text-xs text-slate-500">{o.unbilledProjectNames.join(", ")}</p>
      )}
      <p>
        <span className="font-semibold">{year}년 하반기 직원급여/상여/4대보험</span>
        {" — "}
        <span className="tabular-nums font-semibold">{formatWon(o.h2PayrollCost)}</span>
      </p>
      {h2Fixed.applied && (
        <>
          <p>
            <span className="font-semibold">
              {year}년 남은 기간 고정지출 ({fixedCostMonthsLabel(h2Fixed.months)})
            </span>
            {" — 예상 "}
            <span className="tabular-nums font-semibold">{formatWon(h2Fixed.planned)}</span>
            {" − 장부 반영분 "}
            <span className="tabular-nums font-semibold">{formatWon(h2Fixed.booked)}</span>
            {" = 추가 차감 "}
            <span className="tabular-nums font-semibold">{formatWon(h2Fixed.added)}</span>
            {` (지정 고정지출 달 평균 ${formatWon(h2Fixed.monthlyAvg)} × ${h2Fixed.months.length}개월, 장부 반영분이 더 큰 달은 장부 금액 · 공급가액 기준)`}
          </p>
          <p className="pl-4 text-xs text-slate-500">
            {o.fixedCostRows.map((r) => `${r.name} ${formatWon(r.monthlyAvg)}`).join(", ")}
          </p>
        </>
      )}
      <p className="text-slate-500">
        하반기 예상 이익 = 하반기 매출-매입 + 세금계산서 미발행분 예상 이익 − 하반기 인건비
        {h2Fixed.applied && " − 남은 기간 고정지출"}
        <br />
        연간 예상 이익 = 상반기 확정 이익 + 하반기 예상 이익
      </p>

      <div className="mt-2 space-y-2 rounded-lg bg-slate-50 p-3 text-xs leading-relaxed text-slate-700">
        <p className="font-semibold text-slate-900">산출 방식 안내</p>
        <p>
          하반기(7~12월) 원장에는 두 종류의 프로젝트가 섞여 있습니다.
          <br />
          (가) 세금계산서를 모두 발행하고 마감된 프로젝트 — 매출·매입이 모두 원장에 반영되어 있어 원장
          합계만으로 손익이 산출됩니다.
          <br />
          (나) 수금 대기·공사 완료·진행중(발주액 등록) 프로젝트 — 자재비·인건비 등 매입은 이미 원장에
          반영되었으나, 세금계산서(매출)는 아직 발행 전이어서 매출이 누락되어 있습니다.
          <br />
          검토중 프로젝트의 발주액은 반영하지 않음(이미 지출한 매입은 반영) · 귀속 연도가 그 해인 프로젝트만 대상(다음
          해에 세금계산서를 발행할 프로젝트는 귀속 연도를 다음 해로 변경) · 외상 미정산 거래도 세금계산서 기준으로 반영 ·
          귀속 하위 프로젝트는 어미 프로젝트와 한 묶음으로 산출(하위의 발주액·매출·매입 합산, &quot;타 프로젝트 귀속&quot;
          상태는 어미 프로젝트의 상태 적용)
        </p>
        <p>
          (나)를 원장 그대로 &quot;하반기 매출-매입&quot;에 합산하면 매입만 반영되고 매출은 누락된 불완전한
          수치가 섞여 전체 손익이 왜곡됩니다. 따라서 (나)에 해당하는 거래는 &quot;하반기 매출-매입&quot;
          계산에서 제외하고, 대신 &quot;세금계산서 미발행분 예상 이익&quot;에서 &quot;발주액 − 하반기
          매입 − 대행구매액&quot;으로 별도 추정합니다(하반기에 실제로 발행한 세금계산서가 남은 발주액보다 많으면 실제
          발행 금액 기준). 이 방식으로 (나) 프로젝트의 매입은 어느 한쪽에서 정확히 한 번만 반영됩니다.
        </p>
        <p>
          (나) 프로젝트에 상반기(1~6월)에 이미 발행한 기성금이 있으면, 해당 매출은 상반기 확정 이익(세무사
          결산)에 포함되어 있으므로 발주액에서 차감한 잔액만 하반기분으로 반영합니다. 예: 발주액 5,000만원 중
          5월에 기성금 2,000만원을 발행했다면 하반기에는 3,000만원만 반영합니다. 전년도 이전에 발행한 기성금도 해당 연도
          이익에 포함되어 있으므로 같은 방식으로 차감합니다.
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
          하반기 전체 매출 8,000만원, 전체 매입 1억 2,000만원(그중 (나) 프로젝트 매입 5,000만원)인
          경우:
        </p>
        <ul className="ml-4 list-disc space-y-1">
          <li>
            하반기 매출-매입 = 8,000만원 − (1억 2,000만원 − 5,000만원) = 8,000만원 − 7,000만원 ={" "}
            <span className="font-semibold">1,000만원</span> ((나) 매입 5,000만원 제외)
          </li>
          <li>
            (나) 프로젝트 발주액 합계 9,000만원, 하반기 매입 5,000만원(위에서 제외한 금액과 동일), 대행구매
            500만원인 경우 → 세금계산서 미발행분 예상 이익 = 9,000만원 − 5,000만원 − 500만원 ={" "}
            <span className="font-semibold">3,500만원</span>
          </li>
          <li>여기서 (나)의 매입 5,000만원은 위 두 항목 중 한쪽에서만 한 번 차감되었습니다.</li>
        </ul>
        <p>
          상반기 확정 이익 3,000만원, 하반기 인건비 800만원까지 반영하면:
          <br />
          연간 예상 이익 = 3,000만원 + 1,000만원 + 3,500만원 − 800만원 ={" "}
          <span className="font-semibold">6,700만원</span>
        </p>
        <p className="text-slate-500">
          참고로 (나)를 제외하지 않고 &quot;하반기 매출-매입&quot;을 원장 그대로 합산한 뒤 &quot;세금계산서
          미발행분 예상 이익&quot;을 더하면, (나) 프로젝트의 매입 5,000만원이 두 번(①하반기 매출-매입,
          ②미발행분 예상 이익 계산) 차감되어 실제보다 5,000만원 적게 산출됩니다.
        </p>
      </div>
    </div>
  );
}
