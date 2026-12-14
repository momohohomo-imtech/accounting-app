import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { one } from "@/lib/relations";
import { PageTabs } from "@/components/PageTabs";
import { CreditSection } from "@/components/sections/CreditSection";
import { ClientsSection } from "@/components/sections/ClientsSection";
import { PaymentMethodsSection } from "@/components/sections/PaymentMethodsSection";
import { ExpenseCategoriesSection } from "@/components/sections/ExpenseCategoriesSection";
import { RecurringExpensesSection } from "@/components/sections/RecurringExpensesSection";
import { recurringTableReady } from "@/lib/recurringExpensePost";
import { YearMonthFilter } from "@/components/YearMonthFilter";
import { TransactionTable } from "@/components/TransactionTable";
import { TransactionColumnToggles } from "@/components/TransactionColumnToggles";
import { TransactionExportButtons } from "@/components/TransactionExportButtons";
import { ProjectTreeFilter } from "@/components/ProjectTreeFilter";
import { CollapsibleSection } from "@/components/CollapsibleSection";
import { PaymentMethodFilter } from "@/components/PaymentMethodFilter";
import { TransactionBulkImport } from "@/components/TransactionBulkImport";
import { TransactionEditPopup } from "@/components/TransactionEditPopup";
import { PageMemo } from "@/components/PageMemo";
import { TransactionWatchPanel } from "@/components/TransactionWatchPanel";
import { loadTransactionWatch } from "@/lib/transactionWatchLoad";
import { buildWatchEntries } from "@/lib/transactionWatch";
import { updateTransactionsPageMemo } from "@/lib/actions/transactionsPageMemo";
import { Card } from "@/components/ui/Card";
import { Pill } from "@/components/ui/Pill";
import { LinkButton } from "@/components/ui/Button";
import { formatWon } from "@/lib/format";
import { monthRange } from "@/lib/dateRange";
import { isLedgerVisible } from "@/lib/credit";
import type { CreditPayment, Transaction } from "@/lib/types";
import { fetchAllRows, fetchAllData, fetchAllRowsIn } from "@/lib/supabaseFetchAll";
import { groupLedgerRows, hasPaymentGroupColumn } from "@/lib/paymentGroup";
import { applyLedgerSearch } from "@/lib/ledgerSearch";
import { LedgerSearchBox } from "@/components/LedgerSearchBox";
import { LedgerCheckSection } from "@/components/sections/LedgerCheckSection";
import { getCurrentRole } from "@/lib/currentRole";
import { isYearLocked, loadLockedYears, type LockedYear } from "@/lib/yearLock";
import { nowKst } from "@/lib/kstDate";
import { taxInvoiceHalfSummary, type HalfInvoiceTotals, type TaxInvoiceHalfSummary, type TaxInvoiceRow } from "@/lib/taxInvoiceSummary";
import { tripExpenseReady } from "@/lib/tripExpenseLoad";
import {
  applyTripFilter,
  applyTripRun,
  parseTripFilter,
  parseTripRun,
  tripDateSet,
  tripRunCounts,
  tripRunKey,
  tripRunLabel,
  tripRuns,
  type TripDayLite,
  type TripFilter,
} from "@/lib/tripExpense";

const TABS = [
  { key: "list", label: "매입매출" },
  { key: "credit", label: "외상관리" },
  // 고정지출 자동 등록(108 SQL) — 표가 없으면(실행 전) 탭을 숨김
  { key: "fixed", label: "고정지출" },
  { key: "clients", label: "거래처" },
  { key: "payment-methods", label: "결제수단" },
  { key: "expense-categories", label: "지출카테고리" },
  { key: "check", label: "장부 점검" },
];

const FLOOR_YEAR = 2026;

