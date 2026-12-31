import Link from "next/link";
import type { ReactNode } from "react";
import { createClient } from "@/lib/supabase/server";
import { formatWon, formatDate } from "@/lib/format";
import { cx } from "@/lib/cx";
import { ProjectProfitReport } from "@/components/ProjectProfitReport";
import { VendorDetailReport } from "@/components/VendorDetailReport";
import { YearFilter } from "@/components/YearFilter";
import { ReportProjectSiteFilter } from "@/components/ReportProjectSiteFilter";
import { ReportProjectPicker } from "@/components/ReportProjectPicker";
import { CollapsibleSection } from "@/components/CollapsibleSection";
import { AnnualSettlementSummary } from "@/components/AnnualSettlementSummary";
import { ProjectSummaryReport, type ProjectSummaryRow } from "@/components/ProjectSummaryReport";
import { projectStatusLabel, PROJECT_STATUS_REVIEW } from "@/lib/projectStatus";
import { AutoPrint } from "@/components/AutoPrint";
import { isLedgerVisible, remainingBalance } from "@/lib/credit";
import { resolveCategoryColor } from "@/lib/categoryColor";
import { VendorAggregateTable } from "@/components/VendorAggregateTable";
import { FixedExpensePanel } from "@/components/FixedExpensePanel";
import { loadFixedExpense } from "@/lib/fixedExpenseLoad";
import { getCurrentRole } from "@/lib/currentRole";
import { nowKstParts } from "@/lib/kstDate";
import { PurchaseItemSearchTable } from "@/components/PurchaseItemSearchTable";
import { VendorAgencyToggle } from "@/components/VendorAgencyToggle";
import { ClassificationPendingTable } from "@/components/ClassificationPendingTable";
import { CategoryAggregateTable } from "@/components/CategoryAggregateTable";
import { CategoryDetailReport } from "@/components/CategoryDetailReport";
import { ProjectProfitTable } from "@/components/ProjectProfitTable";
import { ProjectOverview } from "@/components/ProjectOverview";
import { ProjectPoReport } from "@/components/ProjectPoReport";
import { ReportPoFilter } from "@/components/ReportPoFilter";
import { filterPoRows, parsePoFilter, poIssuedLabel, poReportRows, poSummary } from "@/lib/projectPo";
import { projectOverviewRows, projectOverviewTotals } from "@/lib/projectOverview";
import { SiteProfitTable } from "@/components/SiteProfitTable";
import { SiteProfitReport } from "@/components/SiteProfitReport";
import { SortableSimpleTable } from "@/components/SortableSimpleTable";
import { RevenueVerificationTable } from "@/components/RevenueVerificationTable";
import { TransactionEditPopup } from "@/components/TransactionEditPopup";
import { WorkLogSummaryTable } from "@/components/WorkLogSummaryTable";
import { WorkLogMonthRangeFilter } from "@/components/WorkLogMonthRangeFilter";
import { WorkLogSiteFilter } from "@/components/WorkLogSiteFilter";
import { UnassignedWorkLogTable } from "@/components/UnassignedWorkLogTable";
import { UnassignedWorkLogMonthFilter } from "@/components/UnassignedWorkLogMonthFilter";
import { buildWorkLogSummary } from "@/lib/workLogSummary";
import {
  formatTripPeriod,
  headcountForProjects,
  profitPerWorkDay,
  tripProjectLabel,
  workDaySplitForProjects,
  type TripDayRow,
} from "@/lib/tripLog";
import { loadTripProjectDocs } from "@/lib/tripLogDocs";
import { loadTripExpenseRows } from "@/lib/tripExpenseLoad";
import { tripProjectRows } from "@/lib/tripOverview";
import { TripOverviewReport } from "@/components/TripOverviewReport";
import { parseMonthRange } from "@/lib/monthRange";
import { ReportExcelButton } from "@/components/ReportExcelButton";
import { fetchAllRows, fetchAllCreditPayments, fetchAllData, fetchAllRowsIn } from "@/lib/supabaseFetchAll";
import { purchaseCostOf, salesSupplyOf, supplyOf, vatOf } from "@/lib/vatBasis";
import type { WorkLog } from "@/lib/types";
import { nowKst } from "@/lib/kstDate";
import {
  effectiveStatus,
  fixedCostOutlook,
  invoiceBasedProfit,
  projectBasedProfit,
  projectGroups,
  remaindersWithCarried,
} from "@/lib/projectProfit";
import { loadEarlierOpenProjects } from "@/lib/projectTxLoad";
import { compareProjectCodeDesc } from "@/lib/projectCode";
import { receivableOf, receivedSalesByProject } from "@/lib/expectedReceivable";
import { categoryReportHref } from "@/lib/reportLinks";

const MONTH_LABELS = ["1월", "2월", "3월", "4월", "5월", "6월", "7월", "8월", "9월", "10월", "11월", "12월"];

type Row = {
  id: string;
  trans_date: string;
  type: string;
  payment_type: string;
  client_id: string | null;
  client_name_raw: string | null;
  project_id: string | null;
  category_id: string | null;
  item_name: string | null;
  sales_amount: number;
  sales_vat: number;
  purchase_amount: number;
  purchase_vat: number;
  needs_classification: boolean;
  tax_invoice_issued: boolean;
  clients: { name: string } | { name: string }[] | null;
  projects:
    | { name: string; status: string | null; sites: { name: string } | { name: string }[] | null }
    | { name: string; status: string | null; sites: { name: string } | { name: string }[] | null }[]
    | null;
  expense_categories:
    | { name: string; project_only: boolean; color: string | null }
    | { name: string; project_only: boolean; color: string | null }[]
    | null;
  payment_methods:
    | { name: string; text_color: string | null; background_color: string | null }
    | { name: string; text_color: string | null; background_color: string | null }[]
    | null;
};

type ProjectTripDayRow = Pick<TripDayRow, "project_id" | "work_date" | "staff_count" | "helper_count">;

type AgencyPurchaseRow = {
  id: string;
  project_id: string;
  item_name: string | null;
  amount: number;
  client_name: string | null;
  memo: string | null;
  category_id: string | null;
  expense_categories:
    | { name: string; project_only: boolean; color: string | null }
    | { name: string; project_only: boolean; color: string | null }[]
    | null;
  projects: { year: number; name: string; status: string | null } | { year: number; name: string; status: string | null }[] | null;
};

const TX_SELECT =
  "*, clients(name), projects(name, status, sites(name)), expense_categories(*), payment_methods(name, text_color, background_color)";

