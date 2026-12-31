import { createClient } from "@/lib/supabase/server";
import { one } from "@/lib/relations";
import { formatWon } from "@/lib/format";
import { CollapsibleSection } from "@/components/CollapsibleSection";
import { DailyWorkerTaxFilter } from "@/components/DailyWorkerTaxFilter";
import { DailyWorkerUsageLogForm } from "@/components/DailyWorkerUsageLogForm";
import { DailyWorkerUsageStatementTable } from "@/components/DailyWorkerUsageStatementTable";
import { DailyWorkerUsageStatementExportButtons } from "@/components/DailyWorkerUsageStatementExportButtons";
import { nowKst } from "@/lib/kstDate";
import { fetchAllRows, fetchAllData } from "@/lib/supabaseFetchAll";
import { visaReady } from "@/lib/dailyWorkerVisa";
import { DailyWorkerUsageByWorkerTable } from "@/components/DailyWorkerUsageByWorkerTable";
import { buildWorkerBlocks, statementViewOf } from "@/lib/dailyWorkerStatement";

type UsageWorker = { name: string; resident_id: string | null; phone: string | null; visa_status?: string | null };

type UsageLogRow = {
  id: string;
  use_date: string;
  daily_worker_id: string;
  note: string | null;
  daily_wage: number | null;
  site_id: string | null;
  daily_workers: UsageWorker | UsageWorker[] | null;
  sites: { name: string } | { name: string }[] | null;
};

const FLOOR_YEAR = 2026;