export default async function TransactionsPage({
  searchParams,
}: {
  searchParams: Promise<{
    tab?: string;
    year?: string;
    month?: string;
    type?: string;
    project_id?: string;
    payment_method_id?: string;
    editTx?: string;
    showProject?: string;
    showCategory?: string;
    showItem?: string;
    showMemo?: string;
    q?: string;
    // 출장일만 보기(days)·출장비만(fee)과 고른 출장 묶음(12/13 — lib/tripExpense.ts)
    trip?: string;
    tripRun?: string;
  }>;
}) {
  const { tab, year, month, type, project_id, payment_method_id, editTx, showProject, showCategory, showItem, showMemo, q } =
    await searchParams;
  const sp = await searchParams;
  // 세무사 계정은 매입매출장(매입매출 목록)만 — 다른 탭·등록·수정 없이 읽기만(사용자 요청 10/28, 미들웨어에서도 막음).
  const ledgerOnly = (await getCurrentRole()) === "tax_agent";
  const active = ledgerOnly ? "list" : (tab ?? "list");

  const redirectTo = (() => {
    if (active === "check" && year) return `/transactions?tab=check&year=${year}`;
    if (active !== "list") return `/transactions?tab=${active}`;
    const p = new URLSearchParams();
    if (year) p.set("year", year);
    if (month) p.set("month", month);
    if (type) p.set("type", type);
    if (project_id) p.set("project_id", project_id);
    if (payment_method_id) p.set("payment_method_id", payment_method_id);
    if (q?.trim()) p.set("q", q.trim());
    if (!ledgerOnly && parseTripFilter(sp.trip)) p.set("trip", parseTripFilter(sp.trip));
    if (!ledgerOnly && parseTripFilter(sp.trip) === "days" && parseTripRun(sp.tripRun)) p.set("tripRun", sp.tripRun!);
    const qs = p.toString();
    return qs ? `/transactions?${qs}` : "/transactions";
  })();

  // 상단: 고른 기간·필터의 총 매입액·총 매출액 + 그 아래 줄에 그 해 상반기·하반기 세금계산서 발행(11/26 사용자 요청 — 필터와 상관없이 그 해 전체)
  const invoiceYear = year ? Number(year) : nowKst().year;
  const [totals, invoiceHalves] =
    active === "list"
      ? await Promise.all([
          fetchTransactionTotals({
            year,
            month,
            type,
            project_id,
            payment_method_id,
            q,
            trip: ledgerOnly ? "" : sp.trip,
            tripRun: ledgerOnly ? "" : sp.tripRun,
          }),
          fetchTaxInvoiceHalves(invoiceYear),
        ])
      : [null, null];
  const tabs = ledgerOnly || (await recurringTableReady(await createClient())) ? TABS : TABS.filter((t) => t.key !== "fixed");

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 space-y-1">
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
          <h1 className="text-2xl font-bold text-slate-900">{ledgerOnly ? "매입매출" : "매입매출·외상"}</h1>
          {totals && (
            <div className="flex flex-wrap items-baseline gap-x-3 text-sm text-slate-500">
              <span>
                총 매입액{" "}
                <span className="tabular-nums font-semibold text-slate-900">{formatWon(totals.purchase)}</span>
              </span>
              <span>
                총 매출액{" "}
                <span className="tabular-nums font-semibold text-slate-900">{formatWon(totals.sales)}</span>
              </span>
            </div>
          )}
        </div>
        {invoiceHalves && <TaxInvoiceHalves year={invoiceYear} summary={invoiceHalves} />}
        </div>
        {active === "list" && !ledgerOnly && <LinkButton href="/transactions/new">+ 거래 등록</LinkButton>}
      </div>

      {!ledgerOnly && <PageTabs basePath="/transactions" tabs={tabs} active={active} />}

      {active === "credit" && <CreditSection />}
      {active === "fixed" && <RecurringExpensesSection />}
      {active === "clients" && <ClientsSection />}
      {active === "payment-methods" && <PaymentMethodsSection />}
      {active === "expense-categories" && <ExpenseCategoriesSection />}
      {active === "check" && <LedgerCheckTab year={year} />}
      {active === "list" && (
        <TransactionListSection
          year={year}
          month={month}
          type={type}
          project_id={project_id}
          payment_method_id={payment_method_id}
          q={q}
          showProject={showProject}
          showCategory={showCategory}
          showItem={showItem}
          showMemo={showMemo}
          readOnly={ledgerOnly}
          trip={ledgerOnly ? "" : sp.trip}
          tripRun={ledgerOnly ? "" : sp.tripRun}
        />
      )}

      {!ledgerOnly && <TransactionEditPopup editTx={editTx} redirectTo={redirectTo} />}
    </div>
  );
}

