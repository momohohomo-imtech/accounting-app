import { createClient } from "@/lib/supabase/server";
import { one } from "@/lib/relations";
import { isLedgerVisible } from "@/lib/credit";
import type { CreditPayment, ExpenseCategory, Transaction } from "@/lib/types";
import { formatWon, formatDate } from "@/lib/format";
import { projectStatusLabel } from "@/lib/projectStatus";
import { ProjectReportActions } from "@/components/ProjectReportActions";
import { ProjectMemoProvider } from "@/components/ProjectMemoProvider";
import { ReportCloseButton } from "@/components/ReportCloseButton";
import { ReportMemoField } from "@/components/ReportMemoField";
import { ProjectPurchaseChartButton } from "@/components/ProjectPurchaseChartButton";
import { HANDLING_FEE_PCT } from "@/lib/handlingFee";
import { ProjectPurchaseTable } from "@/components/ProjectPurchaseTable";
import { resolveCategoryColor } from "@/lib/categoryColor";
import { ProjectAgencyPurchaseList } from "@/components/ProjectAgencyPurchaseList";
import { AttachmentList } from "@/components/AttachmentList";
import { SettlementFinalizedCheckbox } from "@/components/SettlementFinalizedCheckbox";
import { ContractAmountFlagCheckboxes } from "@/components/ContractAmountFlagCheckboxes";
import { ReportPrintChart } from "@/components/ReportPrintChart";
import { ReportChartProvider } from "@/components/ReportChartProvider";
import { ReportChartToggle } from "@/components/ReportChartToggle";
import { CollapsibleSection } from "@/components/CollapsibleSection";
import { fetchAllRows, fetchAllData, fetchAllRowsIn } from "@/lib/supabaseFetchAll";
import { purchaseCostOf } from "@/lib/vatBasis";
import { unsettledCreditPurchase } from "@/lib/projectProfit";
import { billedSalesByProject, projectReceipts, receivableOf, receivedSalesByProject } from "@/lib/expectedReceivable";
import {
  formatHeadcount,
  formatWorkDays,
  headcountForProjects,
  tripTotals,
  profitPerWorkDay,
  workDaySplitForProjects,
  workLogContentsByProjectDate,
  type TripDayRow,
} from "@/lib/tripLog";
import type { WorkLogTitleRow } from "@/lib/workLogSummary";
import { ProjectTripDetailTable } from "@/components/ProjectTripDetailTable";
import { ProjectReceiptsTable } from "@/components/ProjectReceiptsTable";
import { WorkCalendarButton } from "@/components/WorkCalendarButton";
import { workCalendarDays } from "@/lib/workCalendar";
import { getCurrentRole } from "@/lib/currentRole";

