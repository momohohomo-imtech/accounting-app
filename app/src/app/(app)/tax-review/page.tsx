import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { fetchAllData, fetchAllRows, fetchAllRowsIn } from "@/lib/supabaseFetchAll";
import { nowKst, nowKstParts } from "@/lib/kstDate";
import { getCurrentRole } from "@/lib/currentRole";
import { loadAgencyTotals, loadEarlierOpenProjects, loadProjectTxAndAgency } from "@/lib/projectTxLoad";
import { invoiceBasedProfit, projectBasedProfit, remaindersWithCarried, type OutlookProject } from "@/lib/projectProfit";
import { formatWon } from "@/lib/format";
import { YearFilter } from "@/components/YearFilter";
import { CollapsibleSection } from "@/components/CollapsibleSection";
import { DetailToggle } from "@/components/DetailToggle";
import { SortableSimpleTable, type SortableCell } from "@/components/SortableSimpleTable";
import { ReportExcelButton } from "@/components/ReportExcelButton";
import { PrintButton } from "@/components/PrintButton";
import { TaxReviewExcelAll } from "@/components/TaxReviewExcelAll";
import { TaxReviewPartnerPopup } from "@/components/TaxReviewPartnerPopup";
import type { XlsxSheet } from "@/lib/xlsxExport";
import {
  categoryExpenseRows,
  creditAsOf,
  creditBalanceRows,
  FORECAST_AVG_MONTHS,
  forecastWindowStart,
  incomeSummary,
  invoicePeriodRows,
  monthlyRows,
  nonInvoicePurchaseByMethod,
  noticeFor,
  partnerDetail,
  partnerRows,
  purchaseForecast,
  vatPeriodRows,
  type Amounts,
  type CreditPaymentLite,
  type ForecastTx,
  type NamedRef,
  type PartnerRow,
  type PartnerSide,
  type TaxCategory,
  type TaxReviewTx,
} from "@/lib/taxReview";

// 대메뉴 "세무사 열람"(11/26 사용자 요청 "세무사가 볼 수 있는 창 — 회계사가 필요로 할 만한 내용 정리") — 세무사 계정도 열 수 있는 화면
// (미들웨어가 세무사에겐 매입매출 목록과 이 화면만 열어 줌). 세무사 계정이 읽을 수 있는 표로만 — 계산은 lib/taxReview.ts.
// 읽기만(저장·수정 없음). 표마다 엑셀, 위에 전체 엑셀(장마다 표 하나)·인쇄(접힌 칸도 다 나옴).
// 매출처별·매입처별 정리의 이름을 누르면 ?customer=·?vendor=로 상세 팝업(열려 있으면 인쇄는 팝업만).
// 12/4 사용자 요청: 칸(창)은 모두 접힌 채로 시작(제목 줄에 요약), 맨 위에 올해 예상 매출·매입(올해를 볼 때만, 설명은 칸 아래 "산정 기준" 안) —
// 매출은 계산서 발행일 기준(12/31 사용자 결정 — 대시보드 "예상 매출액"과 같은 lib/projectProfit.ts의 invoiceBasedProfit: 올해 발행 매출 + 아직 안
// 끊은 계산서 예정분, 앞 해에서 넘어온 끝나지 않은 프로젝트 포함), 그 아래 작은 글씨로 프로젝트 기준(참고, projectBasedProfit — 12/31 사용자 요청
// "프로젝트 기준으로도 볼 수 있게"), 매입은 지난 달 장부 + 이번 달부터 지난 10개월 달 평균(lib/taxReview.ts의 purchaseForecast). 세무사 계정은
// 대행구매 표를 못 읽어서(109 SQL) 114 SQL 함수로 프로젝트별 대행구매 합계만 받아 같은 계산(12/4 사용자 요청 "예상 매출도 확인할 수 있게") — 114
// 실행 전엔 세무사 계정은 예상 매입만.

const TX_SELECT =
  "id, type, trans_date, client_id, client_name_raw, category_id, project_id, payment_method_id, payment_type, tax_invoice_issued, payment_group_id, item_name, created_at, sales_amount, sales_vat, purchase_amount, purchase_vat";
/** 올해 예상 칸의 달 평균에 드는 작년 거래 — 금액 계산에 쓰는 칸만 */
const FORECAST_SELECT = "id, type, trans_date, category_id, sales_amount, sales_vat, purchase_amount, purchase_vat";

// 화면 칸(글자·정렬값) + 엑셀 값(x — 금액·건수는 숫자, 글자 칸은 글자 그대로)
type Cell = SortableCell & { x: string | number };
const won = (v: number): Cell => ({ text: formatWon(v), value: v, x: v });
const cnt = (v: number): Cell => ({ text: `${v.toLocaleString("ko-KR")}건`, value: v, x: v });
const txt = (v: string, sort: string | number = v): Cell => ({ text: v, value: sort, x: v });
const blank = (): Cell => ({ text: "", value: "", x: "" });
const sumAmounts = (list: Amounts[]): Amounts =>
  list.reduce((a, b) => ({ count: a.count + b.count, supply: a.supply + b.supply, vat: a.vat + b.vat }), { count: 0, supply: 0, vat: 0 });