// 장부 점검 탭 — 연도는 2026(앱 시작)부터 올해(또는 고른 해)까지.
function LedgerCheckTab({ year }: { year?: string }) {
  const currentYear = nowKst().year;
  const selectedYear = year ? Number(year) : currentYear;
  const topYear = Math.max(currentYear, selectedYear);
  const years = Array.from({ length: topYear - FLOOR_YEAR + 1 }, (_, i) => topYear - i);
  return <LedgerCheckSection year={selectedYear} years={years} />;
}

// 086 SQL 실행 전이라 표가 없어도 에러 없이 빈 메모로 보이게 data만 쓴다.
async function loadPageMemo() {
  const supabase = await createClient();
  const { data } = await supabase.from("transactions_page_memo").select("content").maybeSingle();
  return data;
}

// 상단 합계와 아래 목록이 같은 조건의 거래를 쓰므로, 한 요청 안에서는 한 번만 조회해서 나눠 쓴다
// (React cache — 같은 인자면 같은 결과를 재사용). 외상 미완납 건은 장부에서 제외한 결과.
const loadLedgerTransactions = cache(
  async (start: string, end: string, type: string, projectId: string, paymentMethodId: string) => {
    const supabase = await createClient();
    const rawTransactions = await fetchAllRows<Transaction>((from, to) => {
      let q = supabase
        .from("transactions")
        .select("*, clients(name), projects(name), payment_methods(*), expense_categories(*)")
        .gte("trans_date", start)
        .lte("trans_date", end)
        // 같은 날짜 안은 나중에 등록한 것이 위(lib/entryOrder.ts — 화면 표·엑셀 순서)
        .order("trans_date", { ascending: false })
        .order("created_at", { ascending: false })
        .order("id", { ascending: true })
        .range(from, to);
      if (type) q = q.eq("type", type);
      if (projectId) q = q.eq("project_id", projectId);
      if (paymentMethodId) q = q.eq("payment_method_id", paymentMethodId);
      return q;
    });
    // 한 해 전체를 보면 외상이 수백 건일 수 있어 요청 주소가 너무 길어지지 않게 나눠 조회(fetchAllRowsIn).
    const creditIds = rawTransactions.filter((t) => t.payment_type === "credit").map((t) => t.id);
    const relevantPayments = creditIds.length
      ? await fetchAllRowsIn<CreditPayment>(creditIds, (ids, from, to) =>
          supabase
            .from("credit_payments")
            .select("*")
            .in("transaction_id", ids)
            .order("id", { ascending: true })
            .range(from, to)
        )
      : [];
    // 외상 정산일(거래마다 마지막 정산 이력) — 매입장의 외상 정산 묶음 줄에 "MM-DD 정산"으로 보여 줌.
    const paidDateById: Record<string, string> = {};
    for (const p of relevantPayments) {
      if (!paidDateById[p.transaction_id] || p.paid_date > paidDateById[p.transaction_id]) {
        paidDateById[p.transaction_id] = p.paid_date;
      }
    }
    return { rows: rawTransactions.filter((t) => isLedgerVisible(t, relevantPayments)), paidDateById };
  }
);

// 출장 간 날짜(작업일지에서 출장을 체크한 날 — 출장일지 trip_log_days, 090 SQL) — 매입매출장 "출장일만 보기"(12/13). 표가 없으면 missing.
const loadLedgerTripDays = cache(async (start: string, end: string): Promise<{ days: TripDayLite[]; missing: boolean }> => {
  const supabase = await createClient();
  try {
    const rows = await fetchAllRows<{ work_date: string; staff_count: number; helper_count: number; projects: unknown }>((from, to) =>
      supabase
        .from("trip_log_days")
        .select("id, work_date, staff_count, helper_count, projects(name)")
        .gte("work_date", start)
        .lte("work_date", end)
        .order("work_date", { ascending: true })
        .order("id", { ascending: true })
        .range(from, to)
    );
    return {
      days: rows.map((r) => ({
        work_date: r.work_date,
        staff_count: r.staff_count,
        helper_count: r.helper_count,
        projectName: (one(r.projects as { name: string } | { name: string }[] | null) as { name: string } | undefined)?.name ?? null,
      })),
      missing: false,
    };
  } catch {
    return { days: [], missing: true };
  }
});