export async function DailyWorkerTaxSection({ year, month, view: viewParam }: { year?: string; month?: string; view?: string }) {
  // 날짜별(현장 연속일 묶음 — 예전 그대로) / 근로자별(12/30 사용자 요청) — 주소 view=worker
  const view = statementViewOf(viewParam);
  const supabase = await createClient();
  const { year: currentYear, month: currentMonth } = nowKst();
  const selectedYear = year ? Number(year) : currentYear;
  // "all" = 그 해 전체 달(11/30 사용자 요청 "사용내역서를 전체 달을 볼 수 있게") — 소계 묶음·N일째(달마다 셈)는 그대로
  const selectedMonth: number | "all" = month === "all" ? "all" : month ? Number(month) : currentMonth;

  const pad = (n: number) => String(n).padStart(2, "0");
  const rangeStart = selectedMonth === "all" ? `${selectedYear}-01-01` : `${selectedYear}-${pad(selectedMonth)}-01`;
  const rangeEnd =
    selectedMonth === "all"
      ? `${selectedYear}-12-31`
      : `${selectedYear}-${pad(selectedMonth)}-${pad(new Date(selectedYear, selectedMonth, 0).getDate())}`;
  const periodTitle = selectedMonth === "all" ? `${selectedYear}년 전체` : `${selectedYear}년 ${selectedMonth}월`;
  // 체류자격 칸(119 SQL 뒤, 12/29 사용자 요청) — 실행 전엔 칸이 없어 조회에서도 뺌(넣으면 화면 전체가 오류)
  const showVisa = await visaReady(supabase);

  const [{ data: offices }, { data: workers }, { data: sites }, { data: logs }, { data: firstLog }] = await Promise.all([
    supabase.from("daily_worker_offices").select("id, name").order("name"),
    // 근무중 근로자 고르기 목록 — 해마다 늘어나는 목록이라 1,000명에서 잘리지 않게 끝까지(이름이 같을 수 있어 id 순 덧붙임)
    fetchAllData((from, to) =>
      supabase.from("daily_workers").select("id, name, office_id, status, grade").eq("status", "active").order("name").order("id").range(from, to)
    ),
    fetchAllData((from, to) => supabase.from("sites").select("id, name").order("name").order("id").range(from, to)),
    // 세무사 제출용 문서라 한 달 사용 기록이 1000건을 넘어도 빠지면 안 됨 — 끝까지 가져온다.
    fetchAllRows<UsageLogRow>((from, to) =>
      supabase
        .from("daily_worker_usage_logs")
        .select(
          `id, use_date, daily_worker_id, note, daily_wage, site_id, daily_workers(name, resident_id, phone${showVisa ? ", visa_status" : ""}), sites(name)`
        )
        .gte("use_date", rangeStart)
        .lte("use_date", rangeEnd)
        .order("use_date", { ascending: false })
        .order("id", { ascending: true })
        .range(from, to)
    ).then((data) => ({ data })),
    supabase.from("daily_worker_usage_logs").select("use_date").order("use_date", { ascending: true }).limit(1),
  ]);

  const statementRows = (logs ?? [])
    .map((l) => {
      const worker = one(l.daily_workers) as UsageWorker | undefined;
      const site = one(l.sites) as { name: string } | undefined;
      return {
        id: l.id,
        use_date: l.use_date,
        daily_worker_id: l.daily_worker_id,
        name: worker?.name ?? "-",
        resident_id: worker?.resident_id ?? null,
        phone: worker?.phone ?? null,
        visa_status: worker?.visa_status ?? null,
        daily_wage: l.daily_wage,
        note: l.note,
        site_id: l.site_id,
        site_name: site?.name ?? null,
      };
    })
    .filter((r) => r.name !== "-");

  const totalPaid = statementRows.reduce((s, r) => s + (r.daily_wage ?? 0), 0);

  const firstYear = Math.min(
    firstLog?.[0]?.use_date ? Number(firstLog[0].use_date.slice(0, 4)) : currentYear,
    FLOOR_YEAR
  );
  const years = Array.from({ length: currentYear - firstYear + 1 }, (_, i) => currentYear - i);
  if (!years.includes(selectedYear)) years.unshift(selectedYear);
  years.sort((a, b) => b - a);

  return (
    <div className="space-y-6">
      <div className="print:hidden">
        <h2 className="text-lg font-semibold text-slate-900">세무사 제출용 — 일용직 사용내역서</h2>
        <p className="text-xs text-slate-400">
          선택한 달(달에서 &ldquo;전체&rdquo;를 고르면 그 해 전체)에 사용한 일용직 근로자를 현장과 함께 등록해두면 사용일자·이름·주민번호·전화번호{showVisa ? "·체류자격" : ""}가 담긴 내역서로 보여줍니다. {view === "worker" ? "근로자별 보기는 사람마다 사용일자를 빠른 날부터 모으고 사람마다 소계를 냅니다." : "소계는 현장 단위(연속일)로 묶입니다."}
        </p>
      </div>

      <CollapsibleSection title="일용직 사용내역 등록" className="print:hidden">
        <DailyWorkerUsageLogForm
          offices={offices ?? []}
          workers={(workers ?? []).map((w) => ({ id: w.id, name: w.name, office_id: w.office_id, grade: w.grade }))}
          sites={sites ?? []}
        />
      </CollapsibleSection>

      <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
        <DailyWorkerTaxFilter years={years} selectedYear={selectedYear} selectedMonth={selectedMonth} view={view} />
        <div className="flex flex-col items-end gap-1">
          <DailyWorkerUsageStatementExportButtons
            rows={statementRows}
            periodLabel={selectedMonth === "all" ? `${selectedYear}년_전체` : `${selectedYear}년_${selectedMonth}월`}
            showVisa={showVisa}
            view={view}
          />
          <p className="text-[11px] text-slate-400">PDF로 저장하려면 인쇄 대화상자의 대상(프린터)에서 &ldquo;PDF로 저장&rdquo;을 선택하세요.</p>
        </div>
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm print:border-0 print:p-0 print:shadow-none">
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-semibold text-slate-900">
            일용직 사용내역서{view === "worker" ? "(근로자별)" : ""} — {periodTitle}
          </h2>
          <p className="text-sm font-semibold text-slate-900">
            {selectedMonth === "all" ? `${selectedYear}년` : `${selectedMonth}월`} 지급액{" "}
            <span className="ml-1 tabular-nums">{formatWon(totalPaid)}</span>
          </p>
        </div>
        {view === "worker" ? (
          <>
            <p className="mb-2 text-xs text-slate-400 print:hidden">
              근로자마다 사용일자를 빠른 날부터 모았습니다(이름순). 고치거나 지우려면 &ldquo;날짜별&rdquo; 보기에서 하세요.
            </p>
            <DailyWorkerUsageByWorkerTable blocks={buildWorkerBlocks(statementRows)} showVisa={showVisa} />
          </>
        ) : (
          <DailyWorkerUsageStatementTable
            rows={statementRows}
            workers={(workers ?? []).map((w) => ({ id: w.id, name: w.name }))}
            sites={sites ?? []}
            showVisa={showVisa}
          />
        )}
      </div>
    </div>
  );
}
