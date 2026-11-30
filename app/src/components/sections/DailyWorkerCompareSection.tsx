import { createClient } from "@/lib/supabase/server";
import { one } from "@/lib/relations";
import { isLedgerVisible } from "@/lib/credit";
import { formatWon } from "@/lib/format";
import { cx } from "@/lib/cx";
import { parseMonthRange } from "@/lib/monthRange";
import { nowKst } from "@/lib/kstDate";
import { fetchAllRows, fetchAllCreditPayments } from "@/lib/supabaseFetchAll";
import { pickUsageRows } from "@/lib/dailyWorkerUsage";
import { compareDailyWorkerUsage, diffText, monthRangeDates, NON_OFFICE_LABEL, NO_OFFICE_LABEL, type CompareRow } from "@/lib/dailyWorkerCompare";
import { CollapsibleSection } from "@/components/CollapsibleSection";
import { DailyWorkerCompareFilter } from "@/components/DailyWorkerCompareFilter";
import { SortableSimpleTable, type SortableCell } from "@/components/SortableSimpleTable";

// 일용직 관리 "사용내역 비교" 탭(11/30 사용자 요청 "일용직 사용내역과 세무사 제출용 내역의 차이를 보고 싶어요" + "달 지정해서요 예를 들어 9-11월",
// DB 변경 없음) — 고른 기간의 매입장 인력사무소 매입(일용직 사용내역 탭과 같은 기준)과 세무사 제출용 사용내역서(등록한 근로자·일급)를 달마다·
// 인력사무소마다 나란히, 차이 = 공급가액 − 일급 합계. 숫자를 누르면 그 달의 사용내역·사용내역서 탭으로. 보기만 함. 계산은 lib/dailyWorkerCompare.ts.
// 일용직 관리는 개인정보 화면이라 조회 전용·세무사 계정은 미들웨어가 막음(관리자·직원만).

type UsageTxRow = {
  id: string;
  payment_type: string;
  type: string;
  trans_date: string;
  item_name: string | null;
  note1: string | null;
  note2: string | null;
  sales_amount: number;
  sales_vat: number;
  purchase_amount: number;
  purchase_vat: number;
  client_name_raw: string | null;
  clients: { name: string } | { name: string }[] | null;
};

type LogRow = {
  id: string;
  use_date: string;
  daily_worker_id: string;
  daily_wage: number | null;
  daily_workers: { office_id: string | null } | { office_id: string | null }[] | null;
};

const HEADERS = ["매입장 건수", "매입장 공급가액", "매입장 합계(부가세 포함)", "사용내역서 인원", "사용내역서 일수", "일급 합계", "차이"];

function diffCell(diff: number): SortableCell {
  return {
    text: diff === 0 ? "0원" : `${diff > 0 ? "+" : "−"}${formatWon(Math.abs(diff))}`,
    value: diff,
    className: diff === 0 ? "text-emerald-700" : diff > 0 ? "font-semibold text-amber-700" : "font-semibold text-red-600",
  };
}

function numberCells(r: CompareRow, links: { ledger?: string; wage?: string } = {}): SortableCell[] {
  return [
    { text: `${r.ledgerCount.toLocaleString("ko-KR")}건`, value: r.ledgerCount },
    { text: formatWon(r.ledgerSupply), value: r.ledgerSupply, ...(links.ledger && r.ledgerCount > 0 ? { href: links.ledger, scroll: true } : {}) },
    { text: formatWon(r.ledgerTotal), value: r.ledgerTotal },
    { text: `${r.workers.toLocaleString("ko-KR")}명`, value: r.workers },
    {
      text: `${r.workDays.toLocaleString("ko-KR")}일${r.wageMissing ? ` (일급 없음 ${r.wageMissing.toLocaleString("ko-KR")})` : ""}`,
      value: r.workDays,
    },
    { text: formatWon(r.wageTotal), value: r.wageTotal, ...(links.wage && r.workDays > 0 ? { href: links.wage, scroll: true } : {}) },
    diffCell(r.diff),
  ];
}