// 출장 거르기(12/13) — days: 출장 간 날 거래 전부(+ 고른 출장 묶음), fee: 출장비 체크한 거래
async function applyLedgerTrip<T extends Transaction>(rows: T[], filter: TripFilter, tripRun: string | undefined, start: string, end: string) {
  if (!filter) return rows;
  const { days } = filter === "days" ? await loadLedgerTripDays(start, end) : { days: [] };
  const filtered = applyTripFilter(rows, filter, tripDateSet(days));
  return filter === "days" ? applyTripRun(filtered, parseTripRun(tripRun)) : filtered;
}

// 그 해 세금계산서 발행 거래(외상 미정산 포함 — 부가세와 같은 세금계산서 기준, lib/taxInvoiceSummary.ts)
async function fetchTaxInvoiceHalves(year: number): Promise<TaxInvoiceHalfSummary> {
  const supabase = await createClient();
  const rows = await fetchAllRows<TaxInvoiceRow>((from, to) =>
    supabase
      .from("transactions")
      .select("id, type, trans_date, tax_invoice_issued, payment_group_id, sales_amount, sales_vat, purchase_amount, purchase_vat")
      .eq("tax_invoice_issued", true)
      .gte("trans_date", `${year}-01-01`)
      .lte("trans_date", `${year}-12-31`)
      .order("id", { ascending: true })
      .range(from, to)
  );
  return taxInvoiceHalfSummary(rows);
}

function InvoicePart({ label, totals }: { label: string; totals: { count: number; amount: number } }) {
  return (
    <span className="whitespace-nowrap">
      {label} <span className="tabular-nums font-semibold text-slate-800">{totals.count}건</span>{" "}
      <span className="tabular-nums font-semibold text-slate-800">{formatWon(totals.amount)}</span>
    </span>
  );
}

function InvoiceHalf({ label, half }: { label: string; half: HalfInvoiceTotals }) {
  return (
    <span className="flex flex-wrap items-baseline gap-x-2">
      <span className="font-medium text-slate-600">{label}</span>
      <InvoicePart label="매입" totals={half.purchase} />
      <span className="text-slate-300">·</span>
      <InvoicePart label="매출" totals={half.sales} />
    </span>
  );
}

// 총 매입액·총 매출액 아래 줄 — 그 해 상반기·하반기 세금계산서 발행 매입·매출(건수·합계). 휴대폰에선 반기마다 한 줄.
function TaxInvoiceHalves({ year, summary }: { year: number; summary: TaxInvoiceHalfSummary }) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 text-xs text-slate-500 sm:text-sm">
      <span className="font-medium text-slate-600" title="세금계산서 발행으로 체크한 거래 — 거래일 기준, 외상 미정산 포함, 금액은 부가세 포함">
        {year}년 세금계산서 발행 <span className="font-normal text-slate-400">(외상 미정산 포함)</span>
      </span>
      <InvoiceHalf label="상반기" half={summary.h1} />
      <InvoiceHalf label="하반기" half={summary.h2} />
    </div>
  );
}

async function fetchTransactionTotals({
  year,
  month,
  type,
  project_id,
  payment_method_id,
  q,
  trip,
  tripRun,
}: {
  year?: string;
  month?: string;
  type?: string;
  project_id?: string;
  payment_method_id?: string;
  q?: string;
  trip?: string;
  tripRun?: string;
}) {
  const { year: currentYear, month: currentMonth } = nowKst();
  const selectedYear = year ? Number(year) : currentYear;
  const selectedMonth = month ?? "current";
  const { start, end } = monthRange(selectedYear, selectedMonth, currentMonth);
  const { rows } = await loadLedgerTransactions(start, end, type ?? "", project_id ?? "", payment_method_id ?? "");
  // 글자 검색(?q=)·출장 거르기(?trip=)를 했으면 상단 합계도 그 거래만(목록과 같게, lib/ledgerSearch.ts·lib/tripExpense.ts)
  const visible = await applyLedgerTrip(applyLedgerSearch(rows, q), parseTripFilter(trip), tripRun, start, end);

  return {
    purchase: visible.reduce((s, t) => s + t.purchase_amount + t.purchase_vat, 0),
    sales: visible.reduce((s, t) => s + t.sales_amount + t.sales_vat, 0),
  };
}