// ownOnly: 귀속 하위가 있는 어미 프로젝트를 하위 없이 자기 것만(프로젝트 목록에서 묶음을 펼친 어미 줄의 "보고서").
export async function ProjectProfitReport({
  projectId,
  closeHref,
  ownOnly = false,
}: {
  projectId: string;
  closeHref: string;
  ownOnly?: boolean;
}) {
  const supabase = await createClient();
  const { data: project } = await supabase.from("projects").select("*, sites(name)").eq("id", projectId).single();
  if (!project) return null;
  // 매입내역 체크칸·일괄 변경(11/11) — 바꿀 수 있는 관리자·직원만(역할 조회는 한 요청에 한 번 — 레이아웃과 같이 씀)
  const role = await getCurrentRole();
  const canBulkEdit = role === "admin" || role === "staff";

  const siteName = (one(project.sites) as { name: string } | undefined)?.name;
  const { data: parentProject } = project.parent_project_id
    ? await supabase.from("projects").select("name, project_code").eq("id", project.parent_project_id).single()
    : { data: null };

  // 귀속 하위 — 예전 3단 자료(하위의 하위)까지(프로젝트 목록 묶음 요약 줄·이익 예상과 같은 맨 위 어미 기준, 예전엔 바로 아래
  // 하위만이라 요약 줄과 합산 보고서 숫자가 달랐음). 하위가 있을 때만 그 아래를 한 번 더 찾고, 서로를 가리키는 잘못된 자료는
  // 이미 본 프로젝트를 건너뛰어 멈춤.
  const childRows: NonNullable<typeof project>[] = [];
  const seenIds = new Set([projectId]);
  for (let parentIds = [projectId], depth = 0; parentIds.length > 0 && depth < 5; depth++) {
    const { data: found } = await supabase.from("projects").select("*").in("parent_project_id", parentIds);
    const fresh = (found ?? []).filter((p) => !seenIds.has(p.id));
    fresh.forEach((p) => seenIds.add(p.id));
    childRows.push(...fresh);
    parentIds = fresh.map((p) => p.id);
  }
  const children = ownOnly ? [] : childRows;
  const group = [project, ...children];
  const groupIds = group.map((p) => p.id);

  // 작업일지(달력)에서 이 프로젝트(+귀속 하위 프로젝트)가 직접 선택된 날짜 수만 집계.
  // 작업일지 줄마다 현장뿐 아니라 프로젝트도 선택하게 바뀌기 전에 입력된 과거 항목은
  // project_id가 비어있어서 잡히지 않음 — 프로젝트를 선택하며 입력한 날부터 정확해짐.
  // 출장 날짜 줄(trip_log_days, 작업일지 팝업에서 "출장"을 체크한 날)로 근무일수를 사내·출장으로 나누고, 그날 적은
  // 사내·조공 인원을 출장 투입 인원으로 합산 — 090 SQL 전이라 표가 없으면 null(출장 0일, 출장 투입 인원 "-").
  // 아래 조회들은 서로 기다릴 필요가 없어서 한꺼번에 보낸다.
  const [
    workLogDateRows,
    tripDayRows,
    purchaseRowsRaw,
    salesRowsRaw,
    { data: agencyRows },
    { data: expenseCategories },
    { data: clientRows },
    { data: attachmentRows },
  ] = await Promise.all([
    // 내용(title 등)은 아래 "출장 내역"의 날짜별 작업 내용용 — 작업 집계와 같은 이어받기로 정함.
    fetchAllRows<WorkLogTitleRow>((from, to) =>
      supabase
        .from("work_logs")
        .select("log_date, site_id, project_id, title, sort_order, projects(name)")
        .in("project_id", groupIds)
        .order("id", { ascending: true })
        .range(from, to)
    ),
    fetchAllRows<TripDayRow>((from, to) =>
      supabase
        .from("trip_log_days")
        .select("id, project_id, work_date, staff_count, helper_count, equipment_used, equipment_place, equipment_hours, note")
        .in("project_id", groupIds)
        .order("id", { ascending: true })
        .range(from, to)
    ).catch(() => null),
    fetchAllRows<Transaction & { clients: { name: string } | null; expense_categories: ExpenseCategory | null }>((from, to) =>
      supabase
        .from("transactions")
        .select("*, clients(name), expense_categories(*)")
        .in("project_id", groupIds)
        .eq("type", "매입")
        .order("trans_date", { ascending: true })
        .order("id", { ascending: true })
        .range(from, to)
    ),
    // 받은 돈 내역 — 이 프로젝트(+귀속 하위)로 등록한 매출 계산서(선급금·중도금·잔금·기성금) 전부(기간 무관).
    fetchAllRows<
      Pick<
        Transaction,
        | "id"
        | "trans_date"
        | "type"
        | "payment_type"
        | "project_id"
        | "item_name"
        | "client_name_raw"
        | "sales_amount"
        | "sales_vat"
        | "purchase_amount"
        | "purchase_vat"
        | "tax_invoice_issued"
      > & {
        clients: { name: string } | { name: string }[] | null;
        expense_categories: ExpenseCategory | ExpenseCategory[] | null;
      }
    >((from, to) =>
      supabase
        .from("transactions")
        .select(
          "id, trans_date, type, payment_type, project_id, item_name, client_name_raw, sales_amount, sales_vat, purchase_amount, purchase_vat, tax_invoice_issued, clients(name), expense_categories(*)"
        )
        .in("project_id", groupIds)
        .eq("type", "매출")
        .order("trans_date", { ascending: true })
        .order("id", { ascending: true })
        .range(from, to)
    ),
    supabase
      .from("project_agency_purchases")
      .select("*, expense_categories(name, project_only, color)")
      .in("project_id", groupIds)
      .order("created_at", { ascending: true }),
    supabase.from("expense_categories").select("id, name, project_only, color").order("sort_order"),
    fetchAllData((from, to) => supabase.from("clients").select("name").order("name").order("id").range(from, to)),
    supabase
      .from("attachments")
      .select("id, file_name, mime_type, file_size, memo, storage_path")
      .in("project_id", groupIds)
      .order("created_at", { ascending: false }),
  ]);
  const workDays = workDaySplitForProjects(workLogDateRows, tripDayRows, groupIds);
  const headcount = headcountForProjects(tripDayRows, groupIds);
  // 근무일수 옆 "달력"(사내 노랑·출장 빨강 + 그날 투입 인원, 11/22) — 근무일수와 같은 날짜들
  const calendarDays = workCalendarDays(workLogDateRows, tripDayRows, groupIds);

  // 출장 내역(출장 업무 내역서와 같은 날짜 줄) — 귀속 하위까지 묶은 보고서면 어느 프로젝트 출장인지도 같이.
  const projectLabelById = new Map(group.map((p) => [p.id, p.project_code ? `${p.project_code} ${p.name}` : p.name]));
  const contentsByKey = workLogContentsByProjectDate(workLogDateRows);
  const tripDetailRows = (tripDayRows ?? [])
    .map((d) => ({
      ...d,
      contents: contentsByKey.get(`${d.project_id}|${d.work_date}`) ?? "",
      projectLabel: projectLabelById.get(d.project_id) ?? "",
    }))
    .sort((a, b) => a.work_date.localeCompare(b.work_date) || a.projectLabel.localeCompare(b.projectLabel));
  const tripDetailTotals = tripTotals(tripDetailRows);
  const tripDetailMultiProject = new Set(tripDetailRows.map((d) => d.project_id)).size > 1;
  const clientNames = (clientRows ?? []).map((c) => c.name);

  // 외상(미완납)은 완납 전까지 장부에서 제외 — 대시보드·보고서와 동일한 기준.
  // 정산 이력은 회사 전체가 아니라 이 프로젝트의 외상 매입·매출 건 것만 가져온다(매출은 받은 돈 내역의 입금 상태용).
  const creditIds = [...purchaseRowsRaw, ...salesRowsRaw].filter((t) => t.payment_type === "credit").map((t) => t.id);
  // 외상이 많은 프로젝트도 요청 주소가 너무 길어지지 않게 나눠 조회(fetchAllRowsIn).
  const creditPayments = creditIds.length
    ? await fetchAllRowsIn<CreditPayment>(creditIds, (ids, from, to) =>
        supabase
          .from("credit_payments")
          .select("*")
          .in("transaction_id", ids)
          .order("id", { ascending: true })
          .range(from, to)
      )
    : [];
  const purchaseRows = purchaseRowsRaw.filter((t) => isLedgerVisible(t, creditPayments));

  const attachments = await Promise.all(
    (attachmentRows ?? []).map(async (a) => {
      const { data: signed } = await supabase.storage.from("project-files").createSignedUrl(a.storage_path, 3600);
      return {
        id: a.id,
        file_name: a.file_name,
        mime_type: a.mime_type,
        file_size: a.file_size,
        memo: a.memo,
        url: signed?.signedUrl ?? null,
      };
    })
  );

  const rows = purchaseRows;
  // 발주액·대행구매액이 부가세 제외라, 이익 계산용 매입도 공급가(부가세 제외) 합계로 맞춘다.
  // 개별 매입 행(아래 표)은 실제 지출한 부가세 포함 금액 그대로 보여줌.
  const purchaseTotal = rows.reduce((s, t) => s + purchaseCostOf(t), 0);
  const agencyTotal = (agencyRows ?? []).reduce((s, a) => s + a.amount, 0);

  const categoryBreakdown = (() => {
    const map = new Map<string, number>();
    for (const t of rows) {
      const name = (one(t.expense_categories) as { name: string } | null)?.name ?? "미분류";
      map.set(name, (map.get(name) ?? 0) + purchaseCostOf(t));
    }
    for (const a of agencyRows ?? []) {
      const name = (one(a.expense_categories) as { name: string } | null)?.name ?? "미분류";
      map.set(name, (map.get(name) ?? 0) + a.amount);
    }
    return Array.from(map.entries())
      .map(([name, amount]) => ({ name, amount }))
      .sort((a, b) => b.amount - a.amount);
  })();
  const quoteTotal = group.reduce((s, p) => s + (p.quote_amount ?? 0), 0);
  const contractTotal = group.reduce((s, p) => s + (p.contract_amount ?? 0), 0);
  // 이익금 = 발주액 - 매입합계 - 대행구매액(부속비·수수료 등 전부 여기에 품목으로 기록).
  // 수주액은 더 이상 이익 계산에 안 쓰고 참고용(예상금액/최소금액 표시 등)으로만 남겨둠.
  // gap/otherDeduction은 "수주액이 발주액-대행구매액과 실제로 맞는지" 확인용 참고치일 뿐임.
  const gap = quoteTotal - contractTotal;
  const otherDeduction = gap - agencyTotal;
  const profit = quoteTotal ? quoteTotal - purchaseTotal - agencyTotal : null;
  // 이익율은 발주액 대비 비율
  const margin = quoteTotal && profit !== null ? (profit / quoteTotal) * 100 : null;
  // 근무일당 이익금 = 이익금 ÷ 총 근무일수(위 "근무일수"의 총 — 작업일지 날짜, 같은 날은 하루, 11/13 사용자 요청 "근무일 대비 이익금")
  const profitPerDay = profitPerWorkDay(profit, workDays.total);
  // 외상 미정산(완납 전) 매입은 위 매입 합계·이익금에서 빠져 있음 — 따로 합산해서 보여주고, 이익금에서 뺀
  // 금액을 노란 글씨로(사용자 요청). 정산되면 매입 합계로 옮겨 가서 두 번 빠지지 않음.
  const unsettled = unsettledCreditPurchase(purchaseRowsRaw, creditPayments);
  const profitAfterUnsettled = profit !== null ? profit - unsettled.cost : null;
  // 남은 금액을 다 받아도 남는 최종 손익(외상 미정산 매입이 있으면 그것까지 뺀 것) — 이익금이 마이너스인데 남은 금액이 양수라 헷갈린다는
  // 사용자 문의(11/4)로 남은 금액 아래에 "다 받아도 이익금 −○원" 한 줄.
  const finalProfit = unsettled.count > 0 && profitAfterUnsettled !== null ? profitAfterUnsettled : profit;
  // 기타 공제 = 발주액 − 수주액(실수령액) − 대행구매액(수주액과 맞춰 보는 확인용, 계산에는 안 씀). 수주액이 없으면 의미가 없어 "-",
  // 수주액이 발주액 − 대행구매액보다 크면 음수라 예전엔 "--○원"처럼 빼기표가 두 번 붙었음 → "-"로 두고 수주액 칸 아래 설명.
  const otherDeductionLabel = contractTotal === 0 || otherDeduction <= 0 ? "-" : `-${formatWon(otherDeduction)}`;
  // 그래프·보고서 상단 참고용 — 발주액의 25%를 이윤+잡비로 가정했을 때 금액(실제 이익금/이익율
  // 계산에는 영향 없는 순수 표시용 수치).
  const handlingFeeAmount = quoteTotal > 0 ? Math.round((quoteTotal * HANDLING_FEE_PCT) / 100) : 0;
  // 받은 돈(선급금·중도금·잔금) — 요약은 대시보드 수금 예정액과 같은 기준(공급가액, lib/expectedReceivable.ts). 남은 금액(미수)은
  // 프로젝트 목록 미수 금액 칸·보고서 메뉴와 같은 receivableOf(진행중·공사 완료·수금 대기만, 아니면 "-").
  const receipts = projectReceipts(salesRowsRaw, creditPayments, quoteTotal, agencyTotal);
  const agencyByProject = new Map<string, number>();
  for (const a of agencyRows ?? []) agencyByProject.set(a.project_id, (agencyByProject.get(a.project_id) ?? 0) + a.amount);
  const receivable = receivableOf(
    group,
    agencyByProject,
    receivedSalesByProject(salesRowsRaw, creditPayments),
    billedSalesByProject(salesRowsRaw)
  );
  const receivableLabel = !receivable ? "-" : receivable.quote === 0 ? "발주액 미입력" : formatWon(receivable.amount);
  const projectLabelOf = (id: string | null) => (id ? projectLabelById.get(id) ?? "" : "");
  const receiptRows = receipts.lines.map((l) => ({
    id: l.row.id,
    date: l.row.trans_date,
    item: l.row.item_name ?? "-",
    projectLabel: projectLabelOf(l.row.project_id),
    client: one(l.row.clients)?.name ?? l.row.client_name_raw ?? "-",
    total: l.total,
    received: l.received,
    status: l.status,
    paidDate: l.paidDate,
    taxInvoice: Boolean(l.row.tax_invoice_issued),
  }));
  const RECEIPT_STATUS_LABEL = { received: "입금 완료", partial: "일부 입금", waiting: "입금 대기" } as const;
  const receiptExportRows: (string | number)[][] = receiptRows.map((r) => [
    formatDate(r.date),
    r.client,
    `${r.item} (${RECEIPT_STATUS_LABEL[r.status]}${r.paidDate ? ` ${formatDate(r.paidDate)}` : ""}${
      r.status === "partial" ? ` · 받은 돈 ${formatWon(r.received)}` : ""
    })`,
    r.total,
  ]);

  const exportRows = rows.map((t) => [
    formatDate(t.trans_date),
    t.clients?.name ?? t.client_name_raw ?? "-",
    t.item_name ?? "-",
    t.purchase_amount + t.purchase_vat,
  ]);

  const agencyExportRows: [string, number][] = (agencyRows ?? []).map((a) => {
    let label = a.item_name ?? "-";
    if (a.client_name) label += ` - ${a.client_name}`;
    if (a.memo) label += ` (${a.memo})`;
    return [label, a.amount];
  });

  const summaryRows: [string, string | number][] = [
    ["발주액 (원청 발주금액)", formatWon(quoteTotal)],
    ["대행구매액", `-${formatWon(agencyTotal)}`],
    ["기타 공제 (수수료 등)", otherDeductionLabel],
    [
      `수주액 (실수령액)${project.contract_amount_estimated ? " - 예상금액" : project.contract_amount_minimum ? " - 최소금액 산정액" : ""}`,
      formatWon(contractTotal),
    ],
    ["매입 합계 (부가세 제외)", `-${formatWon(purchaseTotal)}`],
    ...(unsettled.count > 0
      ? ([[`외상 미정산분 (부가세 제외, ${unsettled.count}건, 매입 합계 미포함)`, `-${formatWon(unsettled.cost)}`]] as [
          string,
          string,
        ][])
      : []),
    ["이익금", profit === null ? "발주액 미입력" : formatWon(profit)],
    ...(unsettled.count > 0 && profitAfterUnsettled !== null
      ? ([["이익금 − 외상 미정산분", formatWon(profitAfterUnsettled)]] as [string, string][])
      : []),
    ["이익율", margin === null ? "-" : `${margin.toFixed(2)}%`],
    [`근무일당 이익금 (총 근무일 ${workDays.total}일)`, profitPerDay === null ? "-" : formatWon(profitPerDay)],
    ["받은 금액 (부가세 제외)", formatWon(receipts.received)],
    ["남은 금액 (받을 금액, 부가세 제외)", receivableLabel],
    ...(receivable && receivable.quote > 0 && receivable.amount > 0 && finalProfit !== null && finalProfit < 0
      ? ([["남은 금액을 다 받아도 이익금", formatWon(finalProfit)]] as [string, string][])
      : []),
  ];

  const parentLabel = parentProject
    ? `${parentProject.project_code ? `${parentProject.project_code} ` : ""}${parentProject.name}`
    : null;

  const workDaysLine = `근무일수: ${formatWorkDays(workDays)}`;
  const infoLines = [
    `현장: ${siteName ?? "-"}    상태: ${projectStatusLabel(project.status)}`,
    `기간: ${formatDate(project.start_date)} ~ ${formatDate(project.end_date)}    발주서일자: ${formatDate(project.order_date)}`,
    workDaysLine,
    `출장 투입 인원: ${formatHeadcount(headcount)}`,
    ...(parentLabel ? [`귀속 프로젝트: ${parentLabel}`] : []),
  ];

  return (
    <ProjectMemoProvider
      projectId={project.id}
      initialMemo={project.memo ?? ""}
      closeHref={closeHref}
      label={`${project.project_code ? `${project.project_code} ` : ""}${project.name} 메모`}
    >
    <ReportChartProvider>
    <div className="flex flex-col gap-4 print:gap-2 print:text-[11px] print:leading-snug">
      <div className="order-1 flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="tabular-nums text-sm text-slate-400 print:text-xs">{project.project_code ?? "-"}</p>
          <h2 className="text-lg font-semibold text-slate-900 print:text-base">
            {project.name}
            {children.length > 0 && (
              <span className="ml-2 text-sm font-semibold text-red-600">
                (귀속 하위: {children.map((c) => `${c.project_code ? `${c.project_code} ` : ""}${c.name}`).join(", ")})
              </span>
            )}
            {ownOnly && childRows.length > 0 && (
              <span className="ml-2 text-sm font-semibold text-slate-500">
                (이 프로젝트만 — 귀속 하위 {childRows.length}건 제외)
              </span>
            )}
            {parentLabel && <span className="ml-2 text-sm font-semibold text-red-600">(귀속 상위: {parentLabel})</span>}
          </h2>
          <div className="mt-1 flex flex-wrap gap-x-4 gap-y-0.5 text-xs text-slate-500 print:text-[10px]">
            {infoLines.map((line) => (
              <span key={line}>
                {line}
                {line === workDaysLine && (
                  <WorkCalendarButton title={`${project.project_code ?? ""} ${project.name}`.trim()} days={calendarDays} />
                )}
              </span>
            ))}
          </div>
        </div>
        {/* flex-wrap: 휴대폰에서 버튼이 한 줄에 다 안 들어가 맨 끝 "닫기"가 화면 밖으로 잘리던 것 */}
        <div className="flex flex-wrap items-center gap-2 print:hidden">
          <ProjectPurchaseChartButton
            data={categoryBreakdown}
            title={`${project.project_code ?? ""} ${project.name}`.trim()}
            quoteTotal={quoteTotal}
            contractTotal={contractTotal}
            profit={profit}
            margin={margin}
          />
          <ReportChartToggle />
          <ProjectReportActions
            filename={`${project.project_code ?? project.name}_손익보고서`}
            title={`${project.project_code ?? ""} ${project.name}`.trim()}
            infoLines={infoLines}
            exportRows={exportRows}
            agencyExportRows={agencyExportRows}
            receiptExportRows={receiptExportRows}
            summaryRows={summaryRows}
          />
          <ReportCloseButton />
        </div>
      </div>

      {group.length > 1 && (
        <div className="order-1 print:order-1 rounded-lg border border-slate-200 p-3 print:rounded-none print:border-0 print:border-t print:border-b print:border-slate-300 print:p-0 print:py-1">
          <p className="mb-1 text-xs font-medium text-slate-500 print:text-[9px]">
            합산된 프로젝트 (아래 항목의 발주액·수주액을 모두 더한 값이 이 보고서의 합계입니다)
          </p>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[400px] text-sm print:text-[10px]">
              <thead>
                <tr className="border-b border-slate-200 text-left text-slate-500">
                  <th className="pb-1 pr-4">프로젝트</th>
                  <th className="pb-1 pr-4 text-right">발주액</th>
                  <th className="pb-1 text-right">수주액</th>
                </tr>
              </thead>
              <tbody>
                {group.map((p) => (
                  <tr key={p.id} className="border-b border-slate-100 last:border-0">
                    <td className="py-1 pr-4 text-slate-700">
                      {p.project_code ? `${p.project_code} ` : ""}
                      {p.name}
                      {p.id === project.id && <span className="ml-1 text-xs text-slate-400 print:text-[8px]">(본 프로젝트)</span>}
                    </td>
                    <td className="py-1 pr-4 text-right tabular-nums text-slate-700">{formatWon(p.quote_amount ?? 0)}</td>
                    <td className="py-1 text-right tabular-nums text-slate-700">{formatWon(p.contract_amount ?? 0)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="order-5 print:order-2 grid grid-cols-2 gap-3 border-t border-slate-100 pt-4 sm:grid-cols-3 md:grid-cols-4 print:grid-cols-4 print:gap-2 print:border-b print:pt-2 print:pb-2 print:break-inside-avoid">
        <div>
          <p className="text-xs text-slate-500 print:text-[9px]">발주액 (원청 발주금액)</p>
          <p className="tabular-nums text-sm font-bold whitespace-nowrap text-slate-900 print:text-xs">{formatWon(quoteTotal)}</p>
        </div>
        <div>
          <p className="text-xs text-slate-500 print:text-[9px]">대행구매액</p>
          <p className="tabular-nums text-sm font-bold whitespace-nowrap text-slate-500 print:text-xs">-{formatWon(agencyTotal)}</p>
        </div>
        <div>
          <p className="text-xs text-slate-500 print:text-[9px]">기타 공제 (수수료 등)</p>
          <p className="tabular-nums text-sm font-bold whitespace-nowrap text-slate-500 print:text-xs">{otherDeductionLabel}</p>
          {contractTotal === 0 && <p className="mt-0.5 text-[11px] text-slate-400 print:text-[8px]">수주액 미입력</p>}
        </div>
        <div>
          <p className="text-xs text-slate-500 print:text-[9px]">
            수주액 (실수령액)
            {project.contract_amount_estimated && <span className="ml-1 text-red-600">예상</span>}
            {project.contract_amount_minimum && <span className="ml-1 text-green-600">최소</span>}
          </p>
          <p
            className={`tabular-nums text-sm font-bold whitespace-nowrap print:text-xs ${
              project.contract_amount_estimated
                ? "text-red-600"
                : project.contract_amount_minimum
                  ? "text-green-600"
                  : "text-slate-900"
            }`}
          >
            {formatWon(contractTotal)}
          </p>
          {contractTotal > 0 && otherDeduction !== 0 && (
            <p className="mt-0.5 text-[11px] text-amber-600 print:text-[8px]">
              발주액-대행구매액 기준 예상 {formatWon(quoteTotal - agencyTotal)} (수주액이 {formatWon(Math.abs(otherDeduction))}{" "}
              {otherDeduction < 0 ? "많음" : "적음"})
            </p>
          )}
        </div>
        <div>
          <p className="text-xs text-slate-500 print:text-[9px]">매입 합계 (부가세 제외)</p>
          <p className="tabular-nums text-sm font-bold whitespace-nowrap text-slate-500 print:text-xs">-{formatWon(purchaseTotal)}</p>
        </div>
        {unsettled.count > 0 && (
          <div>
            <p className="text-xs text-slate-500 print:text-[9px]">외상 미정산분 (부가세 제외)</p>
            <p className="tabular-nums text-sm font-bold whitespace-nowrap text-slate-500 print:text-xs">-{formatWon(unsettled.cost)}</p>
            <p className="mt-0.5 text-[11px] text-slate-400 print:text-[8px]">{unsettled.count}건 · 매입 합계·이익금 미포함</p>
          </div>
        )}
        <div>
          <p className="text-xs text-slate-500 print:text-[9px]">이익금</p>
          <p className={`tabular-nums text-sm font-bold whitespace-nowrap print:text-xs ${profit === null ? "text-slate-400" : profit >= 0 ? "text-slate-900" : "text-red-600"}`}>
            {profit === null ? "발주액 미입력" : formatWon(profit)}
          </p>
          {unsettled.count > 0 && profitAfterUnsettled !== null && (
            <div className="mt-0.5 text-yellow-600">
              <p className="text-[11px] leading-tight print:text-[8px]">− 외상 미정산분</p>
              <p className="tabular-nums text-sm font-bold whitespace-nowrap print:text-xs">{formatWon(profitAfterUnsettled)}</p>
            </div>
          )}
        </div>
        <div>
          <p className="text-xs text-slate-500 print:text-[9px]">이익율</p>
          <p className={`tabular-nums text-sm font-bold whitespace-nowrap print:text-xs ${margin === null ? "text-slate-400" : margin >= 0 ? "text-slate-900" : "text-red-600"}`}>
            {margin === null ? "-" : `${margin.toFixed(2)}%`}
          </p>
        </div>
        <div>
          <p className="text-xs text-slate-500 print:text-[9px]">근무일당 이익금</p>
          <p
            className={`tabular-nums text-sm font-bold whitespace-nowrap print:text-xs ${
              profitPerDay === null ? "text-slate-400" : profitPerDay >= 0 ? "text-slate-900" : "text-red-600"
            }`}
          >
            {profitPerDay === null ? "-" : formatWon(profitPerDay)}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-400 print:text-[8px]">
            {workDays.total > 0 ? `이익금 ÷ 총 근무일 ${workDays.total.toLocaleString("ko-KR")}일` : "작업일지 근무일 없음"}
          </p>
        </div>
        <div>
          <p className="text-xs text-slate-500 print:text-[9px]">이윤+잡비 ({HANDLING_FEE_PCT}%, 참고용)</p>
          <p className="tabular-nums text-sm font-bold whitespace-nowrap text-slate-900 print:text-xs">{formatWon(handlingFeeAmount)}</p>
        </div>
        <div>
          <p className="text-xs text-slate-500 print:text-[9px]">받은 금액 (부가세 제외)</p>
          <p className="tabular-nums text-sm font-bold whitespace-nowrap text-slate-900 print:text-xs">{formatWon(receipts.received)}</p>
          <p className="mt-0.5 text-[11px] text-slate-400 print:text-[8px]">
            실제 입금 {formatWon(receipts.receivedActual)} (부가세 포함)
          </p>
        </div>
        <div>
          <p className="text-xs text-slate-500 print:text-[9px]">남은 금액 (받을 금액, 부가세 제외)</p>
          <p
            className={`tabular-nums text-sm font-bold whitespace-nowrap print:text-xs ${
              receivable && receivable.quote > 0 ? "text-slate-900" : "text-slate-400"
            }`}
          >
            {receivableLabel}
          </p>
          {receivable && receivable.quote > 0 ? (
            <p className="mt-0.5 text-[11px] text-slate-400 print:text-[8px]">
              입금 대기 {formatWon(receivable.waiting)} · 계산서 미발행 {formatWon(receivable.unbilled)}
              {receivable.amount > 0 && ` · 부가세 포함 약 ${formatWon(Math.round(receivable.amount * 1.1))}`}
            </p>
          ) : (
            !receivable && (
              <p className="mt-0.5 text-[11px] text-slate-400 print:text-[8px]">진행중·공사 완료·수금 대기 프로젝트만 계산</p>
            )
          )}
          {/* 계산서 초과(12/31 사용자 결정 "안내만") — 끊은 계산서가 수주예상액보다 많으면 그 차액은 남은 금액·수금 예정액에 안 들어감. */}
          {receivable && receivable.overBilled > 0 && (
            <p className="mt-0.5 text-[11px] font-semibold text-amber-700 print:text-[8px]">
              계산서가 수주예상액보다 {formatWon(receivable.overBilled)} 많음 — 발주액 확인(차액은 남은 금액에 미포함)
            </p>
          )}
          {receivable && receivable.quote > 0 && receivable.amount > 0 && finalProfit !== null && finalProfit < 0 && (
            <p className="mt-0.5 text-[11px] font-semibold text-red-600 print:text-[8px]">
              다 받아도 이익금 {formatWon(finalProfit)}
              {unsettled.count > 0 && " (외상 미정산 매입 포함)"}
            </p>
          )}
        </div>
      </div>

      <CollapsibleSection title="매입내역 · 대행구매액" defaultOpen printAlways bare className="order-2 print:order-3">
        <div className="space-y-4">
          <ProjectPurchaseTable
            canEdit={canBulkEdit}
            rows={purchaseRowsRaw.map((t) => {
              const category = one(t.expense_categories) as { name: string; project_only: boolean; color: string | null } | null;
              return {
                id: t.id,
                date: t.trans_date,
                vendor: t.clients?.name ?? t.client_name_raw ?? "-",
                item: t.item_name ?? "-",
                category: category?.name ?? "미분류",
                categoryColor: category ? resolveCategoryColor(category) : undefined,
                amount: t.purchase_amount + t.purchase_vat,
                unsettled: !isLedgerVisible(t, creditPayments),
              };
            })}
          />
          {purchaseRowsRaw.some((t) => !isLedgerVisible(t, creditPayments)) && (
            <p className="text-xs text-amber-600">
              &quot;외상 미정산&quot; 항목은 참고용 표시이며, 정산 전까지 매입 합계·이익금 계산에는 포함되지 않습니다. 합계는
              요약의 &quot;외상 미정산분&quot;, 이를 뺀 이익금은 이익금 아래 노란 글씨로 보입니다.
            </p>
          )}

          <div className="print:mt-2 print:border-t print:border-slate-400 print:pt-2">
            <ProjectAgencyPurchaseList
              projectId={project.id}
              quoteAmount={project.quote_amount}
              categories={expenseCategories ?? []}
              clientNames={clientNames}
              items={(agencyRows ?? []).map((a) => {
                const category = one(a.expense_categories) as { name: string; project_only: boolean; color: string | null } | null;
                return {
                  id: a.id,
                  item_name: a.item_name,
                  amount: a.amount,
                  category_id: a.category_id,
                  category_name: category?.name ?? null,
                  category_color: category ? resolveCategoryColor(category) : undefined,
                  memo: a.memo,
                  client_name: a.client_name,
                };
              })}
            />
          </div>
        </div>
      </CollapsibleSection>

      <div className="order-6 print:order-5 border-t border-slate-100 pt-4 space-y-3 print:break-inside-avoid">
        <div className="flex flex-wrap items-center gap-4">
          <SettlementFinalizedCheckbox projectId={project.id} initialChecked={Boolean(project.settlement_finalized)} />
          <ContractAmountFlagCheckboxes
            projectId={project.id}
            initialEstimated={Boolean(project.contract_amount_estimated)}
            initialMinimum={Boolean(project.contract_amount_minimum)}
          />
        </div>
        <ReportMemoField />
      </div>

      <div className="order-7 print:order-6 print:break-inside-avoid">
        <ReportPrintChart data={categoryBreakdown} quoteTotal={quoteTotal} />
      </div>

      {/* 받은 돈 내역 — 기본은 접힘(위 요약 칸에 받은 금액·남은 금액), 펼친 채로 인쇄하면 같이 나옴(출장 내역과 같게). */}
      <CollapsibleSection
        title={`받은 돈 내역 (선급금·중도금·잔금 계산서 ${receiptRows.length}건)`}
        bare
        className="order-5 print:order-3"
      >
        {receiptRows.length > 0 ? (
          <div className="space-y-2">
            <ProjectReceiptsTable rows={receiptRows} showProject={group.length > 1} />
            <p className="text-xs text-slate-500 print:text-[9px]">
              받은 돈·계산서 금액은 부가세 포함. 위 요약의 받은 금액·남은 금액은 발주액과 같은 부가세 제외 기준이고, 대시보드
              수금 예정액·프로젝트 목록 미수 금액과 같은 계산입니다(남은 금액 = 수주예상액 {formatWon(receipts.expected)} − 받은 금액,
              진행중·공사 완료·수금 대기 프로젝트만). 일부만 입금된 계산서는 다 받을 때까지 받은 금액에 넣지 않습니다.
            </p>
            {receipts.billed > receipts.expected && quoteTotal > 0 && (
              <p className="text-xs text-amber-600 print:text-[9px]">
                발행한 계산서 합계(부가세 제외 {formatWon(receipts.billed)})가 수주예상액보다 많습니다 — 추가 공사가 있었다면 발주액을
                확인해 주세요.
              </p>
            )}
          </div>
        ) : (
          <p className="text-sm text-slate-400">
            이 프로젝트로 등록된 매출(계산서)이 없습니다. 선급금·중도금·잔금은 세금계산서를 발행할 때마다 프로젝트를 골라 매출로
            등록하면 여기에 보입니다.
          </p>
        )}
      </CollapsibleSection>

      {tripDetailRows.length > 0 && (
        // 기본은 접힘 — 펼친 채로 인쇄하면 손익 보고서에 같이 나옴(늘 넣으면 출장이 많은 프로젝트는 인쇄가 길어짐).
        <CollapsibleSection
          title={`출장 내역 (${tripDetailTotals.days}일${tripDetailTotals.people ? ` · 연인원 ${tripDetailTotals.people}명` : ""})`}
          bare
          className="order-3 print:order-4"
        >
          <ProjectTripDetailTable rows={tripDetailRows} showProject={tripDetailMultiProject} />
        </CollapsibleSection>
      )}

      <CollapsibleSection title="첨부파일 (사양서·도면·사진 등)" defaultOpen printAlways bare className="order-4 print:order-7">
        <AttachmentList projectId={project.id} items={attachments} title="" />
      </CollapsibleSection>
    </div>
    </ReportChartProvider>
    </ProjectMemoProvider>
  );
}