export async function DailyWorkerCompareSection({ year, months }: { year?: string; months?: string }) {
  const { year: currentYear, month: currentMonth } = nowKst();
  const selectedYear = year && /^\d{4}$/.test(year) ? Number(year) : currentYear;
  // 처음엔 올해 1월 ~ 이번 달(지난 해는 1~12월)
  const range = months ? parseMonthRange(months) : selectedYear === currentYear ? parseMonthRange(`1-${currentMonth}`) : parseMonthRange("1-12");
  const { start, end, label } = range;

  const supabase = await createClient();
  const { from, to } = monthRangeDates(selectedYear, start, end);
  const [{ data: offices, error: officeError }, txRaw, creditPayments, logsRaw, { data: firstTx }, { data: firstLog }] = await Promise.all([
    supabase.from("daily_worker_offices").select("id, name"),
    fetchAllRows<UsageTxRow>((f, t) =>
      supabase
        .from("transactions")
        .select(
          "id, payment_type, type, trans_date, item_name, note1, note2, sales_amount, sales_vat, purchase_amount, purchase_vat, client_name_raw, clients(name)"
        )
        .eq("type", "매입")
        .gte("trans_date", from)
        .lte("trans_date", to)
        .order("trans_date", { ascending: true })
        .order("id", { ascending: true })
        .range(f, t)
    ),
    fetchAllCreditPayments(supabase),
    fetchAllRows<LogRow>((f, t) =>
      supabase
        .from("daily_worker_usage_logs")
        .select("id, use_date, daily_worker_id, daily_wage, daily_workers(office_id)")
        .gte("use_date", from)
        .lte("use_date", to)
        .order("use_date", { ascending: true })
        .order("id", { ascending: true })
        .range(f, t)
    ),
    supabase.from("transactions").select("trans_date").order("trans_date", { ascending: true }).limit(1),
    supabase.from("daily_worker_usage_logs").select("use_date").order("use_date", { ascending: true }).limit(1),
  ]);
  if (officeError) throw new Error(`인력사무소 목록을 불러오지 못했습니다: ${officeError.message}`);

  const officeNames = new Set((offices ?? []).map((o) => o.name as string));
  const officeById = new Map((offices ?? []).map((o) => [o.id as string, o.name as string]));
  const toInput = (t: UsageTxRow) => ({ ...t, client_name: one(t.clients)?.name ?? null, project_name: null });
  // 정산 전 외상은 일용직 사용내역 탭처럼 뺌 — 빠진 만큼은 아래 기준 설명에
  const visibleTx = txRaw.filter((t) => isLedgerVisible(t, creditPayments));
  const ledger = pickUsageRows(visibleTx.map(toInput), officeNames);
  const pendingCredit = pickUsageRows(
    txRaw.filter((t) => !isLedgerVisible(t, creditPayments)).map(toInput),
    officeNames
  );
  // 사용내역서와 같게 — 근로자를 못 찾는 기록은 뺌
  const logs = logsRaw.flatMap((l) => {
    const worker = one(l.daily_workers);
    if (!worker) return [];
    return [{ use_date: l.use_date, daily_worker_id: l.daily_worker_id, daily_wage: l.daily_wage, office_name: worker.office_id ? officeById.get(worker.office_id) ?? null : null }];
  });
  const { months: monthRows, offices: officeRows, total } = compareDailyWorkerUsage({ ledger, logs, year: selectedYear, startMonth: start, endMonth: end });

  const firstYear = Math.min(
    currentYear,
    firstTx?.[0]?.trans_date ? Number(String(firstTx[0].trans_date).slice(0, 4)) : currentYear,
    firstLog?.[0]?.use_date ? Number(String(firstLog[0].use_date).slice(0, 4)) : currentYear
  );
  const years = Array.from({ length: currentYear - firstYear + 1 }, (_, i) => currentYear - i);
  if (!years.includes(selectedYear)) years.unshift(selectedYear);
  years.sort((a, b) => b - a);

  const monthNum = (key: string) => Number(key.slice(5, 7));
  const monthTableRows = monthRows.map((r) => [
    { text: r.label, value: monthNum(r.key) },
    ...numberCells(r, {
      ledger: `/daily-workers?tab=usage&year=${selectedYear}&months=${monthNum(r.key)}-${monthNum(r.key)}`,
      wage: `/daily-workers?tab=tax&year=${selectedYear}&month=${monthNum(r.key)}`,
    }),
  ]);
  const officeTableRows = officeRows.map((r) => [
    // 정렬값 앞에 순서 숫자 — 인력사무소(이름순) 다음 소속 사무소 없음, 인력사무소 아님
    { text: r.label, value: `${r.label === NON_OFFICE_LABEL ? 2 : r.label === NO_OFFICE_LABEL ? 1 : 0}${r.label}` },
    ...numberCells(r, {
      ledger:
        r.label === NON_OFFICE_LABEL || r.label === NO_OFFICE_LABEL
          ? undefined
          : `/daily-workers?tab=usage&year=${selectedYear}&months=${start}-${end}&client=${encodeURIComponent(r.label)}`,
    }),
  ]);
  const footer = [{ text: "합계", value: "" }, ...numberCells(total)];
  const pendingTotal = pendingCredit.reduce((s, r) => s + r.amount, 0);

  return (
    <div className="space-y-4">
      <div className="print:hidden">
        <h2 className="text-lg font-semibold text-slate-900">사용내역 비교</h2>
        <p className="text-xs text-slate-400">
          고른 기간의 &ldquo;일용직 사용내역&rdquo;(매입장의 인력사무소 매입)과 &ldquo;세무사 제출용&rdquo;(등록한 근로자·일급)을 달마다·인력사무소마다
          나란히 봅니다. 숫자를 누르면 그 내역으로 갑니다.
        </p>
      </div>

      <DailyWorkerCompareFilter years={years} year={selectedYear} start={start} end={end} />

      <section aria-label="사용내역 비교 합계" className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h3 className="font-semibold text-slate-900">
          {selectedYear}년 {label} 합계
        </h3>
        <div className="mt-3 grid grid-cols-1 gap-3 min-[480px]:grid-cols-2 lg:grid-cols-3">
          <div className="rounded-xl bg-slate-50 px-3 py-2">
            <p className="text-xs text-slate-500">매입장(인력사무소 매입) {total.ledgerCount.toLocaleString("ko-KR")}건</p>
            <p className="whitespace-nowrap font-semibold tabular-nums text-slate-900">공급가액 {formatWon(total.ledgerSupply)}</p>
            <p className="whitespace-nowrap text-xs tabular-nums text-slate-500">부가세 포함 {formatWon(total.ledgerTotal)}</p>
          </div>
          <div className="rounded-xl bg-slate-50 px-3 py-2">
            <p className="text-xs text-slate-500">
              사용내역서 {total.workers.toLocaleString("ko-KR")}명 · {total.workDays.toLocaleString("ko-KR")}일
              {total.wageMissing ? ` (일급 없음 ${total.wageMissing.toLocaleString("ko-KR")}일)` : ""}
            </p>
            <p className="whitespace-nowrap font-semibold tabular-nums text-slate-900">일급 합계 {formatWon(total.wageTotal)}</p>
          </div>
          <div className="rounded-xl bg-slate-50 px-3 py-2">
            <p className="text-xs text-slate-500">차이(공급가액 − 일급 합계)</p>
            <p
              className={cx(
                "font-semibold tabular-nums",
                total.diff === 0 ? "text-emerald-700" : total.diff > 0 ? "text-amber-700" : "text-red-600"
              )}
            >
              {diffText(total.diff)}
            </p>
          </div>
        </div>
      </section>

      <CollapsibleSection title="달마다" defaultOpen>
        <SortableSimpleTable headers={["달", ...HEADERS]} rows={monthTableRows} footer={footer} minWidthClass="min-w-[860px]" />
      </CollapsibleSection>

      <CollapsibleSection title="인력사무소마다" defaultOpen>
        <SortableSimpleTable
          headers={["인력사무소", ...HEADERS]}
          rows={officeTableRows}
          footer={footer}
          minWidthClass="min-w-[900px]"
          // 휴대폰에서 잘린 긴 이름("인력사무소 아님(…)")은 누르면 전체
          stickyCol={0}
          empty="이 기간에 매입장·사용내역서 기록이 없습니다."
        />
      </CollapsibleSection>

      <ul className="list-disc space-y-1 pl-5 text-xs text-slate-500">
        <li>
          매입장 = &ldquo;일용직 사용내역&rdquo; 탭과 같은 기준(매입 중 거래처가 인력사무소이거나 품목에 &ldquo;인건비&rdquo;), 거래일로 달을 나눔. 정산 전
          외상은 빠짐
          {pendingCredit.length > 0 && (
            <span className="text-slate-700">
              {" "}
              — 이 기간 정산 전 외상 {pendingCredit.length.toLocaleString("ko-KR")}건 {formatWon(pendingTotal)}(부가세 포함)
            </span>
          )}
          .
        </li>
        <li>사용내역서 = &ldquo;세무사 제출용&rdquo;에 등록한 기록, 일한 날로 달을 나눔. 인원은 같은 사람을 한 명으로, 일수는 사람마다 일한 날을 더한 수.</li>
        <li>
          차이 = 매입장 공급가액 − 일급 합계(일급엔 부가세가 없어서 공급가액과 비교). <span className="text-amber-700">+</span>면 매입장이 많음(등록 안 한 날·일급을
          안 넣은 날·수수료 등), <span className="text-red-600">−</span>면 사용내역서가 많음(결제가 다음 달이거나 매입장 등록이 빠짐). 월말에 일하고 다음 달에
          결제하면 두 달에 +와 −로 나뉘어 보입니다.
        </li>
      </ul>
    </div>
  );
}