async function TransactionListSection({
  year,
  month,
  type,
  project_id,
  payment_method_id,
  q,
  showProject,
  showCategory,
  showItem,
  showMemo,
  readOnly = false,
  trip,
  tripRun,
}: {
  year?: string;
  month?: string;
  type?: string;
  project_id?: string;
  payment_method_id?: string;
  q?: string;
  showProject?: string;
  showCategory?: string;
  showItem?: string;
  showMemo?: string;
  // 세무사 계정 — 장부만(메모·엑셀 일괄 등록·체크·수정·삭제 없이).
  readOnly?: boolean;
  trip?: string;
  tripRun?: string;
}) {
  const columnVisibility = {
    showProject: showProject !== "0",
    showCategory: showCategory !== "0",
    showItem: showItem !== "0",
    // 메모 앞 6글자(사용자 요청 11/1) — 다른 칸처럼 기본은 보이고 체크를 끄면 숨김.
    showMemo: showMemo !== "0",
  };
  const supabase = await createClient();
  const { year: currentYear, month: currentMonth } = nowKst();
  const selectedYear = year ? Number(year) : currentYear;
  const selectedMonth = month ?? "current";

  const { start, end } = monthRange(selectedYear, selectedMonth, currentMonth);

  const [
    { rows: periodTransactions, paidDateById },
    { data: projectTree },
    { data: latestTx },
    { data: importClients },
    { data: importProjects },
    { data: importPaymentMethods },
    { data: importExpenseCategories },
    pageMemo,
    locks,
    watch,
    role,
  ] = await Promise.all([
    loadLedgerTransactions(start, end, type ?? "", project_id ?? "", payment_method_id ?? ""),
    fetchAllData((from, to) =>
      supabase
        .from("projects")
        .select("id, name, year, site_id, sites(name, clients(name))")
        .order("name")
        .order("id")
        .range(from, to)
    ),
    supabase.from("transactions").select("trans_date").order("trans_date", { ascending: false }).limit(1),
    fetchAllData((from, to) => supabase.from("clients").select("id, name").order("name").order("id").range(from, to)),
    fetchAllData((from, to) => supabase.from("projects").select("id, name").order("name").order("id").range(from, to)),
    supabase.from("payment_methods").select("id, name, text_color, background_color").order("sort_order"),
    supabase.from("expense_categories").select("id, name").order("sort_order"),
    readOnly ? Promise.resolve(null) : loadPageMemo(),
    // 신고 끝난 해 잠금(097 SQL) — 실행 전이면 안내 없음.
    loadLockedYears(() =>
      supabase
        .from("locked_years")
        .select("year, locked_at, memo")
        .then(({ data, error }) => ({ data: data as LockedYear[] | null, error }))
    ),
    // "챙길 거래" 창(105 SQL) — 세무사 계정은 안 봄, 표가 없으면(실행 전) ready=false라 창·📌 칸을 숨김.
    readOnly ? Promise.resolve(null) : loadTransactionWatch(supabase),
    getCurrentRole(),
  ]);
  // 출장비(117 SQL)·출장일(출장일지 표) — 세무사 계정은 안 씀(출장일지를 못 읽음)
  const [tripReady, tripDaysLoad] = readOnly
    ? [false, { days: [] as TripDayLite[], missing: true }]
    : await Promise.all([tripExpenseReady(supabase), loadLedgerTripDays(start, end)]);
  const tripFilter: TripFilter = readOnly ? "" : parseTripFilter(trip);
  const effectiveTrip: TripFilter = tripFilter === "fee" && !tripReady ? "" : tripFilter === "days" && tripDaysLoad.missing ? "" : tripFilter;
  const tripRunValue = effectiveTrip === "days" && parseTripRun(tripRun) ? tripRun! : "";
  // 📌 올리기·빼기·메모는 관리자·직원만(조회 전용은 창을 보기만)
  const canEditWatch = role === "admin" || role === "staff";
  const watchEntries = watch ? buildWatchEntries(watch.rows) : [];
  const yearLocked = isYearLocked(locks.years, selectedYear);
  // 글자 검색(?q=, 11/7) — 고른 기간·필터의 거래 안에서 거래처·품목·메모 등으로 거름(한 결제 묶음은 묶음째)
  const searchText = q?.trim() ?? "";
  const searched = applyLedgerSearch(periodTransactions, searchText);
  // 출장일만 보기(12/13 사용자 요청 "작업일지에서 출장 체크한 날짜 내역 보기" — 출장 간 날 거래 전부, 사용자 결정 ⓐ)·출장비만
  const tripDates = tripDateSet(tripDaysLoad.days);
  const tripFiltered = applyTripFilter(searched, effectiveTrip, tripDates);
  const transactions = effectiveTrip === "days" ? applyTripRun(tripFiltered, parseTripRun(tripRunValue)) : tripFiltered;
  const runs = effectiveTrip === "days" ? tripRuns(tripDaysLoad.days) : [];
  const runCounts = tripRunCounts(runs, tripFiltered);
  // 출장비만 — 출장일이 아닌 날 출장비(출장 현황 평균에서 빠짐) 안내
  const feeOutside = effectiveTrip === "fee" ? transactions.filter((t) => t.is_trip_expense && !tripDates.has(t.trans_date)).length : 0;
  const shownRowCount = groupLedgerRows(transactions).length;

  // 092 SQL 실행 전에는 거래에 묶음 번호 칸이 없음 → 묶기 버튼을 숨김(거래가 없으면 고를 것도 없어서 상관없음).
  const groupingReady = hasPaymentGroupColumn(periodTransactions);

  const filteredNetTotal = transactions.reduce(
    (s, t) => s + (t.type === "매출" ? t.sales_amount + t.sales_vat : -(t.purchase_amount + t.purchase_vat)),
    0
  );

  const projectNodes = (projectTree ?? []).map((p) => {
    const site = one(p.sites) as { name: string; clients?: unknown } | undefined;
    const client = one(site?.clients) as { name: string } | undefined;
    return {
      id: p.id,
      name: p.name,
      year: p.year,
      siteId: p.site_id,
      siteName: site?.name ?? "미지정",
      clientName: client?.name ?? null,
    };
  });

  const maxDataYear = latestTx?.[0] ? Number(latestTx[0].trans_date.slice(0, 4)) : currentYear;
  const topYear = Math.max(currentYear, maxDataYear, selectedYear);
  const years = Array.from({ length: topYear - FLOOR_YEAR + 1 }, (_, i) => FLOOR_YEAR + i);

  function withParam(key: string, value: string) {
    const p = new URLSearchParams({
      year: String(selectedYear),
      month: selectedMonth,
      type: type ?? "",
      project_id: project_id ?? "",
      payment_method_id: payment_method_id ?? "",
    });
    if (searchText) p.set("q", searchText);
    if (effectiveTrip) p.set("trip", effectiveTrip);
    if (tripRunValue) p.set("tripRun", tripRunValue);
    if (value) p.set(key, value);
    else p.delete(key);
    // 출장 거르기를 바꾸면 고른 출장 묶음은 풂
    if (key === "trip") p.delete("tripRun");
    return `/transactions?${p.toString()}`;
  }
  const listParams = {
    year: selectedYear,
    month: selectedMonth,
    type: type ?? "",
    project_id: project_id ?? "",
    q: searchText,
    trip: effectiveTrip,
    tripRun: tripRunValue,
  };

  const selectedProjectNode = project_id ? projectNodes.find((p) => p.id === project_id) : undefined;
  const showWatchPanel = Boolean(watch?.ready && (watchEntries.length > 0 || watch.error));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <YearMonthFilter years={years} selectedYear={selectedYear} selectedMonth={selectedMonth} />
        <TransactionColumnToggles {...columnVisibility} />
        <PaymentMethodFilter paymentMethods={importPaymentMethods ?? []} />
        <div className="flex gap-1 print:hidden">
          {[
            { v: "", label: "전체" },
            { v: "매입", label: "매입" },
            { v: "매출", label: "매출" },
          ].map((t) => (
            <Pill key={t.v} href={withParam("type", t.v)} active={(type ?? "") === t.v}>
              {t.label}
            </Pill>
          ))}
        </div>
        {!readOnly && (!tripDaysLoad.missing || tripReady) && (
          <div className="flex gap-1 print:hidden" title="출장일 = 작업일지에서 출장을 체크한 날">
            {!tripDaysLoad.missing && (
              <Pill href={withParam("trip", effectiveTrip === "days" ? "" : "days")} active={effectiveTrip === "days"}>
                출장일만
              </Pill>
            )}
            {tripReady && (
              <Pill href={withParam("trip", effectiveTrip === "fee" ? "" : "fee")} active={effectiveTrip === "fee"}>
                출장비만
              </Pill>
            )}
          </div>
        )}
        <LedgerSearchBox key={searchText} initial={searchText} />
        <TransactionExportButtons transactions={transactions as Transaction[]} tripReady={tripReady} />
      </div>
      {effectiveTrip === "days" && (
        <TripRunIndex
          runs={runs.map((r, i) => ({ key: tripRunKey(r), label: tripRunLabel(r), count: runCounts[i] }))}
          active={tripRunValue}
          hrefFor={(key) => {
            const base = withParam("trip", "days");
            return key ? `${base}&tripRun=${encodeURIComponent(key)}` : base;
          }}
        />
      )}
      {effectiveTrip === "fee" && feeOutside > 0 && (
        <p className="text-xs text-slate-500 print:hidden">
          출장일이 아닌 날 출장비 {feeOutside.toLocaleString("ko-KR")}건 — 보고서 출장 현황의 출장비 평균에는 출장일에 찍힌 출장비만 들어감
        </p>
      )}
      {/* 위쪽 정리(11/11 사용자 "화면 정리" → 11/26 사용자 "메모·챙길 거래를 왼쪽으로, 폭 크게 — 어차피 아무것도 없는 공간"): 고르는
          칸·검색·인쇄·엑셀은 위 줄, 그 아래 필터된 전체 금액, 그 아래 메모칸 + 바로 아래 챙길 거래 창(왼쪽부터 아래 표와 같은 전체 폭 —
          예전엔 오른쪽에 34~40rem 폭이라 왼쪽이 비고 창의 거래 이름이 잘렸음). 노트북 폭(xl)보다 좁으면 메모칸 → 창 → 금액 줄 순서(예전 그대로). */}
      <div className="flex flex-col gap-3">
        <p className="text-sm text-slate-600">
          필터된 전체 금액{" "}
          <span className={`tabular-nums font-semibold ${filteredNetTotal >= 0 ? "text-brand" : "text-red-600"}`}>
            {filteredNetTotal >= 0 ? "+" : "-"}
            {formatWon(Math.abs(filteredNetTotal))}
          </span>
          {" (매출 +, 매입 -)"}
          {searchText && (
            <span className="ml-2 font-medium text-slate-800">
              · 검색 &ldquo;{searchText}&rdquo; {shownRowCount.toLocaleString("ko-KR")}건
            </span>
          )}
          {effectiveTrip && (
            <span className="ml-2 font-medium text-emerald-800">
              · {effectiveTrip === "days" ? (tripRunValue ? "고른 출장 묶음" : "출장일만") : "출장비만"} {shownRowCount.toLocaleString("ko-KR")}건
            </span>
          )}
        </p>
        {!readOnly && (
          <div className="order-first w-full space-y-2 print:hidden xl:order-none">
            <PageMemo
              bare
              rows={2}
              initialContent={pageMemo?.content ?? ""}
              placeholder="매입매출 관련 메모..."
              label="매입매출 메모"
              save={updateTransactionsPageMemo}
            />
            {showWatchPanel && watch && (
              <TransactionWatchPanel
                entries={watchEntries}
                listParams={listParams}
                canEdit={canEditWatch}
                error={watch.error}
                currentYear={currentYear}
              />
            )}
          </div>
        )}
      </div>
      {yearLocked && (
        <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
          {selectedYear}년은 신고가 끝나 잠긴 해입니다 — 거래를 추가·삭제하거나 날짜·금액·거래처·카테고리·세금계산서·외상 여부를 바꿀
          수 없습니다(프로젝트·결제수단·품목·메모·외상 정산은 가능).
        </p>
      )}

      <Card>
        <TransactionTable
          transactions={transactions as Transaction[]}
          projectNodes={projectNodes}
          clients={importClients ?? []}
          categories={importExpenseCategories ?? []}
          paymentMethods={importPaymentMethods ?? []}
          listParams={listParams}
          emptyText={
            searchText
              ? `“${searchText}” 검색에 맞는 거래가 없습니다.`
              : effectiveTrip === "days"
                ? "이 기간 출장일에 찍힌 거래가 없습니다."
                : effectiveTrip === "fee"
                  ? "이 기간 출장비로 체크한 거래가 없습니다."
                  : undefined
          }
          groupingReady={groupingReady}
          paidDateById={paidDateById}
          readOnly={readOnly}
          watchReady={Boolean(watch?.ready && !watch.error) && canEditWatch}
          watchEntries={watchEntries}
          currentYear={currentYear}
          tripReady={tripReady}
          {...columnVisibility}
        />
      </Card>

      {/* 프로젝트 필터는 표 아래에 접어 둠(사용자 요청 — 자주 안 씀). 프로젝트로 거른 상태면 펼쳐서, 어떤 프로젝트로
          걸렀는지 보이게 */}
      {projectNodes.length > 0 && (
        <CollapsibleSection
          title={
            selectedProjectNode
              ? `프로젝트 필터 — ${selectedProjectNode.name}`
              : "프로젝트 필터"
          }
          defaultOpen={Boolean(selectedProjectNode)}
          className="print:hidden"
        >
          <ProjectTreeFilter basePath="/transactions" projects={projectNodes} selectedProjectId={project_id ?? ""} />
        </CollapsibleSection>
      )}

      {!readOnly && (
        <Card className="print:hidden">
          <h2 className="mb-3 font-semibold text-slate-900">엑셀로 여러 거래 한 번에 등록</h2>
          <TransactionBulkImport
            clients={importClients ?? []}
            projects={importProjects ?? []}
            paymentMethods={importPaymentMethods ?? []}
            expenseCategories={importExpenseCategories ?? []}
          />
        </Card>
      )}
    </div>
  );
}