function one<T>(v: T | T[] | null): T | null {
  return Array.isArray(v) ? v[0] ?? null : v;
}

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<{
    year?: string;
    project?: string;
    vendor?: string;
    vendorAgency?: string;
    // 매출처별 집계 팝업(거래처 이름)
    customer?: string;
    // 카테고리별 집계 팝업 — 여러 개를 체크해서 열면 category가 반복돼 배열로 옴.
    category?: string | string[];
    site?: string;
    siteReport?: string;
    editTx?: string;
    wlMonths?: string;
    wlSite?: string;
    unassignedMonth?: string;
    printSection?: string;
    // 발주서 발급 현황 거르기(all·issued·not)
    po?: string;
  }>;
}) {
  const {
    year,
    project,
    vendor,
    vendorAgency,
    customer,
    category,
    site,
    siteReport,
    editTx,
    wlMonths,
    wlSite,
    unassignedMonth,
    printSection,
    po,
  } = await searchParams;
  const poFilter = parsePoFilter(po);
  const includeVendorAgency = vendorAgency === "1";
  const categoryNames = category ? (Array.isArray(category) ? category : [category]) : [];
  const categorySet = new Set(categoryNames);
  const currentYear = nowKst().year;
  const selectedYear = year ? Number(year) : currentYear;

  const supabase = await createClient();
  // 고정지출 칸(lib/fixedExpenseLoad.ts — 선택 연도와 상관없이 최근 12개월) — 다른 조회와 같이 시작. 예상 순이익율의 남은 달
  // 고정지출도 이것으로(대시보드 예상 세전이익과 같은 지정 줄·달 평균).
  const todayDate = nowKstParts().date;
  const fixedExpensePromise = loadFixedExpense(supabase, todayDate);
  // 아래 큰 조회가 먼저 실패하면 이 조회는 기다려지지 않음 — 처리 안 된 거부로 남지 않게(기다리는 곳에서는 그대로 오류)
  fixedExpensePromise.catch(() => {});
  // 예상 순이익율(발행일 기준)의 앞 해에서 넘어온 끝나지 않은 프로젝트 예정분 — 올해를 볼 때만(lib/projectTxLoad.ts, 대시보드와 같은 조회).
  // 못 불러오면 그 예정분 없이 계산하고 칸 아래에 안내.
  const carriedPromise =
    selectedYear === currentYear
      ? loadEarlierOpenProjects(supabase, selectedYear).then(
          (data) => ({ data, failed: false }),
          (err) => {
            console.error(err);
            return { data: null, failed: true };
          }
        )
      : Promise.resolve({ data: null, failed: false });
  const rolePromise = getCurrentRole();
  // 발주서 발급(110 SQL) — 그 해 프로젝트의 발급 여부. 칸이 없으면(실행 전) 오류 → "발주서 발급 현황" 칸을 숨김.
  const poIssuedPromise = Promise.resolve(supabase.from("projects").select("id, po_issued").eq("year", selectedYear));
  const [
    rawTx,
    { data: projects },
    { data: firstTx },
    creditPayments,
    { data: agencyPurchases },
    { data: expenseCategories },
    { data: clientRows },
    { data: bankAccounts },
    bankTxAll,
    creditPurchaseTxAll,
  ] = await Promise.all([
      fetchAllRows<Row>((from, to) =>
        supabase
          .from("transactions")
          .select(TX_SELECT)
          .gte("trans_date", `${selectedYear}-01-01`)
          .lte("trans_date", `${selectedYear}-12-31`)
          .order("trans_date", { ascending: true })
          .order("id", { ascending: true })
          .range(from, to)
      ),
      supabase
        .from("projects")
        .select(
          "id, project_code, name, status, progress_pct, site_id, parent_project_id, quote_amount, contract_amount, settlement_finalized, start_date, end_date, order_date, memo, sites(name)"
        )
        .eq("year", selectedYear),
      supabase.from("transactions").select("trans_date").order("trans_date", { ascending: true }).limit(1),
      fetchAllCreditPayments(supabase),
      fetchAllRows<AgencyPurchaseRow>((from, to) =>
        supabase
          .from("project_agency_purchases")
          .select(
            "id, project_id, item_name, amount, client_name, memo, category_id, expense_categories(name, project_only, color), projects!inner(year, name, status)"
          )
          .eq("projects.year", selectedYear)
          .order("id", { ascending: true })
          .range(from, to)
      ).then((data) => ({ data })),
      supabase.from("expense_categories").select("id, name, project_only, color").order("sort_order"),
      fetchAllData((from, to) => supabase.from("clients").select("name").order("name").order("id").range(from, to)),
      // 현재 자금 내역용 — 선택 연도와 무관하게 항상 "현재 시점" 기준이라 연도 필터를 안 건다.
      supabase.from("bank_accounts").select("id, opening_balance"),
      fetchAllRows<{ bank_account_id: string; direction: string; amount: number }>((from, to) =>
        supabase
          .from("bank_transactions")
          .select("bank_account_id, direction, amount")
          .order("id", { ascending: true })
          .range(from, to)
      ),
      fetchAllRows<{
        id: string;
        type: string;
        sales_amount: number;
        sales_vat: number;
        purchase_amount: number;
        purchase_vat: number;
      }>((from, to) =>
        supabase
          .from("transactions")
          .select("id, type, sales_amount, sales_vat, purchase_amount, purchase_vat")
          .eq("type", "매입")
          .eq("payment_type", "credit")
          .order("id", { ascending: true })
          .range(from, to)
      ),
    ]);

  const clientNames = (clientRows ?? []).map((c) => c.name);
  const [fixedExpense, role] = await Promise.all([fixedExpensePromise, rolePromise]);
  const canEditFixedExpense = role === "admin" || role === "staff";
  // 내역 표(거래처·카테고리·현장 내역, 매입 품목 검색, 분류 대기)의 체크칸·일괄 변경(11/11) — 바꿀 수 있는 관리자·직원만
  const canBulkEdit = role === "admin" || role === "staff";
  const fixedExportHeaders = [
    "구분",
    "거래처·카테고리",
    "달 평균",
    "나눈 달",
    "12달 합계",
    "나온 달",
    "낸 달 평균(참고)",
    "마지막 매입",
    "이번 달",
    "가장 적은 달",
    "가장 많은 달",
    ...fixedExpense.report.window.months,
  ];
  const fixedExportRows: (string | number)[][] = [
    ...fixedExpense.report.rows.map((r) => [
      r.kind === "client" ? "거래처" : "카테고리",
      r.name,
      r.monthlyAvg,
      r.since ? `${r.divisor}달(${r.since}부터)` : `${r.divisor}달`,
      r.total,
      `${r.monthsWithSpend}/12`,
      r.monthsWithSpend > 0 && r.monthsWithSpend !== r.divisor ? r.activeAvg : "",
      r.lastDate ?? "",
      r.thisMonth,
      r.minMonth,
      r.maxMonth,
      ...r.perMonth,
    ]),
    ...(fixedExpense.report.rows.length
      ? [["합계", "", fixedExpense.report.totalMonthly, "", fixedExpense.report.totalYear, "", "", "", "", "", "", ...fixedExpense.report.perMonth]]
      : []),
  ];

  const transactions = rawTx.filter((t) => isLedgerVisible(t, creditPayments));

  // 프로젝트 손익은 거래일 연도와 무관하게 그 프로젝트에 붙은 거래 전부로 계산 — 연도를 넘겨
  // 들어온 매입/매출(예: 작년 프로젝트의 올해 1월 매입)이 어느 해 보고서에서도 빠지지 않게.
  // 프로젝트 목록·손익 팝업·대시보드 이익 예상과 같은 기준. 작업일수·출장 투입 인원도 같은 이유로 기간 제한 없음.
  // 출장 날짜 줄(trip_log_days, 작업일지 팝업에서 "출장"을 체크한 날) — 작업일수를 사내·출장으로 나누고, 그날 적은
  // 사내·조공 인원을 출장 투입 인원으로 합산. 090 SQL 전이라 표가 없으면 null(출장 0일, 출장 투입 인원 "-").
  // 프로젝트가 수백 개여도 요청 주소가 너무 길어지지 않게 나눠 조회(fetchAllRowsIn).
  const projectIdList = (projects ?? []).map((p) => p.id);
  const [projectTxRaw, projectWorkLogRows, projectTripDays] = projectIdList.length
    ? await Promise.all([
        fetchAllRowsIn<Row>(projectIdList, (ids, from, to) =>
          supabase
            .from("transactions")
            .select(TX_SELECT)
            .in("project_id", ids)
            .order("id", { ascending: true })
            .range(from, to)
        ),
        fetchAllRowsIn<{ log_date: string; project_id: string | null }>(projectIdList, (ids, from, to) =>
          supabase
            .from("work_logs")
            .select("log_date, project_id")
            .in("project_id", ids)
            .order("id", { ascending: true })
            .range(from, to)
        ),
        fetchAllRowsIn<ProjectTripDayRow>(projectIdList, (ids, from, to) =>
          supabase
            .from("trip_log_days")
            .select("project_id, work_date, staff_count, helper_count")
            .in("project_id", ids)
            .order("id", { ascending: true })
            .range(from, to)
        ).catch(() => null),
      ])
    : [[] as Row[], [] as { log_date: string; project_id: string | null }[], [] as ProjectTripDayRow[]];
  const projectTx = projectTxRaw.filter((t) => isLedgerVisible(t, creditPayments));

  // 현재 자금 내역 — 선택 연도와 무관한 "현재" 스냅샷. 은행 총 잔액(마이너스 통장 있으면
  // 음수 가능)에서 아직 안 갚은 외상 매입 총액(VAT 포함, 완납 전까지 남은 잔액만)을 뺀
  // 실질 자금. 외상 매출(우리가 받을 돈)은 지출이 아니라서 안 뺀다.
  const bankBalanceByAccount = new Map<string, number>();
  for (const a of bankAccounts ?? []) bankBalanceByAccount.set(a.id, a.opening_balance ?? 0);
  for (const t of bankTxAll) {
    const delta = t.direction === "입금" ? t.amount : -t.amount;
    bankBalanceByAccount.set(t.bank_account_id, (bankBalanceByAccount.get(t.bank_account_id) ?? 0) + delta);
  }
  const bankTotalBalance = Array.from(bankBalanceByAccount.values()).reduce((s, v) => s + v, 0);
  const outstandingCreditPurchaseTotal = creditPurchaseTxAll.reduce(
    (s, t) => s + remainingBalance(t, creditPayments),
    0
  );
  const currentFunds = bankTotalBalance - outstandingCreditPurchaseTotal;

  const firstYear = Math.min(
    firstTx?.[0]?.trans_date ? Number(firstTx[0].trans_date.slice(0, 4)) : currentYear,
    currentYear
  );
  const years = Array.from({ length: currentYear - firstYear + 1 }, (_, i) => currentYear - i);
  if (!years.includes(selectedYear)) years.unshift(selectedYear);
  years.sort((a, b) => b - a);

  const monthly = MONTH_LABELS.map((label, i) => {
    // 날짜 문자열에서 월을 직접 읽음 — new Date()로 바꾸면 서버 시간대에 따라 월초 거래가 전달로 넘어갈 수 있음.
    const rows = transactions.filter((t) => Number(t.trans_date.slice(5, 7)) === i + 1);
    const sales = rows.reduce((s, t) => s + t.sales_amount + t.sales_vat, 0);
    const purchase = rows.reduce((s, t) => s + t.purchase_amount + t.purchase_vat, 0);
    return { label, sales, purchase, profit: sales - purchase };
  });

  const quarterly = [0, 1, 2, 3].map((q) => {
    const months = monthly.slice(q * 3, q * 3 + 3);
    return {
      label: `${q + 1}분기`,
      sales: months.reduce((s, m) => s + m.sales, 0),
      purchase: months.reduce((s, m) => s + m.purchase, 0),
      profit: months.reduce((s, m) => s + m.profit, 0),
    };
  });

  const yearTotal = {
    sales: monthly.reduce((s, m) => s + m.sales, 0),
    purchase: monthly.reduce((s, m) => s + m.purchase, 0),
  };

  const agencyByProject = new Map<string, number>();
  for (const a of agencyPurchases ?? []) {
    agencyByProject.set(a.project_id, (agencyByProject.get(a.project_id) ?? 0) + a.amount);
  }

  // 이미 받은 매출(즉시결제·정산 끝난 외상) — 남은 금액(미수) = 수주예상액 − 받은 매출(대시보드 수금 예정액·프로젝트 목록 미수 금액과
  // 같은 계산, receivableOf — 진행중·공사 완료·수금 대기만).
  const receivedByProject = receivedSalesByProject(projectTxRaw, creditPayments);
  const receivableAmount = (group: Parameters<typeof receivableOf>[0]) => {
    const r = receivableOf(group, agencyByProject, receivedByProject);
    return r && r.quote > 0 ? r.amount : null;
  };
  // 기본 순서 = 프로젝트 번호 최신순(프로젝트 목록·거래 등록 선택 목록과 같게 — 예전엔 조회 순서가 정해지지 않아 프로젝트를 고치면
  // 줄 위치가 바뀔 수 있었음, 11/7). 머리글을 누르면 그 칸으로 정렬.
  const byProjectAll = [...(projects ?? [])].sort((a, b) => compareProjectCodeDesc(a.project_code, b.project_code)).map((p) => {
    const rows = projectTx.filter((t) => t.project_id === p.id);
    // 손익은 부가세 제외 기준 — 발주액·대행구매액이 부가세 제외라 매출·매입도 공급가로 맞춘다
    // (총액을 부가세 포함으로 보고 ÷1.1, 인건비 등 비과세 카테고리는 총액 그대로 — lib/vatBasis.ts).
    const sales = rows.reduce((s, t) => s + salesSupplyOf(t), 0);
    const purchase = rows.reduce((s, t) => s + purchaseCostOf(t), 0);
    const quoteAmount = p.quote_amount ?? 0;
    const agencyAmount = agencyByProject.get(p.id) ?? 0;
    // 프로젝트 손익보고서 팝업과 동일한 방식(발주액-매입-대행구매액)으로 통일.
    const profit = quoteAmount - purchase - agencyAmount;
    // 수주액이 발주액-대행구매액과 다르면(입력 실수 가능성) 프로젝트명을 노란색으로 표시.
    // 단, 결산 정리가 끝난 프로젝트는 목록에서 일반 검정으로 되돌림(보고서 팝업 안 경고는 별개, 항상 유지).
    const contractMismatch =
      !p.settlement_finalized && (p.contract_amount ?? 0) > 0 && quoteAmount - (p.contract_amount ?? 0) - agencyAmount !== 0;
    // 근무일수(이 프로젝트 작업일지 날짜, 같은 날은 하루 — 출장 날짜 포함)와 근무일당 이익금(11/13 사용자 요청). 줄마다 자기 것
    // (손익 칸과 같게), 발주액이 없으면 이익을 알 수 없어 "-"(손익보고서 팝업의 "발주액 미입력"과 같게).
    const workDays = workDaySplitForProjects(projectWorkLogRows, projectTripDays, [p.id]).total;
    const profitPerDay = profitPerWorkDay(quoteAmount > 0 ? profit : null, workDays);
    return { ...p, quoteAmount, sales, purchase, profit, workDays, profitPerDay, contractMismatch, receivable: receivableAmount([p]) };
  });
  // 묶음(맨 위 어미 + 귀속 하위 — 예전 3단 자료도 맨 위 어미로)과 "타 프로젝트 귀속" 하위가 물려받는 어미 상태 — 대시보드
  // 이익 예상·프로젝트 목록과 같은 기준(lib/projectProfit.ts).
  const yearGroups = projectGroups(byProjectAll);
  const groupMembersByRoot = new Map(yearGroups.map((g) => [g.root.id, g.members]));
  const effectiveStatusById = new Map(
    yearGroups.flatMap(({ root, members }) => members.map((m) => [m.id, effectiveStatus(m, root)] as const))
  );

  const projectSiteOptions = Array.from(
    new Map(
      (projects ?? [])
        .filter((p) => p.site_id)
        .map((p) => [p.site_id as string, (one(p.sites) as { name: string } | null)?.name ?? "-"])
    ).entries()
  )
    .map(([value, label]) => ({ value, label }))
    .sort((a, b) => a.label.localeCompare(b.label));

  const byProject = site ? byProjectAll.filter((p) => p.site_id === site) : byProjectAll;

  // 프로젝트 요약(A4 재무제표) 대상 — 공사완료·완료 수금대기·수금완료 3개 상태만.
  // 귀속(parent_project_id가 있는) 프로젝트는 절대 단독으로 카드를 만들지 않고 항상
  // 어미(상위) 프로젝트 쪽에 발주액·매입·대행구매·카테고리 내역을 합산해서 보여준다
  // (같은 해에 등록된 귀속 프로젝트만 대상 — 연도가 다르면 못 합침, 기존 한계와 동일. 예전 3단 자료의 하위의 하위도 맨 위
  // 어미 카드에 — 예전엔 가운데 하위가 카드를 못 만들어 그 아래 금액이 어느 카드에도 안 들어갔음).
  // 매입내역 전체가 아니라 카테고리별 합산 금액만 쓰므로 프로젝트별로 매입/대행구매를
  // 카테고리 단위로 다시 묶는다(전체 집계용 byCategory/agencyByCategory와 같은 방식,
  // 프로젝트(+귀속 하위) 그룹 단위로만 좁힌 버전).
  const PROJECT_SUMMARY_STATUSES = ["done", "done_awaiting_payment", "collected"];
  const projectSummaryRows: ProjectSummaryRow[] = byProject
    .filter((p) => !p.parent_project_id && PROJECT_SUMMARY_STATUSES.includes(p.status ?? ""))
    .map((p) => {
      const group = [p, ...(groupMembersByRoot.get(p.id) ?? []).filter((m) => m.id !== p.id)];
      const groupIds = new Set(group.map((g) => g.id));

      const catMap = new Map<string, { name: string; amount: number; color?: string }>();
      let purchaseCost = 0;
      let purchaseSupply = 0;
      let purchaseVat = 0;
      for (const t of projectTx.filter((t) => t.project_id && groupIds.has(t.project_id) && t.type === "매입")) {
        const cat = one(t.expense_categories) as { name: string; project_only: boolean; color: string | null } | null;
        const name = cat?.name ?? "미분류";
        const entry = catMap.get(name) ?? { name, amount: 0, color: cat ? resolveCategoryColor(cat) : undefined };
        // 카테고리 내역·이익은 발주액과 같은 부가세 제외(돌려받는 부가세만 뺀) 기준(매입세액 불공제 카테고리는
        // 매입 총액 전부가 비용). 공급가액·부가세 표시는 항상 실제 공급가/세액 분리(supplyOf/vatOf) — 불공제라도
        // 세금계산서상 부가세는 실재하므로 전액을 공급가액으로 잘못 표시하지 않는다.
        entry.amount += purchaseCostOf(t);
        catMap.set(name, entry);
        purchaseCost += purchaseCostOf(t);
        purchaseSupply += supplyOf(t);
        purchaseVat += vatOf(t);
      }
      let agencyAmount = 0;
      for (const a of (agencyPurchases ?? []).filter((a) => groupIds.has(a.project_id))) {
        const cat = one(a.expense_categories) as { name: string; project_only: boolean; color: string | null } | null;
        const name = cat?.name ?? "미분류";
        const entry = catMap.get(name) ?? { name, amount: 0, color: cat ? resolveCategoryColor(cat) : undefined };
        entry.amount += a.amount;
        catMap.set(name, entry);
        agencyAmount += a.amount;
      }
      const quoteAmount = group.reduce((s, g) => s + g.quoteAmount, 0);
      const purchaseTotal = purchaseSupply + purchaseVat;
      const profit = quoteAmount - purchaseCost - agencyAmount;
      const margin = quoteAmount > 0 ? (profit / quoteAmount) * 100 : null;
      const workDays = workDaySplitForProjects(projectWorkLogRows, projectTripDays, groupIds);
      const headcount = headcountForProjects(projectTripDays, groupIds);
      return {
        id: p.id,
        projectCode: p.project_code ?? null,
        name: p.name,
        siteName: (one(p.sites) as { name: string } | null)?.name ?? null,
        status: p.status,
        startDate: p.start_date ?? null,
        endDate: p.end_date ?? null,
        orderDate: p.order_date ?? null,
        memo: p.memo ?? null,
        workDays,
        headcount,
        childNames: group.length > 1 ? group.slice(1).map((g) => g.name) : [],
        quoteAmount,
        agencyAmount,
        purchaseTotal,
        purchaseSupply,
        purchaseVat,
        contractAmountExpected: quoteAmount - agencyAmount,
        receivable: receivableAmount(group),
        profit,
        margin,
        categoryBreakdown: Array.from(catMap.values()).sort((a, b) => b.amount - a.amount),
      };
    })
    .sort((a, b) => (a.projectCode ?? "").localeCompare(b.projectCode ?? "") || a.name.localeCompare(b.name, "ko"));

  const projectSummaryExportRows = projectSummaryRows.map((p) => [
    p.projectCode ?? "-",
    p.name,
    p.siteName ?? "-",
    projectStatusLabel(p.status),
    p.workDays.inhouse,
    p.workDays.trip,
    p.workDays.total,
    p.headcount?.staff ?? "-",
    p.headcount?.helper ?? "-",
    p.headcount?.people ?? "-",
    p.quoteAmount,
    p.agencyAmount,
    p.purchaseSupply,
    p.purchaseVat,
    p.purchaseTotal,
    p.contractAmountExpected,
    p.receivable ?? "",
    p.profit,
    p.margin === null ? 0 : Math.round(p.margin * 100) / 100,
    p.memo ?? "",
  ]);

  // 매출 검증: 수주액(실수령액으로 입력해둔 금액)과 실제 매출 원장(세금계산서 기준) 합계를
  // 대조 — 수주액 필드만 입력되고 원장에 매출이 안 찍혔거나, 반대로 원장엔 매출이 있는데
  // 수주액이 비어있거나, 금액이 서로 다른 경우를 찾아낸다.
  const revenueVerificationRows = byProject
    .filter((p) => (p.contract_amount ?? 0) > 0 || p.sales > 0)
    .map((p) => ({
      id: p.id,
      name: p.name,
      siteName: (one(p.sites) as { name: string } | null)?.name ?? null,
      status: p.status,
      quoteAmount: p.quoteAmount,
      contractAmount: p.contract_amount ?? 0,
      ledgerSales: p.sales,
    }));

  // 합계에서 검토중(아직 수주 전) 프로젝트의 발주액은 뺀다(사용자 요청) — 이미 쓴 매입·대행구매는 실제 지출이라 매입 합계·
  // 이익금에 넣음(사용자 결정 10/28, 대시보드 프로젝트 기준 예상 이익과 같은 기준). 검토중 어미의 "타 프로젝트 귀속" 하위도
  // 검토중으로 봄(대시보드와 같게 — 예전엔 하위 발주액이 여기만 들어갔음). 표에는 검토중 행도 그대로 보임.
  const isReview = (p: { id: string; status: string | null }) =>
    (effectiveStatusById.get(p.id) ?? p.status) === PROJECT_STATUS_REVIEW;
  const reviewProjects = byProject.filter(isReview);
  const projectSummaryQuoteAmount = byProject.filter((p) => !isReview(p)).reduce((s, p) => s + p.quoteAmount, 0);
  const projectSummaryProfit = byProject.reduce((s, p) => s + (isReview(p) ? p.profit - p.quoteAmount : p.profit), 0);
  const projectSummary = {
    count: byProject.length,
    reviewCount: reviewProjects.length,
    sales: byProject.reduce((s, p) => s + p.sales, 0),
    purchase: byProject.reduce((s, p) => s + p.purchase, 0),
    quoteAmount: projectSummaryQuoteAmount,
    profit: projectSummaryProfit,
    profitRate: projectSummaryQuoteAmount > 0 ? (projectSummaryProfit / projectSummaryQuoteAmount) * 100 : null,
    // 남은 금액(미수) 합계 — 현장 필터가 없으면 대시보드 수금 예정액과 같음.
    receivable: receivableOf(byProject, agencyByProject, receivedByProject)?.amount ?? 0,
  };

  // 프로젝트 한눈에 보기(11/23 사용자 요청) — 줄 = 어미 + 귀속 하위 묶음(줄을 누르면 여는 프로젝트 보고서와 같게), 합계는 위
  // projectSummary(검토중 발주액 제외)와 같은 숫자. 기본 순서 = 프로젝트 번호 최신순(프로젝트별 손익 표와 같게). lib/projectOverview.ts
  const overviewRows = projectOverviewRows({
    projects: byProject,
    purchaseByProject: new Map(byProject.map((p) => [p.id, p.purchase])),
    agencyByProject,
    isReview,
    workLogs: projectWorkLogRows,
    tripDays: projectTripDays,
  }).sort((a, b) => compareProjectCodeDesc(a.code, b.code));
  const overviewTotals = projectOverviewTotals(overviewRows);
  const overviewSiteLabel = site ? projectSiteOptions.find((o) => o.value === site)?.label ?? null : null;

  // 발주서 발급 현황(11/27 사용자 요청) — 그 해 프로젝트(현장 필터를 따름)마다 발급 여부, 거르기는 주소 ?po=(인쇄·엑셀도 거른 그대로).
  // 요약은 거르기 전 전체. 110 SQL 실행 전이면 칸을 숨김. lib/projectPo.ts
  const { data: poIssuedData, error: poIssuedError } = await poIssuedPromise;
  const poReady = !poIssuedError;
  const poIssuedById = new Map((poIssuedData ?? []).map((r) => [r.id as string, Boolean(r.po_issued)]));
  const poAllRows = poReportRows(
    byProject.map((p) => ({ ...p, siteName: (one(p.sites) as { name: string } | null)?.name ?? null })),
    poIssuedById
  );
  const poRowsShown = filterPoRows(poAllRows, poFilter);
  const poSummaryAll = poSummary(poAllRows);

  // 상단 박스의 "예상 순이익율" — 대시보드 맨 위 "예상 세전이익"(상반기 확정치가 없을 때)과 같은 계산서 발행일 기준(12/31 사용자 결정,
  // lib/projectProfit.ts의 invoiceBasedProfit: 그 해 장부(거래일 기준·외상 미정산 포함·프로젝트 없는 거래 포함) + 아직 안 끊은 계산서 예정분 −
  // 남은 달 고정지출, site 필터와 무관) ÷ 예상 매출(그 해 발행 매출 + 예정분). 아래 줄은 프로젝트 기준(참고, 12/31 사용자 요청 "프로젝트 기준으로도
  // 볼 수 있게" — projectBasedProfit ÷ 발주액 합계(검토중 제외), 예전 이 칸의 계산). 수주액(수기 입력)은 입력 확인용이라 계산에 안 씀. 이번 달부터
  // 12월까지는 고정지출 달 평균을 매입으로(대시보드와 같게 — fixedCostOutlook, 지난 해는 반영 없음).
  const yearFixedCost = fixedCostOutlook(selectedYear, todayDate, fixedExpense.costRows, projects ?? [], rawTx);
  const carriedLoad = await carriedPromise;
  const yearRemainders = remaindersWithCarried(
    selectedYear,
    currentYear,
    { projects: projects ?? [], projectTx: projectTxRaw, agencyByProject },
    carriedLoad.data
  );
  const yearEstimate = invoiceBasedProfit(selectedYear, rawTx, yearRemainders, yearFixedCost.annual.added);
  const yearProfitEstimateRate = yearEstimate.revenue > 0 ? (yearEstimate.profit / yearEstimate.revenue) * 100 : null;
  const projectEstimate = projectBasedProfit(projects ?? [], projectTxRaw, rawTx, agencyByProject, yearFixedCost.project.added);
  const projectEstimateRate =
    projectEstimate.quoteTotal > 0 ? (projectEstimate.profit / projectEstimate.quoteTotal) * 100 : null;

  // 현장별 손익 (프로젝트 없는 일반경비는 별도 묶음)
  const siteMap = new Map<string, { name: string; sales: number; purchase: number }>();
  for (const t of transactions) {
    const proj = one(t.projects);
    const s = proj ? one(proj.sites) : null;
    const key = s?.name ?? "일반경비(현장 외)";
    const entry = siteMap.get(key) ?? { name: key, sales: 0, purchase: 0 };
    entry.sales += t.sales_amount + t.sales_vat;
    entry.purchase += t.purchase_amount + t.purchase_vat;
    siteMap.set(key, entry);
  }
  const bySite = Array.from(siteMap.values())
    .map((s) => ({ ...s, profit: s.sales - s.purchase }))
    .sort((a, b) => b.sales + b.purchase - (a.sales + a.purchase));

  // 현장별 손익 팝업(현장 내역서) — bySite와 동일한 방식(프로젝트의 현장명 매칭)으로
  // 그 현장에 속한 거래(매출+매입)를 전부 모음.
  const siteDetailRows = siteReport
    ? transactions
        .filter((t) => {
          const proj = one(t.projects);
          const s = proj ? one(proj.sites) : null;
          return (s?.name ?? null) === siteReport;
        })
        .map((t) => {
          const proj = one(t.projects) as { name: string; status: string | null } | null;
          const cat = one(t.expense_categories) as { name: string; project_only: boolean; color: string | null } | null;
          const pm = one(t.payment_methods) as {
            name: string;
            text_color: string | null;
            background_color: string | null;
          } | null;
          return {
            id: t.id,
            kind: t.type as "매출" | "매입",
            trans_date: t.trans_date as string | null,
            project_name: proj?.name ?? null,
            project_status: proj?.status ?? null,
            item_name: t.item_name,
            amount: t.type === "매출" ? t.sales_amount + t.sales_vat : t.purchase_amount + t.purchase_vat,
            category_name: cat?.name ?? null,
            category_project_only: cat?.project_only ?? false,
            category_color: cat?.color ?? null,
            payment_method_name: pm?.name ?? null,
            payment_method_text_color: pm?.text_color ?? null,
            payment_method_background_color: pm?.background_color ?? null,
          };
        })
    : [];

  // 거래처별 매입/매출 집계
  function clientBreakdown(type: "매입" | "매출") {
    const map = new Map<string, { name: string; count: number; amount: number }>();
    for (const t of transactions.filter((t) => t.type === type)) {
      const client = one(t.clients);
      const name = client?.name ?? t.client_name_raw ?? "미지정";
      const amount = type === "매입" ? t.purchase_amount + t.purchase_vat : t.sales_amount + t.sales_vat;
      const entry = map.get(name) ?? { name, count: 0, amount: 0 };
      entry.count += 1;
      entry.amount += amount;
      map.set(name, entry);
    }
    return Array.from(map.values()).sort((a, b) => b.amount - a.amount);
  }
  const byCustomer = clientBreakdown("매출");

  // 매입처별 대행구매 집계 (거래처명 기준 — 체크박스로 매입 집계와 합산해서 보여줄 때 씀)
  const agencyByVendorMap = new Map<string, { name: string; count: number; amount: number }>();
  for (const a of agencyPurchases ?? []) {
    const name = a.client_name ?? "미지정";
    const entry = agencyByVendorMap.get(name) ?? { name, count: 0, amount: 0 };
    entry.count += 1;
    entry.amount += a.amount;
    agencyByVendorMap.set(name, entry);
  }

  // 매입(부가세 포함)과 대행구매(부가세 제외)는 기준이 달라서 합치지 않고, 토글을 켜면 별도 칸으로만 보여준다.
  const byVendor = clientBreakdown("매입");
  const agencyByVendor = Array.from(agencyByVendorMap.values());

  // 프로젝트 분류 대기 중인 거래 (엑셀 대량입력에서 프로젝트명은 인식했지만 실제
  // project_id 매칭을 못 찾아 담당자 확인이 필요한 건들)
  const classificationPendingRows = transactions
    .filter((t) => t.needs_classification)
    .map((t) => {
      const client = one(t.clients) as { name: string } | null;
      return {
        id: t.id,
        date: t.trans_date,
        type: t.type,
        clientName: client?.name ?? t.client_name_raw ?? "미지정",
        itemName: t.item_name ?? "-",
        amount: t.type === "매출" ? t.sales_amount + t.sales_vat : t.purchase_amount + t.purchase_vat,
        editHref: `/reports?year=${selectedYear}${site ? `&site=${site}` : ""}&editTx=${t.id}`,
      };
    });

  // 카테고리별 매입 집계
  const byCategory = (() => {
    const map = new Map<string, { name: string; count: number; amount: number; color?: string }>();
    for (const t of transactions.filter((t) => t.type === "매입")) {
      const category = one(t.expense_categories) as { name: string; project_only: boolean; color: string | null } | null;
      const name = category?.name ?? "미분류";
      const entry = map.get(name) ?? { name, count: 0, amount: 0, color: category ? resolveCategoryColor(category) : undefined };
      entry.count += 1;
      entry.amount += t.purchase_amount + t.purchase_vat;
      map.set(name, entry);
    }
    return Array.from(map.values()).sort((a, b) => b.amount - a.amount);
  })();

  // 카테고리별 대행구매 집계 (매입장과 별개 — 절대 합산하지 않고 별도 컬럼으로만 표시)
  const agencyByCategory = (() => {
    const map = new Map<string, { name: string; count: number; amount: number; color?: string }>();
    for (const a of agencyPurchases ?? []) {
      const category = one(a.expense_categories) as { name: string; project_only: boolean; color: string | null } | null;
      const name = category?.name ?? "미분류";
      const entry = map.get(name) ?? { name, count: 0, amount: 0, color: category ? resolveCategoryColor(category) : undefined };
      entry.count += 1;
      entry.amount += a.amount;
      map.set(name, entry);
    }
    return Array.from(map.values()).sort((a, b) => b.amount - a.amount);
  })();

  const pad = (n: number) => String(n).padStart(2, "0");
  const wlMonthRange = parseMonthRange(wlMonths);
  const wlStart = `${selectedYear}-${pad(wlMonthRange.start)}-01`;
  const wlEndLastDay = new Date(selectedYear, wlMonthRange.end, 0).getDate();
  const wlEnd = `${selectedYear}-${pad(wlMonthRange.end)}-${pad(wlEndLastDay)}`;

  const unassignedMonthNum = unassignedMonth ? Number(unassignedMonth) : null;
  const uStart = unassignedMonthNum ? `${selectedYear}-${pad(unassignedMonthNum)}-01` : `${selectedYear}-01-01`;
  const uEndDay = unassignedMonthNum ? new Date(selectedYear, unassignedMonthNum, 0).getDate() : 31;
  const uEnd = unassignedMonthNum
    ? `${selectedYear}-${pad(unassignedMonthNum)}-${pad(uEndDay)}`
    : `${selectedYear}-12-31`;

  const [wlRows, { data: wlSites }, unassignedLogRows, { data: wlChecks }, tripOverview, tripExpense] = await Promise.all([
    // 내용이 빈 줄은 앞 줄 내용을 이어받아서 그 해 1월 1일부터 가져옴 — 세는 건 wlStart~wlEnd 안의 줄만.
    fetchAllRows<WorkLog>((from, to) =>
      supabase
        .from("work_logs")
        .select("*, projects(name)")
        .gte("log_date", `${selectedYear}-01-01`)
        .lte("log_date", wlEnd)
        .order("id", { ascending: true })
        .range(from, to)
    ),
    fetchAllData((from, to) => supabase.from("sites").select("id, name, color").order("id").range(from, to)),
    fetchAllRows<{ id: string; log_date: string; site_id: string | null; title: string | null }>((from, to) =>
      supabase
        .from("work_logs")
        .select("id, log_date, site_id, title")
        .not("site_id", "is", null)
        .is("project_id", null)
        .gte("log_date", uStart)
        .lte("log_date", uEnd)
        .order("log_date", { ascending: true })
        .order("id", { ascending: true })
        .range(from, to)
    ),
    supabase.from("work_log_summary_checks").select("group_key").eq("year", selectedYear),
    // 출장 현황 — 출장일지 탭과 같은 불러오기(그 해 전체). 090 표가 없으면 tableMissing.
    loadTripProjectDocs(supabase, {
      year: selectedYear,
      start: `${selectedYear}-01-01`,
      end: `${selectedYear}-12-31`,
      periodLabel: `${selectedYear}년`,
    }),
    // 출장비(117 SQL, 12/13) — 그 해 출장비로 체크한 거래(출장 현황 합계·평균)
    loadTripExpenseRows(supabase, selectedYear),
  ]);

  const wlRowsFiltered = wlSite ? wlRows.filter((r) => r.site_id === wlSite) : wlRows;
  const workLogSummaryRaw = buildWorkLogSummary(wlRowsFiltered, wlSites ?? [], { from: wlStart, to: wlEnd });
  // 특정 현장으로 좁혀보면 현장에 안 묶이는 휴무/사내/기타 특수 항목은 그 현장 이야기가 아니라서 뺌.
  const workLogSummary = wlSite ? workLogSummaryRaw.filter((r) => !r.isSpecial) : workLogSummaryRaw;
  const workLogTotalDays = new Set(wlRowsFiltered.filter((r) => r.log_date >= wlStart).map((r) => r.log_date)).size;

  const siteNameById = new Map((wlSites ?? []).map((s) => [s.id, s.name]));
  const unassignedRows = unassignedLogRows.map((r) => ({
    id: r.id,
    date: r.log_date,
    siteName: siteNameById.get(r.site_id ?? "") ?? "-",
    title: r.title ?? "",
  }));
  const unassignedDayCount = new Set(unassignedRows.map((r) => r.date)).size;

  // 카테고리별 집계 팝업 — 매입 내역 + 대행구매 내역을 합쳐서 보여줌(체크한 카테고리 여러 개면 한 번에).
  const categoryPurchaseRows = categoryNames.length
    ? transactions
        .filter((t) => t.type === "매입")
        .filter((t) => {
          const c = one(t.expense_categories) as { name: string; project_only: boolean; color: string | null } | null;
          return categorySet.has(c?.name ?? "미분류");
        })
        .map((t) => {
          const client = one(t.clients) as { name: string } | null;
          const proj = one(t.projects) as { name: string; status: string | null } | null;
          const c = one(t.expense_categories) as { name: string } | null;
          return {
            id: t.id,
            kind: "매입" as const,
            trans_date: t.trans_date as string | null,
            client_name: client?.name ?? t.client_name_raw ?? "미지정",
            project_name: proj?.name ?? null,
            project_status: proj?.status ?? null,
            item_name: t.item_name,
            amount: t.purchase_amount + t.purchase_vat,
            category_name: c?.name ?? "미분류",
          };
        })
    : [];

  const categoryAgencyRows = categoryNames.length
    ? (agencyPurchases ?? [])
        .filter((a) => {
          const c = one(a.expense_categories) as { name: string; project_only: boolean; color: string | null } | null;
          return categorySet.has(c?.name ?? "미분류");
        })
        .map((a) => {
          const proj = one(a.projects) as { name: string; status: string | null } | null;
          const c = one(a.expense_categories) as { name: string } | null;
          return {
            id: a.id,
            kind: "대행구매" as const,
            trans_date: null as string | null,
            client_name: a.client_name,
            project_name: proj?.name ?? null,
            project_status: proj?.status ?? null,
            item_name: a.item_name,
            amount: a.amount,
            category_id: a.category_id as string | null,
            memo: a.memo as string | null,
            category_name: c?.name ?? "미분류",
          };
        })
    : [];

  const vendorRows = vendor
    ? transactions
        .filter((t) => t.type === "매입" && ((one(t.clients) as { name: string } | null)?.name ?? t.client_name_raw ?? "미지정") === vendor)
        .map((t) => {
          const category = one(t.expense_categories) as { name: string; project_only: boolean; color: string | null } | null;
          const proj = one(t.projects) as { name: string; status: string | null } | null;
          const pm = one(t.payment_methods) as {
            name: string;
            text_color: string | null;
            background_color: string | null;
          } | null;
          return {
            id: t.id,
            kind: "매입" as const,
            trans_date: t.trans_date as string | null,
            item_name: t.item_name,
            amount: t.purchase_amount + t.purchase_vat,
            project_name: proj?.name ?? null,
            project_status: proj?.status ?? null,
            needs_classification: t.needs_classification,
            tax_invoice_issued: Boolean(t.tax_invoice_issued),
            category_name: category?.name ?? null,
            category_project_only: category?.project_only ?? false,
            category_color: category?.color ?? null,
            payment_method_name: pm?.name ?? null,
            payment_method_text_color: pm?.text_color ?? null,
            payment_method_background_color: pm?.background_color ?? null,
          };
        })
    : [];

  const vendorAgencyRows =
    vendor && includeVendorAgency
      ? (agencyPurchases ?? [])
          .filter((a) => (a.client_name ?? "미지정") === vendor)
          .map((a) => {
            const category = one(a.expense_categories) as { name: string; project_only: boolean; color: string | null } | null;
            const proj = one(a.projects) as { name: string; status: string | null } | null;
            return {
              id: a.id,
              kind: "대행구매" as const,
              trans_date: null as string | null,
              item_name: a.item_name,
              amount: a.amount,
              project_name: proj?.name ?? null,
              project_status: proj?.status ?? null,
              needs_classification: false,
              tax_invoice_issued: null,
              category_name: category?.name ?? null,
              category_project_only: category?.project_only ?? false,
              category_color: category?.color ?? null,
              payment_method_name: null,
              payment_method_text_color: null,
              payment_method_background_color: null,
            };
          })
      : [];

  const vendorAllRows = [...vendorRows, ...vendorAgencyRows];

  // 매출처별 집계에서 거래처 이름을 누르면 여는 매출 내역(11/26 사용자 요청) — 집계와 같은 거래·같은 이름 기준(clientBreakdown)이라
  // 팝업 합계 = 그 줄의 매출 합계. 현장 필터는 닫아도 그대로 남게 주소에 붙임.
  const customerCloseHref = `/reports?year=${selectedYear}${site ? `&site=${site}` : ""}`;
  const customerHref = (name: string) => `${customerCloseHref}&customer=${encodeURIComponent(name)}`;
  const customerRows = customer
    ? transactions
        .filter((t) => t.type === "매출" && ((one(t.clients) as { name: string } | null)?.name ?? t.client_name_raw ?? "미지정") === customer)
        .map((t) => {
          const category = one(t.expense_categories) as { name: string; project_only: boolean; color: string | null } | null;
          const proj = one(t.projects) as { name: string; status: string | null } | null;
          const pm = one(t.payment_methods) as {
            name: string;
            text_color: string | null;
            background_color: string | null;
          } | null;
          return {
            id: t.id,
            kind: "매출" as const,
            trans_date: t.trans_date as string | null,
            item_name: t.item_name,
            amount: t.sales_amount + t.sales_vat,
            project_name: proj?.name ?? null,
            project_status: proj?.status ?? null,
            needs_classification: t.needs_classification,
            tax_invoice_issued: Boolean(t.tax_invoice_issued),
            category_name: category?.name ?? null,
            category_project_only: category?.project_only ?? false,
            category_color: category?.color ?? null,
            payment_method_name: pm?.name ?? null,
            payment_method_text_color: pm?.text_color ?? null,
            payment_method_background_color: pm?.background_color ?? null,
          };
        })
    : [];

  const popupOpen = Boolean(project || vendor || customer || categoryNames.length);
  const isolate = Boolean(printSection);

  // 항목별 "인쇄" 버튼 — 해당 항목 하나만 남기고 나머지는 인쇄에서 숨긴 채로
  // 새로 접속해서(?printSection=키) AutoPrint가 자동으로 인쇄창을 띄움. 인쇄창이
  // 닫히면 printSection만 뺀 현재 필터 그대로 되돌아감(cleanupHref).
  function reportUrl(extra?: { printSection: string }) {
    const p = new URLSearchParams();
    p.set("year", String(selectedYear));
    if (site) p.set("site", site);
    if (includeVendorAgency) p.set("vendorAgency", "1");
    if (wlMonths) p.set("wlMonths", wlMonths);
    if (wlSite) p.set("wlSite", wlSite);
    if (unassignedMonth) p.set("unassignedMonth", unassignedMonth);
    if (poFilter !== "all") p.set("po", poFilter);
    if (extra?.printSection) p.set("printSection", extra.printSection);
    return `/reports?${p.toString()}`;
  }
  function hiddenClass(key: string) {
    return popupOpen || (isolate && printSection !== key) ? "print:hidden" : "";
  }
  function printLink(section: string) {
    return (
      <Link
        href={reportUrl({ printSection: section })}
        className="inline-flex items-center rounded-lg border border-slate-300 px-3 py-1.5 text-xs text-slate-600 hover:bg-slate-100 print:hidden"
      >
        인쇄
      </Link>
    );
  }

  // 각 항목 headerExtra에 공통으로 들어가는 "(항목별 부가 컨트롤 +) 엑셀 + 인쇄" 조합.
  // 필터·요약처럼 항목마다 다른 부가 컨트롤은 extra로 앞에 얹어서 함께 표시.
  function sectionControls(
    section: string,
    excel: { filename: string; headers: string[]; rows: (string | number)[][] },
    extra?: ReactNode
  ) {
    return (
      // max-md:flex-wrap: 휴대폰에서 요약 글자·선택칸·버튼을 한 줄에 우겨넣어 요약은 몇 자씩 세로로 쪼개지고
      // 선택칸은 "전체"·"프로"만 보였음 — 넘치면 다음 줄로.
      <div className="flex items-center gap-2 max-md:flex-wrap print:hidden">
        {extra}
        <ReportExcelButton filename={excel.filename} headers={excel.headers} rows={excel.rows} />
        {printLink(section)}
      </div>
    );
  }

  // 항목이 많아서 성격별로 구역을 나누고, 각 구역 자체를 드롭다운(기본 숨김)으로
  // 묶음 — 단, 그 구역 안의 항목을 개별 인쇄하는 중이면 그 구역은 열려 있어야
  // 인쇄될 내용이 실제로 화면(DOM)에 존재하게 됨.
  // 항목 하나만 인쇄할 때는 구역 제목(재무 개요·프로젝트 등)도 인쇄에서 뺌 — 예전엔 인쇄한 항목 위아래에 다른 구역 제목만
  // 덩그러니 찍혔음(11/23 프로젝트 한눈에 보기 인쇄 확인 때 발견). 그 항목이 든 구역은 열려 있어야 내용이 DOM에 있음.
  function groupTitle(label: string) {
    return <span className={cx("text-base font-bold text-black", isolate && "print:hidden")}>{label}</span>;
  }
  function groupDefaultOpen(keys: string[]) {
    return Boolean(printSection && keys.includes(printSection));
  }
  function groupPrintClass(keys: string[]) {
    return popupOpen || (isolate && !keys.includes(printSection ?? "")) ? "print:hidden" : "";
  }

  // 프로젝트 한눈에 보기 엑셀 — 화면 표와 같은 칸 + 합계 줄(이익율은 소수 둘째 자리)
  const overviewRate = (rate: number | null) => (rate === null ? "" : Math.round(rate * 100) / 100);
  const overviewExportRows: (string | number)[][] = [
    ...overviewRows.map((r) => [
      r.code ?? "",
      r.name,
      r.review ? "검토중" : "",
      r.memberCount > 1 ? r.memberCount - 1 : "",
      r.quote,
      r.reviewQuote || "",
      r.agency,
      r.contract,
      r.purchase,
      r.profit,
      overviewRate(r.profitRate),
      r.profitPerDay ?? "",
      r.workDays.inhouse,
      r.workDays.trip,
      r.workDays.total,
      r.tripCount,
    ]),
    [
      "합계",
      `${overviewTotals.count}건`,
      overviewTotals.reviewCount ? `${overviewTotals.reviewCount}건` : "",
      "",
      overviewTotals.quote,
      "",
      overviewTotals.agency,
      overviewTotals.contract,
      overviewTotals.purchase,
      overviewTotals.profit,
      overviewRate(overviewTotals.profitRate),
      overviewTotals.profitPerDay ?? "",
      overviewTotals.workDays.inhouse,
      overviewTotals.workDays.trip,
      overviewTotals.workDays.total,
      overviewTotals.tripCount,
    ],
  ];

  // 프로젝트별 손익 엑셀용 행 — 화면 표(ProjectProfitTable)와 같은 컬럼 구성.
  const projectExportRows = byProject.map((p) => [
    p.name,
    p.progress_pct ?? 0,
    p.quoteAmount,
    p.sales,
    p.receivable ?? "",
    p.purchase,
    p.profit,
    p.quoteAmount > 0 ? Math.round((p.profit / p.quoteAmount) * 1000) / 10 : 0,
    p.workDays,
    p.profitPerDay ?? "",
  ]);

  const revenueExportRows = revenueVerificationRows.map((r) => [
    r.name,
    r.siteName ?? "-",
    r.status ?? "-",
    r.quoteAmount,
    r.contractAmount,
    r.ledgerSales,
    r.contractAmount - r.ledgerSales,
  ]);

  const vendorExportHeaders = includeVendorAgency
    ? ["거래처", "매입 건수", "매입 합계(부가세 포함)", "대행구매 건수", "대행구매액(부가세 제외)"]
    : ["거래처", "건수", "매입 합계"];
  const vendorExportRows: (string | number)[][] = includeVendorAgency
    ? (() => {
        const map = new Map<string, (string | number)[]>();
        for (const v of byVendor) map.set(v.name, [v.name, v.count, v.amount, 0, 0]);
        for (const a of agencyByVendor) {
          const row = map.get(a.name) ?? [a.name, 0, 0, 0, 0];
          row[3] = a.count;
          row[4] = a.amount;
          map.set(a.name, row);
        }
        return Array.from(map.values()).sort((x, y) => Number(y[2]) - Number(x[2]));
      })()
    : byVendor.map((v) => [v.name, v.count, v.amount]);

  // 매입 품목 검색 — 올해 매입 거래 전부를 품목명으로 찾아볼 수 있게(검색어는 화면에서 입력).
  const purchaseItemRows = transactions
    .filter((t) => t.type === "매입")
    .map((t) => {
      const client = one(t.clients) as { name: string } | null;
      const proj = one(t.projects) as { name: string } | null;
      const cat = one(t.expense_categories) as { name: string } | null;
      return {
        id: t.id,
        trans_date: t.trans_date,
        clientName: client?.name ?? t.client_name_raw ?? "-",
        projectName: proj?.name ?? "일반경비",
        categoryName: cat?.name ?? "미분류",
        itemName: t.item_name ?? "-",
        amount: t.purchase_amount + t.purchase_vat,
        editHref: `/reports?year=${selectedYear}${site ? `&site=${site}` : ""}&editTx=${t.id}`,
      };
    });
  const purchaseItemExportRows = purchaseItemRows.map((r) => [
    formatDate(r.trans_date),
    r.clientName,
    r.projectName,
    r.categoryName,
    r.itemName,
    r.amount,
  ]);

  const classificationExportRows = classificationPendingRows.map((r) => [
    formatDate(r.date),
    r.type,
    r.clientName,
    r.itemName,
    r.amount,
  ]);

  // 카테고리별 집계 엑셀용 — 화면 표(CategoryAggregateTable)와 같은 매입/대행구매 병합 로직.
  const categoryExportRows = (() => {
    const map = new Map<string, { name: string; count: number; amount: number; agencyCount: number; agencyAmount: number }>();
    for (const r of byCategory) map.set(r.name, { name: r.name, count: r.count, amount: r.amount, agencyCount: 0, agencyAmount: 0 });
    for (const a of agencyByCategory) {
      const existing = map.get(a.name);
      if (existing) {
        existing.agencyCount = a.count;
        existing.agencyAmount = a.amount;
      } else {
        map.set(a.name, { name: a.name, count: 0, amount: 0, agencyCount: a.count, agencyAmount: a.amount });
      }
    }
    return Array.from(map.values()).map((r) => [r.name, r.count, r.amount, r.agencyCount, r.agencyAmount]);
  })();

  const customerExportRows = byCustomer.map((v) => [v.name, v.count, v.amount]);

  const workLogExportRows = workLogSummary.map((r) => [r.siteName, r.title, r.days, r.dates.join(", ")]);

  const unassignedExportRows = unassignedRows.map((r) => [formatDate(r.date), r.siteName, r.title]);

  // 출장 현황 엑셀 — 화면의 프로젝트별 표(한 해 전체)와 같은 칸. 0은 공란(출장일지와 같게).
  const blankZero = (n: number) => (n > 0 ? n : "");
  const tripExportRows = tripProjectRows(tripOverview.docs).map((r) => [
    tripProjectLabel(r.doc),
    r.doc.siteName ?? "",
    r.doc.clientName ?? "",
    formatTripPeriod(r.totals),
    blankZero(r.totals.days),
    blankZero(r.inhouse),
    blankZero(r.totals.staff),
    blankZero(r.totals.helper),
    blankZero(r.totals.people),
    blankZero(r.totals.equipmentDays),
  ]);

  return (
    <div className="space-y-6">
      {isolate && <AutoPrint cleanupHref={reportUrl()} />}

      <div className={popupOpen || isolate ? "space-y-6 print:hidden" : "space-y-6"}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-bold text-slate-900">보고서</h1>
          <YearFilter basePath="/reports" years={years} selectedYear={selectedYear} />
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="grid grid-cols-1 gap-4 min-[480px]:grid-cols-2 xl:grid-cols-4">
            <div>
              <p className="text-sm text-slate-500">{selectedYear}년 총 매출액</p>
              <p className="mt-2 whitespace-nowrap tabular-nums text-xl font-bold sm:text-2xl text-slate-900">{formatWon(yearTotal.sales)}</p>
            </div>
            <div>
              <p className="text-sm text-slate-500">{selectedYear}년 총 매입액</p>
              <p className="mt-2 whitespace-nowrap tabular-nums text-xl font-bold sm:text-2xl text-slate-900">{formatWon(yearTotal.purchase)}</p>
            </div>
            <div>
              <p className="text-sm text-slate-500">{selectedYear}년 순손익</p>
              <p className="mt-2 whitespace-nowrap tabular-nums text-xl font-bold sm:text-2xl text-slate-900">
                {formatWon(yearTotal.sales - yearTotal.purchase)}
              </p>
            </div>
            <div>
              <p className="text-sm text-slate-500">예상 순이익율</p>
              <p className="mt-2 whitespace-nowrap tabular-nums text-xl font-bold sm:text-2xl text-red-600">
                {yearProfitEstimateRate === null ? "-" : `${yearProfitEstimateRate.toFixed(2)}%`}
              </p>
              <p className="mt-1 text-[11px] leading-tight text-slate-400">
                {selectedYear}년 예상 이익 ÷ 예상 매출(공급가액) — 계산서 발행일 기준(아직 안 끊은 계산서 예정분 포함), site 필터와 무관한
                연간 전체
                {yearFixedCost.annual.applied && " · 12월까지 고정지출 반영"}
                {carriedLoad.failed && " · 앞 해에서 넘어온 프로젝트 미반영(불러오기 실패)"}
              </p>
              {projectEstimateRate !== null && (
                <p className="mt-1 text-[11px] leading-tight text-slate-500">
                  프로젝트 기준(참고){" "}
                  <span className="whitespace-nowrap font-semibold tabular-nums text-slate-700">{projectEstimateRate.toFixed(2)}%</span> —{" "}
                  {selectedYear}년 귀속 프로젝트 이익 예상 ÷ 발주액 합계(검토중 제외)
                </p>
              )}
            </div>
          </div>
        </div>
      </div>

      <CollapsibleSection
        title="연간 결산 요약 — 전체 프로젝트 한눈에 보기 (A4 한 장)"
        className={hiddenClass("annualSummary")}
        defaultOpen={printSection === "annualSummary"}
        headerExtra={printLink("annualSummary")}
      >
        <AnnualSettlementSummary
          year={selectedYear}
          totalSales={yearTotal.sales}
          totalPurchase={yearTotal.purchase}
          projectCount={byProject.length}
          bySite={bySite}
          byVendor={byVendor}
          byCategory={byCategory}
        />
      </CollapsibleSection>

      <CollapsibleSection
        title={groupTitle("재무 개요")}
        bare
        className={groupPrintClass(["currentFunds", "quarterly", "monthly", "bySite"])}
        defaultOpen={groupDefaultOpen(["currentFunds", "quarterly", "monthly", "bySite"])}
      >
       <div className="space-y-6 mt-3">
        <div className={`rounded-2xl border border-slate-200 bg-white p-5 shadow-sm ${hiddenClass("currentFunds")}`}>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-semibold text-slate-900">현재 자금 내역</h2>
              <p className="text-xs text-slate-400">선택 연도와 무관하게 현재 시점 기준 — 은행 총 잔액 − 외상 매입 총액(VAT 포함)</p>
            </div>
            {sectionControls("currentFunds", {
              filename: "현재_자금_내역.xlsx",
              headers: ["은행 총 잔액", "외상 매입 총액", "실질 자금"],
              rows: [[bankTotalBalance, outstandingCreditPurchaseTotal, currentFunds]],
            })}
          </div>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <div>
              <p className="text-sm text-slate-500">은행 총 잔액</p>
              <p className={`mt-1 whitespace-nowrap tabular-nums text-xl font-bold sm:text-2xl ${bankTotalBalance < 0 ? "text-red-600" : "text-slate-900"}`}>
                {formatWon(bankTotalBalance)}
              </p>
            </div>
            <div>
              <p className="text-sm text-slate-500">외상 매입 총액 (VAT 포함, 미정산분)</p>
              <p className="mt-1 whitespace-nowrap tabular-nums text-xl font-bold sm:text-2xl text-slate-500">-{formatWon(outstandingCreditPurchaseTotal)}</p>
            </div>
            <div>
              <p className="text-sm text-slate-500">실질 자금</p>
              <p className={`mt-1 whitespace-nowrap tabular-nums text-xl font-bold sm:text-2xl ${currentFunds < 0 ? "text-red-600" : "text-slate-900"}`}>
                {formatWon(currentFunds)}
              </p>
            </div>
          </div>
        </div>

        <div className={`rounded-2xl border border-slate-200 bg-white p-5 shadow-sm ${hiddenClass("quarterly")}`}>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold text-slate-900">분기별 매입·매출·손익</h2>
            {sectionControls("quarterly", {
              filename: `분기별_매입매출손익_${selectedYear}.xlsx`,
              headers: ["분기", "매출", "매입", "손익"],
              rows: quarterly.map((q) => [q.label, q.sales, q.purchase, q.profit]),
            })}
          </div>
          <SortableSimpleTable
            rows={quarterly.map((q, i) => [
              { text: q.label, value: i },
              { text: formatWon(q.sales), value: q.sales },
              { text: formatWon(q.purchase), value: q.purchase },
              { text: formatWon(q.profit), value: q.profit },
            ])}
            headers={["분기", "매출", "매입", "손익"]}
          />
        </div>

        <CollapsibleSection
          title="월별 매입·매출·손익"
          className={hiddenClass("monthly")}
          defaultOpen={printSection === "monthly"}
          headerExtra={sectionControls("monthly", {
            filename: `월별_매입매출손익_${selectedYear}.xlsx`,
            headers: ["월", "매출", "매입", "손익"],
            rows: monthly.map((m) => [m.label, m.sales, m.purchase, m.profit]),
          })}
        >
          <SortableSimpleTable
            rows={monthly.map((m, i) => [
              { text: m.label, value: i },
              { text: formatWon(m.sales), value: m.sales },
              { text: formatWon(m.purchase), value: m.purchase },
              { text: formatWon(m.profit), value: m.profit },
            ])}
            headers={["월", "매출", "매입", "손익"]}
          />
        </CollapsibleSection>

        <CollapsibleSection
          title="현장별 손익 — 어느 현장에서 얼마를 벌고 썼는지 (클릭하면 현장 내역서)"
          className={hiddenClass("bySite")}
          defaultOpen={printSection === "bySite"}
          headerExtra={sectionControls("bySite", {
            filename: `현장별_손익_${selectedYear}.xlsx`,
            headers: ["현장", "매출", "매입", "손익"],
            rows: bySite.map((s) => [s.name, s.sales, s.purchase, s.profit]),
          })}
        >
          <SiteProfitTable rows={bySite} year={selectedYear} />
        </CollapsibleSection>
       </div>
      </CollapsibleSection>

      <CollapsibleSection
        title={groupTitle("프로젝트")}
        bare
        className={groupPrintClass(["projectOverview", "projects", "poStatus", "revenue", "projectSummary"])}
        // 발주서 거르기(?po=)가 있으면 구역도 펼침 — 거른 주소로 새로 열었을 때(새로고침·되돌아오기) 거른 표가 바로 보이게
        defaultOpen={groupDefaultOpen(["projectOverview", "projects", "poStatus", "revenue", "projectSummary"]) || poFilter !== "all"}
      >
       <div className="space-y-6 mt-3">

        <CollapsibleSection
          className={hiddenClass("projectOverview")}
          title="프로젝트 한눈에 보기 — 전체 요약과 프로젝트별 손익·근무"
          defaultOpen
          headerExtra={sectionControls(
            "projectOverview",
            {
              filename: `프로젝트_한눈에_보기_${selectedYear}.xlsx`,
              headers: [
                "프로젝트번호",
                "프로젝트",
                "검토중",
                "합친 하위",
                "발주액",
                "검토중이라 뺀 발주액",
                "대행구매",
                "수주액(발주액-대행구매)",
                "매입(공급가액)",
                "이익금",
                "이익율(%)",
                "근무일당 이익금",
                "근무일(사내)",
                "근무일(출장)",
                "근무일(총)",
                "출장 횟수",
              ],
              rows: overviewExportRows,
            },
            projectSiteOptions.length > 0 ? (
              <ReportProjectSiteFilter year={selectedYear} siteOptions={projectSiteOptions} selectedSite={site} />
            ) : undefined
          )}
        >
          <ProjectOverview
            rows={overviewRows}
            totals={overviewTotals}
            year={selectedYear}
            site={site}
            siteLabel={overviewSiteLabel}
          />
        </CollapsibleSection>

        <CollapsibleSection
          className={hiddenClass("projects")}
          title="프로젝트별 손익 (클릭하면 발주금 대비 상세 손익)"
          defaultOpen={printSection === "projects"}
          headerExtra={sectionControls(
            "projects",
            {
              filename: `프로젝트별_손익_${selectedYear}.xlsx`,
              headers: ["프로젝트", "진행률", "발주액", "매출(VAT제외)", "남은 금액", "매입(VAT제외)", "이익금", "이익율", "근무일수", "근무일당 이익금"],
              rows: projectExportRows,
            },
            <>
              <span className="text-xs text-slate-500">
                {selectedYear}년 총 {projectSummary.count}건{projectSummary.reviewCount > 0 && ` (검토중 ${projectSummary.reviewCount}건은 발주액 제외·매입 반영)`} · 매출(VAT제외) {formatWon(projectSummary.sales)} · 매입(VAT제외){" "}
                {formatWon(projectSummary.purchase)} · 남은 금액 {formatWon(projectSummary.receivable)} · 이익금 {formatWon(projectSummary.profit)} · 이익율{" "}
                {projectSummary.profitRate === null ? "-" : `${projectSummary.profitRate.toFixed(2)}%`}
              </span>
              {projectSiteOptions.length > 0 && (
                <ReportProjectSiteFilter year={selectedYear} siteOptions={projectSiteOptions} selectedSite={site} />
              )}
              {byProject.length > 0 && (
                <ReportProjectPicker
                  year={selectedYear}
                  site={site}
                  // 귀속(parent_project_id가 있는) 프로젝트는 목록에서 빼고 항상 어미 프로젝트만
                  // 고를 수 있게 함 — 어미 프로젝트를 고르면 ProjectProfitReport가 귀속 하위까지
                  // 알아서 합쳐서 보여줌(하위 프로젝트를 단독으로 열면 그 하위 몫만 나와 불완전함).
                  projects={[...byProject]
                    .filter((p) => !p.parent_project_id)
                    .sort((a, b) => a.name.localeCompare(b.name, "ko"))}
                />
              )}
            </>
          )}
        >
          <p className="mb-3 hidden text-xs text-slate-500 print:block">
            {selectedYear}년 총 {projectSummary.count}건{projectSummary.reviewCount > 0 && ` (검토중 ${projectSummary.reviewCount}건은 발주액 제외·매입 반영)`} · 매출(VAT제외) {formatWon(projectSummary.sales)} · 매입(VAT제외){" "}
            {formatWon(projectSummary.purchase)} · 남은 금액 {formatWon(projectSummary.receivable)} · 이익금 {formatWon(projectSummary.profit)} · 이익율{" "}
            {projectSummary.profitRate === null ? "-" : `${projectSummary.profitRate.toFixed(2)}%`}
          </p>

          <ProjectProfitTable rows={byProject} year={selectedYear} site={site} />
      </CollapsibleSection>

        {poReady && (
          <CollapsibleSection
            className={hiddenClass("poStatus")}
            title="발주서 발급 현황 — 프로젝트마다 발주서 발급·미발급"
            defaultOpen={printSection === "poStatus" || poFilter !== "all"}
            headerExtra={sectionControls(
              "poStatus",
              {
                filename: `발주서_발급_현황_${selectedYear}${poFilter === "issued" ? "_발급" : poFilter === "not" ? "_미발급" : ""}.xlsx`,
                headers: ["프로젝트번호", "프로젝트", "현장", "상태", "발주서일자", "발주액", "진행률(%)", "발주서"],
                rows: poRowsShown.map((r) => [
                  r.code ?? "",
                  r.child ? `${r.name} (귀속)` : r.name,
                  r.siteName,
                  projectStatusLabel(r.status),
                  r.orderDate ?? "",
                  r.quote,
                  r.progress,
                  poIssuedLabel(r.issued),
                ]),
              },
              <>
                <ReportPoFilter year={selectedYear} site={site} value={poFilter} />
                {projectSiteOptions.length > 0 && (
                  <ReportProjectSiteFilter year={selectedYear} siteOptions={projectSiteOptions} selectedSite={site} />
                )}
              </>
            )}
          >
            <ProjectPoReport
              rows={poRowsShown}
              summary={poSummaryAll}
              filter={poFilter}
              year={selectedYear}
              site={site}
              siteLabel={overviewSiteLabel}
              canEdit={canBulkEdit}
            />
          </CollapsibleSection>
        )}

      <CollapsibleSection
        title="매출 검증 — 수주액 vs 실제 매출 원장"
        className={hiddenClass("revenue")}
        defaultOpen={printSection === "revenue"}
        headerExtra={sectionControls("revenue", {
          filename: `매출검증_${selectedYear}.xlsx`,
          headers: ["프로젝트명", "현장", "상태", "발주액", "수주액(실수령액)", "실제 매출 원장", "차이"],
          rows: revenueExportRows,
        })}
      >
        <RevenueVerificationTable rows={revenueVerificationRows} />
        </CollapsibleSection>

        <CollapsibleSection
          title="프로젝트 요약"
          className={hiddenClass("projectSummary")}
          defaultOpen={printSection === "projectSummary"}
          headerExtra={sectionControls("projectSummary", {
            filename: `프로젝트_요약_${selectedYear}.xlsx`,
            headers: [
              "프로젝트번호",
              "프로젝트명",
              "현장",
              "상태",
              "작업일수(사내)",
              "작업일수(출장)",
              "작업일수(총)",
              "출장 투입 인원(사내)",
              "출장 투입 인원(조공)",
              "출장 투입 인원(총)",
              "발주액",
              "대행구매액",
              "매입 공급가액",
              "매입 부가세",
              "매입합계",
              "수주예상액",
              "남은 금액",
              "이익금",
              "이익율(%)",
              "메모",
            ],
            rows: projectSummaryExportRows,
          })}
        >
          <ProjectSummaryReport rows={projectSummaryRows} />
        </CollapsibleSection>
       </div>
      </CollapsibleSection>

      <CollapsibleSection
        title={groupTitle("거래처·카테고리 집계")}
        bare
        className={groupPrintClass(["vendors", "fixedExpense", "purchaseItems", "classification", "categories", "customers"])}
        defaultOpen={groupDefaultOpen(["vendors", "fixedExpense", "purchaseItems", "classification", "categories", "customers"])}
      >
       <div className="space-y-6 mt-3">
        <CollapsibleSection
          title="매입처별 집계 — 어느 업체에서 얼마를 매입했는지"
          className={hiddenClass("vendors")}
          defaultOpen={printSection === "vendors"}
          headerExtra={sectionControls(
            "vendors",
            { filename: `매입처별_집계_${selectedYear}.xlsx`, headers: vendorExportHeaders, rows: vendorExportRows },
            <VendorAgencyToggle checked={includeVendorAgency} />
          )}
        >
          <VendorAggregateTable
            rows={byVendor}
            agencyRows={agencyByVendor}
            year={selectedYear}
            vendorAgency={includeVendorAgency}
          />
        </CollapsibleSection>

        <CollapsibleSection
          title="고정지출 — 지정한 거래처·카테고리의 달 평균(최근 12개월)"
          className={hiddenClass("fixedExpense")}
          defaultOpen={printSection === "fixedExpense"}
          headerExtra={sectionControls("fixedExpense", {
            filename: `고정지출_${fixedExpense.report.window.months[0]}_${fixedExpense.report.window.months[11]}.xlsx`,
            headers: fixedExportHeaders,
            rows: fixedExportRows,
          })}
        >
          <FixedExpensePanel
            report={fixedExpense.report}
            clientReady={fixedExpense.clientReady}
            categoryReady={fixedExpense.categoryReady}
            canEdit={canEditFixedExpense}
          />
        </CollapsibleSection>

        <CollapsibleSection
          title="매입 품목 검색 — 품목명으로 올해 매입 내역 찾기"
          className={hiddenClass("purchaseItems")}
          defaultOpen={printSection === "purchaseItems"}
          headerExtra={sectionControls("purchaseItems", {
            filename: `매입_품목_${selectedYear}.xlsx`,
            headers: ["날짜", "거래처", "프로젝트", "카테고리", "품목", "금액"],
            rows: purchaseItemExportRows,
          })}
        >
          <PurchaseItemSearchTable rows={purchaseItemRows} canEdit={canBulkEdit} />
        </CollapsibleSection>

        <CollapsibleSection
          title={`프로젝트 분류 대기 중 — ${classificationPendingRows.length}건`}
          className={hiddenClass("classification")}
          defaultOpen={printSection === "classification"}
          headerExtra={sectionControls("classification", {
            filename: `프로젝트_분류_대기중_${selectedYear}.xlsx`,
            headers: ["날짜", "구분", "거래처", "품목", "금액"],
            rows: classificationExportRows,
          })}
        >
          <ClassificationPendingTable rows={classificationPendingRows} canEdit={canBulkEdit} />
        </CollapsibleSection>

        <CollapsibleSection
          title="카테고리별 집계 — 어느 카테고리에 얼마를 매입했는지"
          className={hiddenClass("categories")}
          defaultOpen={printSection === "categories"}
          headerExtra={sectionControls("categories", {
            filename: `카테고리별_집계_${selectedYear}.xlsx`,
            headers: ["카테고리", "매입 건수", "매입 합계", "대행구매 건수", "대행구매액 (프로젝트)"],
            rows: categoryExportRows,
          })}
        >
          <CategoryAggregateTable rows={byCategory} agencyRows={agencyByCategory} year={selectedYear} />
        </CollapsibleSection>

        <CollapsibleSection
          title="매출처별 집계"
          className={hiddenClass("customers")}
          defaultOpen={printSection === "customers"}
          headerExtra={sectionControls("customers", {
            filename: `매출처별_집계_${selectedYear}.xlsx`,
            headers: ["거래처", "건수", "매출 합계"],
            rows: customerExportRows,
          })}
        >
          <SortableSimpleTable
            rows={byCustomer.map((v) => [
              { text: v.name, value: v.name, href: customerHref(v.name) },
              { text: `${v.count}건`, value: v.count },
              { text: formatWon(v.amount), value: v.amount },
            ])}
            headers={["거래처", "건수", "매출 합계"]}
            empty="매출 거래가 없습니다."
          />
        </CollapsibleSection>
       </div>
      </CollapsibleSection>

      <CollapsibleSection
        title={groupTitle("작업일지·출장")}
        bare
        className={groupPrintClass(["trips", "worklog", "unassigned"])}
        defaultOpen={groupDefaultOpen(["trips", "worklog", "unassigned"])}
      >
       <div className="space-y-6 mt-3">

        <CollapsibleSection
          className={hiddenClass("trips")}
          title={`출장 현황 — ${selectedYear}년 출장 일수·투입 인원을 월별·프로젝트별로`}
          defaultOpen={printSection === "trips"}
          headerExtra={sectionControls("trips", {
            filename: `출장_현황_${selectedYear}.xlsx`,
            headers: ["프로젝트", "현장", "원청사", "기간", "출장 일수", "내근 일수", "사내", "조공", "총 투입 인원", "장비 투입 일수"],
            rows: tripExportRows,
          })}
        >
          {tripOverview.tableMissing ? (
            <p className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
              출장일지 표가 아직 없습니다 — Supabase SQL Editor에서 <code>090_trip_log_days.sql</code>을 실행하면 작업일지
              팝업에서 &lsquo;출장&rsquo;을 체크한 날이 여기에 모입니다.
            </p>
          ) : (
            <TripOverviewReport docs={tripOverview.docs} year={selectedYear} tripExpense={tripExpense} />
          )}
        </CollapsibleSection>

        <CollapsibleSection
        className={hiddenClass("worklog")}
        title={`작업일지 집계 — ${selectedYear}년 ${wlMonthRange.label} 동안 같은 작업을 몇 일 했는지`}
        defaultOpen={printSection === "worklog"}
        headerExtra={sectionControls(
          "worklog",
          { filename: `작업일지_집계_${selectedYear}.xlsx`, headers: ["현장", "내용", "일수", "날짜"], rows: workLogExportRows },
          <>
            <span className="text-xs text-slate-500">총 {workLogTotalDays}일</span>
            {wlSites && wlSites.length > 0 && (
              <WorkLogSiteFilter siteOptions={wlSites.map((s) => ({ value: s.id, label: s.name }))} selectedSite={wlSite} />
            )}
            <WorkLogMonthRangeFilter value={wlMonths ?? "1-12"} />
          </>
        )}
      >
        <p className="mb-2 hidden text-xs text-slate-500 print:block">총 {workLogTotalDays}일</p>
        <WorkLogSummaryTable
          rows={workLogSummary}
          emptyMessage="이 기간에 현장이 지정된 작업일지가 없습니다."
          year={selectedYear}
          initialChecked={(wlChecks ?? []).map((c) => c.group_key)}
        />
      </CollapsibleSection>

      <CollapsibleSection
        className={hiddenClass("unassigned")}
        title="작업일지 - 프로젝트 미선정 (현장은 골랐지만 프로젝트 연결 안 된 항목)"
        defaultOpen={printSection === "unassigned"}
        headerExtra={sectionControls(
          "unassigned",
          { filename: `작업일지_미선정_${selectedYear}.xlsx`, headers: ["날짜", "현장", "제목"], rows: unassignedExportRows },
          <>
            <span className="text-xs text-slate-500">총 {unassignedDayCount}일</span>
            <UnassignedWorkLogMonthFilter value={unassignedMonth} />
          </>
        )}
      >
        <UnassignedWorkLogTable rows={unassignedRows} emptyMessage="이 기간에 미선정 항목이 없습니다." />
        </CollapsibleSection>
       </div>
      </CollapsibleSection>

      {project && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-brand-ink/50 p-4 py-10 print:static print:bg-transparent print:p-0">
          <div className="w-full max-w-3xl rounded-2xl bg-white p-6 shadow-xl print:max-w-none print:rounded-none print:shadow-none">
            <ProjectProfitReport
              projectId={project}
              closeHref={`/reports?year=${selectedYear}${site ? `&site=${site}` : ""}${poFilter !== "all" ? `&po=${poFilter}` : ""}`}
            />
          </div>
        </div>
      )}

      {vendor && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-brand-ink/50 p-4 py-10 print:static print:bg-transparent print:p-0">
          <div className="w-full max-w-3xl rounded-2xl bg-white p-6 shadow-xl print:max-w-none print:rounded-none print:shadow-none">
            <VendorDetailReport
              vendorName={vendor}
              year={selectedYear}
              rows={vendorAllRows}
              closeHref={`/reports?year=${selectedYear}${includeVendorAgency ? "&vendorAgency=1" : ""}`}
              canEdit={canBulkEdit}
            />
          </div>
        </div>
      )}

      {customer && !vendor && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-brand-ink/50 p-4 py-10 print:static print:bg-transparent print:p-0">
          <div className="w-full max-w-3xl rounded-2xl bg-white p-6 shadow-xl print:max-w-none print:rounded-none print:shadow-none">
            <VendorDetailReport
              side="매출"
              vendorName={customer}
              year={selectedYear}
              rows={customerRows}
              closeHref={customerCloseHref}
              canEdit={canBulkEdit}
            />
          </div>
        </div>
      )}

      {categoryNames.length > 0 && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-brand-ink/50 p-4 py-10 print:static print:bg-transparent print:p-0">
          <div className="w-full max-w-3xl rounded-2xl bg-white p-6 shadow-xl print:max-w-none print:rounded-none print:shadow-none">
            <CategoryDetailReport
              categoryNames={categoryNames}
              year={selectedYear}
              purchaseRows={categoryPurchaseRows}
              agencyRows={categoryAgencyRows}
              categories={expenseCategories ?? []}
              clientNames={clientNames}
              closeHref={`/reports?year=${selectedYear}${site ? `&site=${site}` : ""}`}
              canEdit={canBulkEdit}
            />
          </div>
        </div>
      )}

      {siteReport && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-brand-ink/50 p-4 py-10 print:static print:bg-transparent print:p-0">
          <div className="w-full max-w-3xl rounded-2xl bg-white p-6 shadow-xl print:max-w-none print:rounded-none print:shadow-none">
            <SiteProfitReport
              siteName={siteReport}
              year={selectedYear}
              rows={siteDetailRows}
              closeHref={`/reports?year=${selectedYear}`}
              canEdit={canBulkEdit}
            />
          </div>
        </div>
      )}

      <TransactionEditPopup
        editTx={editTx}
        redirectTo={
          categoryNames.length
            ? categoryReportHref(selectedYear, categoryNames)
            : siteReport
              ? `/reports?year=${selectedYear}&siteReport=${encodeURIComponent(siteReport)}`
              : customer && !vendor
                ? customerHref(customer)
                : `/reports?year=${selectedYear}${includeVendorAgency ? "&vendorAgency=1" : ""}&vendor=${encodeURIComponent(vendor ?? "")}`
        }
      />
    </div>
  );
}