export default async function TaxReviewPage({
  searchParams,
}: {
  searchParams: Promise<{ year?: string | string[]; vendor?: string | string[]; customer?: string | string[] }>;
}) {
  const { year: yearParam, vendor: vendorParam, customer: customerParam } = await searchParams;
  const param = (v: string | string[] | undefined) => (typeof v === "string" && v.trim() ? v : null);
  const vendor = param(vendorParam);
  const customer = param(customerParam);
  // 열린 상세 팝업(둘 다 있으면 매입처 — 한 번에 하나만)
  const popup: { side: PartnerSide; name: string } | null = vendor
    ? { side: "매입", name: vendor }
    : customer
      ? { side: "매출", name: customer }
      : null;
  const { year: currentYear, month: currentMonth } = nowKst();
  const today = nowKstParts().date;
  const year = Number(yearParam) || currentYear;
  const asOf = creditAsOf(year, today);
  // 올해 예상 매출·매입(맨 위 칸)은 올해를 볼 때만 — 매입의 지난 10개월이 작년에 걸치면(1~10월) 그 작년 거래도 읽음, 매출은 그 해 귀속
  // 프로젝트(대시보드와 같은 조회). 세무사 계정은 대행구매 표 대신 114 SQL 함수로 프로젝트별 합계만(114 실행 전엔 예상 매출 없이 매입만).
  const forecastOn = year === currentYear;
  const forecastFrom = forecastWindowStart(today);
  const yearStart = `${year}-01-01`;
  const supabase = await createClient();
  const taxAgent = (await getCurrentRole()) === "tax_agent";

  const [
    rows,
    { data: categoryData },
    { data: methodData },
    { data: clientData },
    { data: noticeData },
    { data: firstTx },
    creditTxs,
    forecastPrev,
    yearProjects,
  ] = await Promise.all([
      fetchAllRows<TaxReviewTx>((from, to) =>
        supabase
          .from("transactions")
          .select(TX_SELECT)
          .gte("trans_date", `${year}-01-01`)
          .lte("trans_date", `${year}-12-31`)
          .order("id", { ascending: true })
          .range(from, to)
      ),
      supabase.from("expense_categories").select("id, name, vat_exempt, vat_non_deductible").order("sort_order"),
      supabase.from("payment_methods").select("id, name").order("sort_order"),
      fetchAllData<NamedRef>((from, to) => supabase.from("clients").select("id, name").order("name").order("id").range(from, to)),
      supabase.from("vat_prepayment_notices").select("month, amount").eq("year", year),
      supabase.from("transactions").select("trans_date").order("trans_date", { ascending: true }).limit(1),
      // 외상 잔액은 지난해 외상까지(기준일까지 정산 안 된 것) — 외상 거래만
      fetchAllRows<TaxReviewTx>((from, to) =>
        supabase
          .from("transactions")
          .select(TX_SELECT)
          .eq("payment_type", "credit")
          .lte("trans_date", asOf)
          .order("id", { ascending: true })
          .range(from, to)
      ),
      forecastOn && forecastFrom < yearStart
        ? fetchAllRows<ForecastTx>((from, to) =>
            supabase
              .from("transactions")
              .select(FORECAST_SELECT)
              .gte("trans_date", forecastFrom)
              .lt("trans_date", yearStart)
              .order("id", { ascending: true })
              .range(from, to)
          )
        : Promise.resolve([] as ForecastTx[]),
      // 예상 매출(프로젝트 기준) — 대시보드 "예상 매출액"과 같은 그 해 귀속 프로젝트
      forecastOn
        ? fetchAllRows<OutlookProject>((from, to) =>
            supabase
              .from("projects")
              .select("id, name, status, quote_amount, parent_project_id")
              .eq("year", year)
              .order("id", { ascending: true })
              .range(from, to)
          )
        : Promise.resolve([] as OutlookProject[]),
    ]);
  const [payments, salesInputs] = await Promise.all([
    creditTxs.length
      ? fetchAllRowsIn<CreditPaymentLite>(
          creditTxs.map((t) => t.id),
          (ids, from, to) =>
            supabase
              .from("credit_payments")
              .select("transaction_id, paid_date, remaining_amount, created_at")
              .in("transaction_id", ids)
              .order("id", { ascending: true })
              .range(from, to)
        )
      : Promise.resolve([] as CreditPaymentLite[]),
    // 예상 매출용 — 그 해 귀속 프로젝트에 붙은 거래(기간 무관)·대행구매 + 앞 해에서 넘어온 끝나지 않은 프로젝트(대시보드 이익 예상과 같은 조회).
    // 세무사 계정은 대행구매 표를 못 읽어서 합계만 114 함수로(없으면 null — 예상 매출을 숨김, 대행구매 없이 계산하면 실제보다 크게 나옴). 넘어온
    // 프로젝트를 못 불러와도 숨김(그 예정분이 빠진 숫자를 보이지 않게).
    forecastOn
      ? Promise.all([
          taxAgent
            ? Promise.all([
                loadProjectTxAndAgency(
                  supabase,
                  yearProjects.map((p) => p.id),
                  { agency: false }
                ),
                loadAgencyTotals(
                  supabase,
                  yearProjects.map((p) => p.id)
                ),
              ]).then(([{ projectTx }, agencyByProject]) => (agencyByProject ? { projectTx, agencyByProject } : null))
            : loadProjectTxAndAgency(
                supabase,
                yearProjects.map((p) => p.id)
              ),
          loadEarlierOpenProjects(supabase, year, { agencyTotals: taxAgent }).catch((err) => {
            console.error(err);
            return null;
          }),
        ]).then(([own, carried]) => (own && carried ? { ...own, carried } : null))
      : Promise.resolve(null),
  ]);

  const categories = (categoryData ?? []) as TaxCategory[];
  const methods = (methodData ?? []) as NamedRef[];
  const clients = clientData ?? [];
  const notices = (noticeData ?? []) as { month: number; amount: number }[];

  const firstYear = Math.min(firstTx?.[0]?.trans_date ? Number(firstTx[0].trans_date.slice(0, 4)) : currentYear, currentYear);
  const years = Array.from({ length: currentYear - firstYear + 1 }, (_, i) => currentYear - i);
  if (!years.includes(year)) years.push(year);
  years.sort((a, b) => b - a);

  // ── 계산 ──
  const vat = vatPeriodRows(rows, categories);
  const vatBy = Object.fromEntries(vat.map((v) => [v.key, v]));
  const quarters = vat.filter((v) => !v.total);
  const invoices = invoicePeriodRows(rows, categories);
  const invoiceQuarters = invoices.filter((v) => !v.total);
  const invoiceYear = invoices.find((v) => v.key === "year")!;
  const methodRows = nonInvoicePurchaseByMethod(rows, categories, methods);
  const salesPartners = partnerRows(rows, categories, clients, "매출");
  const purchasePartners = partnerRows(rows, categories, clients, "매입");
  const popupDetail = popup ? partnerDetail(rows, categories, clients, methods, popup.name, popup.side) : [];
  const categoryRows = categoryExpenseRows(rows, categories);
  const income = incomeSummary(rows, categories);
  const months = monthlyRows(rows, categories);
  const credit = creditBalanceRows(creditTxs, payments, asOf, clients);
  const forecast = forecastOn ? purchaseForecast([...forecastPrev, ...rows], categories, today, firstTx?.[0]?.trans_date ?? null) : null;
  // 예상 매출 = 대시보드 "예상 매출액"(invoiceBasedProfit의 revenue — 올해 발행 매출 + 아직 안 끊은 계산서 예정분(올해 귀속 + 앞 해에서 넘어온
  // 끝나지 않은 프로젝트)), projectSales = 프로젝트 기준(참고 — projectBasedProfit의 revenue: 귀속 프로젝트 발주액 − 대행구매, 실제 발행이 더 크면
  // 그 금액, 발주액 없으면 실제 매출 + 프로젝트 없는 그 해 매출). 그 해 거래는 이 화면이 읽은 것에 카테고리를 붙여 그대로.
  const salesEstimate = (() => {
    if (!salesInputs) return null;
    const catById = new Map(categories.map((c) => [c.id, c]));
    const yearTx = rows.map((t) => ({ ...t, project_id: t.project_id ?? null, expense_categories: t.category_id ? catById.get(t.category_id) ?? null : null }));
    const remainders = remaindersWithCarried(
      year,
      currentYear,
      { projects: yearProjects, projectTx: salesInputs.projectTx, agencyByProject: salesInputs.agencyByProject },
      salesInputs.carried
    );
    const project = projectBasedProfit(yearProjects, salesInputs.projectTx, yearTx, salesInputs.agencyByProject);
    // 참고 줄은 그 해 귀속 프로젝트(발주액 있는)가 있을 때만(대시보드와 같게 — 없으면 "0원"만 보여 헷갈림)
    return { invoice: invoiceBasedProfit(year, yearTx, remainders).revenue, project: project.quoteTotal > 0 ? project.revenue : null };
  })();
  const expectedSales = salesEstimate?.invoice ?? null;
  const receivable = credit.filter((c) => c.side === "외상매출금");
  const payable = credit.filter((c) => c.side === "외상매입금");
  const sumOf = <T,>(list: T[], f: (x: T) => number) => list.reduce((s, x) => s + f(x), 0);

  // ── 표(화면·엑셀 같은 칸) ──
  const vatHeaders = ["기간", "매출 공급가액", "매출세액", "매입 공급가액", "공제 매입세액", "불공제 매입세액", "비과세 매입", "예상 납부(환급)세액"];
  const vatCells = (v: (typeof vat)[number]): Cell[] => [
    txt(v.label, v.order),
    won(v.salesSupply),
    won(v.salesVat),
    won(v.purchaseSupply),
    won(v.deductibleVat),
    won(v.nonDeductibleVat),
    won(v.exemptPurchase),
    won(v.net),
  ];
  const invoiceHeaders = ["기간", "매출 발행 건수", "매출 공급가액", "매출 세액", "매입 수취 건수", "매입 공급가액", "매입 세액"];
  const invoiceCells = (v: (typeof invoices)[number]): Cell[] => [
    txt(v.label, v.order),
    cnt(v.sales.count),
    won(v.sales.supply),
    won(v.sales.vat),
    cnt(v.purchase.count),
    won(v.purchase.supply),
    won(v.purchase.vat),
  ];
  const methodHeaders = ["결제수단", "1기 공급가액", "1기 세액", "2기 공급가액", "2기 세액", "연간 건수"];
  const methodCells = (m: (typeof methodRows)[number]): Cell[] => [
    txt(m.name),
    won(m.h1.supply),
    won(m.h1.vat),
    won(m.h2.supply),
    won(m.h2.vat),
    cnt(m.year.count),
  ];
  const methodTotal = { h1: sumAmounts(methodRows.map((m) => m.h1)), h2: sumAmounts(methodRows.map((m) => m.h2)), year: sumAmounts(methodRows.map((m) => m.year)) };
  const closeHref = `/tax-review?year=${year}`;
  // 매출처별·매입처별 정리 — 같은 칸, 이름을 누르면 ?customer=(매출처)·?vendor=(매입처) 상세 팝업
  const partnerLabel = (side: PartnerSide) => (side === "매출" ? "매출처" : "매입처");
  const partnerHeaders = (side: PartnerSide) => [
    partnerLabel(side),
    "건수",
    "합계(부가세 포함)",
    "공급가액",
    "부가세",
    side === "매출" ? "세금계산서 발행" : "세금계산서 수취",
    "세금계산서 없음",
  ];
  const partnerCells = (side: PartnerSide) => (v: PartnerRow): Cell[] => [
    { ...txt(v.name), href: `${closeHref}&${side === "매출" ? "customer" : "vendor"}=${encodeURIComponent(v.name)}` },
    cnt(v.count),
    won(v.total),
    won(v.supply),
    won(v.vat),
    won(v.invoiceTotal),
    won(v.otherTotal),
  ];
  const partnerFooter = (list: PartnerRow[]): Cell[] => [
    txt(`합계(${list.length}곳)`),
    cnt(sumOf(list, (v) => v.count)),
    won(sumOf(list, (v) => v.total)),
    won(sumOf(list, (v) => v.supply)),
    won(sumOf(list, (v) => v.vat)),
    won(sumOf(list, (v) => v.invoiceTotal)),
    won(sumOf(list, (v) => v.otherTotal)),
  ];
  // 상세 팝업 칸(날짜·품목·카테고리(비고)·결제(외상)·세금계산서·금액)
  const detailHeaders = ["날짜", "품목", "카테고리", "결제", "세금계산서", "공급가액", "부가세", "합계"];
  const detailCells = (side: PartnerSide) => (d: (typeof popupDetail)[number]): Cell[] => [
    txt(d.date),
    txt(d.item || "-", d.item),
    txt(d.note ? `${d.category || "-"} (${d.note})` : d.category || "-", d.category),
    txt(d.credit ? (d.method ? `외상 · ${d.method}` : "외상") : d.method || "-"),
    txt(d.invoice ? (side === "매출" ? "발행" : "수취") : "-"),
    won(d.supply),
    won(d.vat),
    won(d.total),
  ];
  const popupRow = popup ? (popup.side === "매출" ? salesPartners : purchasePartners).find((v) => v.name === popup.name) : undefined;
  const categoryHeaders = ["카테고리", "비고", "건수", "합계", "공급가액", "부가세", "비용(소득세 기준)"];
  const categoryCells = (c: (typeof categoryRows)[number]): Cell[] => [
    txt(c.name),
    txt(c.note),
    cnt(c.count),
    won(c.total),
    won(c.supply),
    won(c.vat),
    won(c.cost),
  ];
  const monthHeaders = ["월", "매출 공급가액", "매출세액", "매입 공급가액", "매입세액", "세금계산서 매출 건수", "세금계산서 매입 건수"];
  const monthCells = (m: (typeof months)[number]): Cell[] => [
    txt(`${m.month}월`, m.month),
    won(m.salesSupply),
    won(m.salesVat),
    won(m.purchaseSupply),
    won(m.purchaseVat),
    cnt(m.invoiceSalesCount),
    cnt(m.invoicePurchaseCount),
  ];
  const creditHeaders = ["구분", "거래처", "잔액", "미정산 건수", "가장 오래된 거래일"];
  const creditCells = (c: (typeof credit)[number]): Cell[] => [
    txt(c.side),
    txt(c.name),
    won(c.balance),
    cnt(c.open),
    txt(c.oldest),
  ];

  // 엑셀은 화면 칸 그대로(금액·건수는 숫자로)
  const plain = (cells: Cell[]) => cells.map((c) => c.x);
  const sheets: XlsxSheet[] = [
    { name: "부가세 기간별", headers: vatHeaders, rows: vat.map((v) => plain(vatCells(v))) },
    { name: "세금계산서 기간별", headers: invoiceHeaders, rows: invoices.map((v) => plain(invoiceCells(v))) },
    { name: "세금계산서 없는 매입", headers: methodHeaders, rows: methodRows.map((m) => plain(methodCells(m))) },
    { name: "매출처별 정리", headers: partnerHeaders("매출"), rows: salesPartners.map((v) => plain(partnerCells("매출")(v))) },
    { name: "매입처별 정리", headers: partnerHeaders("매입"), rows: purchasePartners.map((v) => plain(partnerCells("매입")(v))) },
    { name: "카테고리별 경비", headers: categoryHeaders, rows: categoryRows.map((c) => plain(categoryCells(c))) },
    { name: "월별 매출매입", headers: monthHeaders, rows: months.map((m) => plain(monthCells(m))) },
    { name: "미정산 잔액", headers: creditHeaders, rows: credit.map((c) => plain(creditCells(c))), leadingRows: [[`기준일 ${asOf}`]] },
  ];
  const sheet = (name: string) => sheets.find((s) => s.name === name)!;
  const excel = (name: string) => {
    const s = sheet(name);
    return <ReportExcelButton filename={`세무사열람_${year}_${name.replace(/\s+/g, "")}.xlsx`} headers={s.headers} rows={s.rows} sheetName={name} />;
  };
  const halfCard = (key: "h1" | "h2", label: string) => {
    const v = vatBy[key];
    const notice = noticeFor(notices, key);
    return (
      <div className="rounded-xl border border-slate-200 p-4">
        <p className="text-sm font-semibold text-slate-800">{label}</p>
        <dl className="mt-2 grid grid-cols-1 gap-x-4 gap-y-1 text-sm min-[480px]:grid-cols-2 lg:grid-cols-1 2xl:grid-cols-2">
          <div className="flex justify-between gap-2">
            <dt className="text-slate-500">매출세액</dt>
            <dd className="whitespace-nowrap tabular-nums text-slate-900">{formatWon(v.salesVat)}</dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt className="text-slate-500">공제 매입세액</dt>
            <dd className="whitespace-nowrap tabular-nums text-slate-900">{formatWon(v.deductibleVat)}</dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt className="text-slate-500">예상 납부(환급)세액</dt>
            <dd className="whitespace-nowrap font-semibold tabular-nums text-slate-900">{formatWon(v.net)}</dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt className="text-slate-500">{key === "h1" ? "4월" : "10월"} 예정고지액</dt>
            <dd className="whitespace-nowrap tabular-nums text-slate-900">{notice === null ? "입력 없음" : formatWon(notice)}</dd>
          </div>
        </dl>
      </div>
    );
  };

  const partnerSection = (side: PartnerSide, list: PartnerRow[]) => {
    const label = partnerLabel(side);
    return (
      <CollapsibleSection
        title={
          <span>
            {label}별 정리{" "}
            <span className="text-sm font-normal text-slate-500">
              {list.length}곳 · {formatWon(sumOf(list, (v) => v.total))}
            </span>
          </span>
        }
        defaultOpen={popup?.side === side}
        printAlways
        headerExtra={<div className="flex flex-wrap items-center gap-2 print:hidden">{excel(`${label}별 정리`)}</div>}
      >
        <div className="mt-4 space-y-3">
          <p className="text-xs text-slate-500">
            그해 {side} 전부(세금계산서 여부와 상관없이) — {label} 이름을 누르면 거래 내역이 열립니다. 금액은 부가세 포함 장부 금액, 한
            결제로 묶은 줄은 한 건.
          </p>
          <SortableSimpleTable
            headers={partnerHeaders(side)}
            rows={list.map(partnerCells(side))}
            footer={partnerFooter(list)}
            minWidthClass="min-w-[820px]"
            empty={`${side}이 없습니다.`}
          />
        </div>
      </CollapsibleSection>
    );
  };

  const filingSeason = currentMonth <= 5 && year === currentYear;

  // 올해 예상 매출·매입 칸(12/4) — 큰 숫자 2칸(휴대폰은 한 줄에 하나, 세무사 계정은 매입만) + 아래 "산정 기준"(숨김, 인쇄엔 늘 나옴)
  const forecastCard = (() => {
    if (!forecast) return null;
    const { month } = forecast;
    const range = (a: number, b: number) => (a === b ? `${a}월` : `${a}~${b}월`);
    const ym = (key: string) => ({ y: Number(key.slice(0, 4)), m: Number(key.slice(5, 7)) });
    const avgRange = (() => {
      if (!forecast.avgFrom || !forecast.avgTo) return "";
      const a = ym(forecast.avgFrom);
      const b = ym(forecast.avgTo);
      if (a.y !== b.y) return `${a.y}년 ${a.m}월~${b.y}년 ${b.m}월`;
      return a.y === forecast.year ? range(a.m, b.m) : `${a.y}년 ${range(a.m, b.m)}`;
    })();
    const restLabel = month === 12 ? "이번 달(12월)" : `이번 달(${month}월)과 남은 달(${range(month + 1, 12)})`;
    const amount = (v: number) => <span className="whitespace-nowrap tabular-nums">{formatWon(v)}</span>;
    // "예상 매출"·"예상 매입" 이름은 빨간 글씨, 금액은 예전 색 그대로(12/4 사용자 요청 "금액 말고 글씨"). 금액 글자색은 한 가지만(색 클래스를
    // 겹치면 빌드 순서에 따라 한쪽이 이김) — 마이너스면 빨강. note는 금액 옆 작은 글씨(휴대폰에서 자리가 모자라면 다음 줄로 — 금액은 줄바꿈 안 됨)
    const big = (v: number, note?: string) => (
      <dd className="flex flex-wrap items-baseline gap-x-1.5">
        <span className={`whitespace-nowrap text-lg font-semibold tabular-nums ${v < 0 ? "text-red-600" : "text-slate-900"}`}>{formatWon(v)}</span>
        {note && <span className="text-xs text-slate-500">{note}</span>}
      </dd>
    );
    const notes = (
      <ul className="list-disc space-y-0.5 pl-4 text-xs leading-relaxed text-slate-600">
        {expectedSales !== null && (
          <>
          <li>
            예상 매출(계산서 발행일 기준): 올해 발행한 매출(거래일 기준, 외상 미정산 포함) + 아직 발행하지 않은 계산서 예정분(프로젝트마다 발주액 −
            대행구매액 − 지금까지 발행한 매출, 0 아래로 내려가지 않음 — 올해 귀속 프로젝트(검토중 제외)와 앞 해에서 넘어온 끝나지 않은 프로젝트,
            넘어온 선지급 공사는 제외) — 대시보드 &quot;예상 매출액&quot;과 같은 계산.
          </li>
          <li>
            프로젝트 기준(참고): 올해 귀속 프로젝트(검토중 제외)의 발주액 − 대행구매액(실제로 발행한 매출이 더 크면 그 금액, 발주액이 없으면 발행한
            매출, 발행 연도와 무관) + 프로젝트 없이 등록한 올해 매출.
          </li>
          </>
        )}
        <li>
          예상 매입: {month > 1 && <>지난 달({range(1, month - 1)})은 장부 그대로(아래 &quot;월별 매출·매입&quot;의 매입 공급가액과 같은 금액), </>}
          {forecast.avgMonths === 0 ? (
            <>{restLabel}은 지난 기록이 없어 장부에 적은 금액만.</>
          ) : (
            <>
              {restLabel}은 지난 {forecast.avgMonths}개월({avgRange}
              {forecast.avgMonths < FORECAST_AVG_MONTHS ? " — 앱 기록이 그때부터" : ""}) 달 평균 {amount(forecast.average)} — 장부에 이미 적은
              매입이 평균보다 크면 그 금액({month}월 지금까지 {amount(forecast.currentRecorded)}).
            </>
          )}
        </li>
        <li>공급가액(부가세 제외)·거래일 기준, 외상 미정산 포함.</li>
      </ul>
    );
    return (
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <h2 className="font-semibold text-slate-900">
            {forecast.year}년 {expectedSales !== null ? "예상 매출·매입" : "예상 매입"}
          </h2>
          <p className="text-xs text-slate-500">
            공급가액 기준 · {month}월 {Number(today.slice(8, 10))}일 현재
          </p>
        </div>
        <dl className="mt-3 grid grid-cols-1 gap-3 min-[480px]:grid-cols-2">
          {expectedSales !== null && (
            <div className="rounded-lg bg-slate-50 px-3 py-2">
              <dt className="text-xs font-medium text-red-600">예상 매출</dt>
              {big(expectedSales, "(변동 폭은 있을 수 있음)")}
              <dd className="text-xs text-slate-500">계산서 발행일 기준 — 대시보드 예상 매출액과 같음</dd>
              {salesEstimate?.project != null && (
                <dd className="text-xs text-slate-500">
                  프로젝트 기준(참고) <span className="whitespace-nowrap tabular-nums">{formatWon(salesEstimate.project)}</span>
                </dd>
              )}
            </div>
          )}
          <div className="rounded-lg bg-slate-50 px-3 py-2">
            <dt className="text-xs font-medium text-red-600">예상 매입</dt>
            {big(forecast.total)}
            <dd className="text-xs text-slate-500">
              {month > 1 && (
                <>
                  실적({range(1, month - 1)}) {amount(forecast.past)} +{" "}
                </>
              )}
              예상({range(month, 12)}) {amount(forecast.rest)}
            </dd>
          </div>
        </dl>
        <div className="mt-3 print:hidden">
          <DetailToggle label="산정 기준">{notes}</DetailToggle>
        </div>
        <div className="mt-2 hidden print:block">{notes}</div>
      </section>
    );
  })();

  return (
    <>
      {/* 인쇄는 A4 가로 — 칸이 많은 표(분기별 부가세 8칸 등)가 세로 A4 폭(약 718px)을 넘어 오른쪽 칸이 잘렸음. 이 화면에 있을 때만 쓰는
          이름 없는 @page(공사 작업 순서표 WorkSequenceEditor와 같은 방식 — 이름 붙인 페이지는 빈 장이 생겨서 안 씀). */}
      <style>{"@media print { @page { size: A4 landscape; margin: 10mm; } }"}</style>
      <div className={popup ? "space-y-6 print:hidden" : "space-y-6"}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <h1 className="text-2xl font-bold text-slate-900">세무사 열람</h1>
            <p className="text-sm text-slate-500">
              {year}년 세무 신고 자료 — 부가세는 세금계산서(거래일) 기준, 외상 미정산 포함. 금액은 장부에 적은 합계를 부가세 포함으로 보고 나눈
              값입니다(앱의 다른 부가세 계산과 같음).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 print:hidden">
            <YearFilter basePath="/tax-review" years={years} selectedYear={year} />
            <TaxReviewExcelAll filename={`세무사열람_${year}.xlsx`} sheets={sheets} />
            <PrintButton />
          </div>
        </div>

        {forecastCard}

        {filingSeason && (
          <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 print:hidden">
            1~5월은 작년 신고 기간입니다(2기 확정 부가세 1월, 종합소득세 5월).{" "}
            <Link href={`/tax-review?year=${currentYear - 1}`} className="font-medium underline underline-offset-2">
              {currentYear - 1}년 자료 보기
            </Link>
          </p>
        )}

        <CollapsibleSection
          title={
            <span>
              부가가치세 신고 자료{" "}
              <span className="text-sm font-normal text-slate-500">
                예상 납부(환급)세액 1기 {formatWon(vatBy.h1.net)} · 2기 {formatWon(vatBy.h2.net)}
              </span>
            </span>
          }
          printAlways
          headerExtra={<div className="flex flex-wrap items-center gap-2 print:hidden">{excel("부가세 기간별")}</div>}
        >
          <div className="mt-4 space-y-5">
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              {halfCard("h1", "1기(1~6월) — 7월 확정신고")}
              {halfCard("h2", "2기(7~12월) — 다음 해 1월 확정신고")}
            </div>
            <div>
              <h3 className="mb-2 text-sm font-semibold text-slate-700">분기별</h3>
              <SortableSimpleTable headers={vatHeaders} rows={quarters.map(vatCells)} footer={vatCells({ ...vatBy.year, label: "연간" })} minWidthClass="min-w-[900px]" />
            </div>
            <div>
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-slate-700">세금계산서 발행·수취</h3>
                {excel("세금계산서 기간별")}
              </div>
              <SortableSimpleTable
                headers={invoiceHeaders}
                rows={invoiceQuarters.map(invoiceCells)}
                footer={invoiceCells({ ...invoiceYear, label: "연간" })}
                minWidthClass="min-w-[760px]"
              />
            </div>
            <div>
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-slate-700">세금계산서 없는 과세 매입 — 결제수단별</h3>
                {excel("세금계산서 없는 매입")}
              </div>
              <p className="mb-2 text-xs text-slate-500">카드 매출전표·현금영수증 등 다른 증빙이 있으면 매입세액 공제 대상 — 증빙 확인용(비과세 카테고리는 뺌).</p>
              <SortableSimpleTable
                headers={methodHeaders}
                rows={methodRows.map(methodCells)}
                footer={[txt("합계"), won(methodTotal.h1.supply), won(methodTotal.h1.vat), won(methodTotal.h2.supply), won(methodTotal.h2.vat), cnt(methodTotal.year.count)]}
                empty="세금계산서 없는 과세 매입이 없습니다."
              />
            </div>
            <p className="text-xs leading-relaxed text-slate-500">
              공제 매입세액은 대시보드 부가세와 같은 계산(비과세·불공제 카테고리를 뺀 매입 전부)입니다. 실제 신고에서는 세금계산서·카드 매출전표·
              현금영수증 등 증빙이 있는 매입만 공제됩니다. 불공제 카테고리(승용차 등)는 지출카테고리의 체크로 정합니다.
            </p>
          </div>
        </CollapsibleSection>

        {partnerSection("매출", salesPartners)}

        {partnerSection("매입", purchasePartners)}

        <CollapsibleSection
          title={
            <span>
              카테고리별 매입(경비){" "}
              <span className="text-sm font-normal text-slate-500">비용 {formatWon(income.cost)}</span>
            </span>
          }
          printAlways
          headerExtra={<div className="flex flex-wrap items-center gap-2 print:hidden">{excel("카테고리별 경비")}</div>}
        >
          <div className="mt-4 space-y-3">
            <dl className="grid grid-cols-1 gap-2 text-sm min-[480px]:grid-cols-3">
              <div className="rounded-lg bg-slate-50 px-3 py-2">
                <dt className="text-xs text-slate-500">매출(공급가액)</dt>
                <dd className="whitespace-nowrap font-semibold tabular-nums text-slate-900">{formatWon(income.sales)}</dd>
              </div>
              <div className="rounded-lg bg-slate-50 px-3 py-2">
                <dt className="text-xs text-slate-500">경비(소득세 기준 비용)</dt>
                <dd className="whitespace-nowrap font-semibold tabular-nums text-slate-900">{formatWon(income.cost)}</dd>
              </div>
              <div className="rounded-lg bg-slate-50 px-3 py-2">
                <dt className="text-xs text-slate-500">차액(장부상 이익 참고)</dt>
                <dd className="whitespace-nowrap font-semibold tabular-nums text-slate-900">{formatWon(income.profit)}</dd>
              </div>
            </dl>
            <p className="text-xs text-slate-500">
              비용 = 돌려받는 부가세를 뺀 금액(불공제·비과세 카테고리는 총액). 매입매출장에 적은 거래만 — 장부에 없는 비용(감가상각 등)은 빠짐.
            </p>
            <SortableSimpleTable
              headers={categoryHeaders}
              rows={categoryRows.map(categoryCells)}
              footer={[
                txt("합계"),
                blank(),
                cnt(sumOf(categoryRows, (c) => c.count)),
                won(sumOf(categoryRows, (c) => c.total)),
                won(sumOf(categoryRows, (c) => c.supply)),
                won(sumOf(categoryRows, (c) => c.vat)),
                won(sumOf(categoryRows, (c) => c.cost)),
              ]}
              leftCount={2}
              minWidthClass="min-w-[760px]"
              empty="매입이 없습니다."
            />
          </div>
        </CollapsibleSection>

        <CollapsibleSection
          title={
            <span>
              월별 매출·매입{" "}
              <span className="text-sm font-normal text-slate-500">
                매출 {formatWon(sumOf(months, (m) => m.salesSupply))} · 매입 {formatWon(sumOf(months, (m) => m.purchaseSupply))}(공급가액)
              </span>
            </span>
          }
          printAlways
          headerExtra={<div className="flex flex-wrap items-center gap-2 print:hidden">{excel("월별 매출매입")}</div>}
        >
          <div className="mt-4">
            <SortableSimpleTable
              headers={monthHeaders}
              rows={months.map(monthCells)}
              footer={[
                txt("합계"),
                won(sumOf(months, (m) => m.salesSupply)),
                won(sumOf(months, (m) => m.salesVat)),
                won(sumOf(months, (m) => m.purchaseSupply)),
                won(sumOf(months, (m) => m.purchaseVat)),
                cnt(sumOf(months, (m) => m.invoiceSalesCount)),
                cnt(sumOf(months, (m) => m.invoicePurchaseCount)),
              ]}
              minWidthClass="min-w-[820px]"
            />
          </div>
        </CollapsibleSection>

        <CollapsibleSection
          title={
            <span>
              미정산 잔액{" "}
              <span className="text-sm font-normal text-slate-500">{asOf} 기준</span>
            </span>
          }
          printAlways
          headerExtra={<div className="flex flex-wrap items-center gap-2 print:hidden">{excel("미정산 잔액")}</div>}
        >
          <div className="mt-4 space-y-3">
            <p className="text-sm text-slate-600">
              외상매출금 <span className="whitespace-nowrap font-semibold tabular-nums text-slate-900">{formatWon(sumOf(receivable, (c) => c.balance))}</span>
              ({receivable.length}곳) · 외상매입금{" "}
              <span className="whitespace-nowrap font-semibold tabular-nums text-slate-900">{formatWon(sumOf(payable, (c) => c.balance))}</span>(
              {payable.length}곳) — 기준일까지의 정산만 반영, 지난해 외상 포함.
            </p>
            <SortableSimpleTable headers={creditHeaders} rows={credit.map(creditCells)} leftCount={2} minWidthClass="min-w-[640px]" empty="남은 외상이 없습니다." />
          </div>
        </CollapsibleSection>
      </div>

      {popup && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-brand-ink/50 p-4 py-10 print:static print:bg-transparent print:p-0">
          <div className="w-full max-w-4xl rounded-2xl bg-white p-6 shadow-xl max-md:p-4 print:max-w-none print:rounded-none print:p-0 print:shadow-none">
            <TaxReviewPartnerPopup
              side={popup.side}
              name={popup.name}
              year={year}
              closeHref={closeHref}
              headers={detailHeaders}
              rows={popupDetail.map(detailCells(popup.side))}
              footer={[
                txt(`합계(${(popupRow?.count ?? 0).toLocaleString("ko-KR")}건)`),
                blank(),
                blank(),
                blank(),
                blank(),
                won(sumOf(popupDetail, (d) => d.supply)),
                won(sumOf(popupDetail, (d) => d.vat)),
                won(sumOf(popupDetail, (d) => d.total)),
              ]}
              summary={{
                count: popupRow?.count ?? 0,
                lines: popupDetail.length,
                total: popupRow?.total ?? 0,
                invoiceTotal: popupRow?.invoiceTotal ?? 0,
                otherTotal: popupRow?.otherTotal ?? 0,
              }}
            />
          </div>
        </div>
      )}
    </>
  );
}