// 출장일만 보기의 출장 묶음 목록(12/13) — 이어진 출장 날짜 = 한 묶음, 누르면 그 기간 거래만(최근 묶음이 위). 12개 넘으면 접어 둠.
function TripRunIndex({
  runs,
  active,
  hrefFor,
}: {
  runs: { key: string; label: string; count: number }[];
  active: string;
  hrefFor: (key: string) => string;
}) {
  if (runs.length === 0) {
    return <p className="text-sm text-slate-500 print:hidden">이 기간에는 작업일지에서 출장을 체크한 날이 없습니다.</p>;
  }
  const chip = (r: { key: string; label: string; count: number }) => (
    <Pill key={r.key} href={hrefFor(r.key)} active={active === r.key}>
      {r.label} <span className="tabular-nums opacity-70">({r.count.toLocaleString("ko-KR")}건)</span>
    </Pill>
  );
  const head = runs.slice(0, 12);
  const rest = runs.slice(12);
  return (
    <div className="space-y-1.5 print:hidden">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-xs font-medium text-slate-500">출장 묶음</span>
        <Pill href={hrefFor("")} active={!active}>
          전체
        </Pill>
        {head.map(chip)}
      </div>
      {rest.length > 0 && (
        <details className="group">
          <summary className="cursor-pointer text-xs text-brand">출장 묶음 {rest.length}개 더 보기</summary>
          <div className="mt-1.5 flex flex-wrap gap-1.5">{rest.map(chip)}</div>
        </details>
      )}
    </div>
  );
}
