import { createClient } from "@/lib/supabase/server";
import { CreatePanel } from "@/components/crud/CreatePanel";
import { DailyWorkerListTable } from "@/components/DailyWorkerListTable";
import {
  createDailyWorkerRecord,
  updateDailyWorkerRecord,
  deleteDailyWorkerRecord,
} from "@/lib/actions/daily-workers";
import type { FieldConfig } from "@/components/crud/types";
import { PageTabs } from "@/components/PageTabs";
import { DailyWorkerOfficesSection } from "@/components/sections/DailyWorkerOfficesSection";
import { AccessListsSection } from "@/components/sections/AccessListsSection";
import { DailyWorkerUsageSection } from "@/components/sections/DailyWorkerUsageSection";
import { DailyWorkerTaxSection } from "@/components/sections/DailyWorkerTaxSection";
import { DailyWorkerCompareSection } from "@/components/sections/DailyWorkerCompareSection";
import { Pill } from "@/components/ui/Pill";
import { fetchAllRows } from "@/lib/supabaseFetchAll";
import { dailyWorkersOrder } from "@/lib/listOrder";
import { getCurrentRole } from "@/lib/currentRole";
import { nowKstParts } from "@/lib/kstDate";
import { visaAlertSummary, visaExpiryState, visaReady, visaSelectOptions, VISA_SOON_DAYS } from "@/lib/dailyWorkerVisa";

const TABS = [
  { key: "list", label: "일용직 근로자" },
  { key: "offices", label: "인력사무소" },
  { key: "access", label: "출입명단" },
  { key: "usage", label: "일용직 사용내역" },
  { key: "tax", label: "세무사 제출용" },
  // 일용직 사용내역(매입장) ↔ 세무사 제출용(사용내역서) 달마다·인력사무소마다 비교(11/30 사용자 요청)
  { key: "compare", label: "사용내역 비교" },
];

export default async function DailyWorkersPage({
  searchParams,
}: {
  searchParams: Promise<{
    tab?: string;
    office_id?: string;
    year?: string;
    month?: string;
    months?: string;
    client?: string;
    view?: string;
  }>;
}) {
  const { tab, office_id, year, month, months, client, view } = await searchParams;
  const active = tab ?? "list";

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-slate-900 print:hidden">일용직 관리</h1>
      <div className="print:hidden">
        <PageTabs basePath="/daily-workers" tabs={TABS} active={active} />
      </div>
      {active === "offices" && <DailyWorkerOfficesSection />}
      {active === "access" && <AccessListsSection year={year} month={month} />}
      {active === "usage" && <DailyWorkerUsageSection year={year} months={months} client={client} />}
      {active === "tax" && <DailyWorkerTaxSection year={year} month={month} view={view} />}
      {active === "compare" && <DailyWorkerCompareSection year={year} months={months} />}
      {active === "list" && <WorkerListSection officeId={office_id} />}
    </div>
  );
}

async function WorkerListSection({ officeId }: { officeId?: string }) {
  const supabase = await createClient();
  const [{ data: offices }, workers, role, hasVisa] = await Promise.all([
    supabase.from("daily_worker_offices").select("id, name").order("name"),
    fetchAllRows<Record<string, unknown> & { id: string; office_id: string | null; name: string | null; status: string | null }>((from, to) =>
      supabase
        .from("daily_workers")
        .select("*, daily_worker_offices(name)")
        .order("registered_at", { ascending: false })
        .order("id", { ascending: true })
        .range(from, to)
    ),
    getCurrentRole(),
    visaReady(supabase),
  ]);
  const canEdit = role === "admin" || role === "staff";
  const today = nowKstParts().date;

  // 기본 순서 = 근무중 먼저 → 이름 가나다순(11/7, lib/listOrder.ts — 출입명단에서 고를 때와 같은 이름순)
  const filteredWorkers = dailyWorkersOrder(officeId ? workers.filter((w) => w.office_id === officeId) : workers);
  // 체류 만료일 색(119): 지났으면 빨강, VISA_SOON_DAYS일 안이면 주황 — 표의 칸 글자 색(colorField·tertiaryColorField)으로
  const tableRows = filteredWorkers.map((w) => {
    const st = hasVisa
      ? visaExpiryState(w.visa_status as string | null, w.visa_expiry as string | null, today)
      : { kind: "none" as const };
    // 체류자격은 앞뒤 빈칸을 뺀 값으로(SQL로 넣은 " C-3 " 등) — 수정 칸 기본값이 고르기 항목(visaSelectOptions)과 맞아야 저장 때 안 지워짐
    const visa = hasVisa ? { visa_status: typeof w.visa_status === "string" ? w.visa_status.trim() || null : null } : {};
    return { ...w, ...visa, _visa_expired: st.kind === "expired", _visa_soon: st.kind === "soon" };
  });
  const visaAlert = hasVisa ? visaAlertSummary(filteredWorkers, today) : null;
  const distinct = (key: string) =>
    Array.from(new Set(workers.map((w) => String(w[key] ?? "").trim()).filter(Boolean))).sort((a, b) => a.localeCompare(b, "ko"));

  const fields: FieldConfig[] = [
    {
      name: "office_id",
      label: "인력사무소",
      type: "select",
      required: true,
      options: (offices ?? []).map((o) => ({ value: o.id, label: o.name })),
    },
    { name: "name", label: "이름", required: true },
    { name: "grade", label: "등급", width: "6%", redValue: "불량" },
    { name: "birth_date", label: "생년월일", type: "date" },
    {
      name: "resident_id",
      label: "주민번호",
      placeholder: "예: 710429-1234567",
      hideInTable: true,
    },
    { name: "phone", label: "연락처", type: "tel" },
    { name: "nationality", label: "국적" },
    // 체류자격·만료일(12/29 사용자 요청, 119 SQL — 실행 전엔 칸을 숨기고 저장하지 않음)
    ...(hasVisa
      ? ([
          // 빈칸 항목 맨 앞 + 목록 + 저장된 예전 값(목록에 없는 값) — 고칠 때 체류자격이 저절로 바뀌거나 지워지지 않게(visaSelectOptions)
          {
            name: "visa_status",
            label: "체류자격",
            type: "select",
            options: visaSelectOptions(workers.map((w) => (typeof w.visa_status === "string" ? w.visa_status : null))),
          },
          {
            name: "visa_expiry",
            label: "체류 만료일",
            tableLabel: "체류만료",
            type: "date",
            colorField: "_visa_expired",
            tertiaryColorField: "_visa_soon",
          },
        ] satisfies FieldConfig[])
      : []),
    { name: "current_location", label: "현재 위치", hideInTable: true },
    {
      name: "status",
      label: "상태",
      type: "select",
      options: [
        { value: "active", label: "근무중" },
        { value: "ended", label: "종료" },
      ],
    },
    { name: "language_ability", label: "언어능력", hideInTable: true },
    { name: "other_ability", label: "기타능력", hideInTable: true },
    { name: "bank_name", label: "은행", hideInTable: true },
    { name: "account_number", label: "계좌번호", hideInTable: true },
    { name: "memo", label: "메모", type: "textarea", hideInTable: true },
  ];

  const officeName = officeId ? ((offices ?? []).find((o) => o.id === officeId)?.name ?? null) : null;

  return (
    <div className="space-y-6">
      <div className="print:hidden">
        <CreatePanel title="일용직 근로자" fields={fields} createAction={createDailyWorkerRecord} />
      </div>

      <div className="flex flex-wrap gap-1 print:hidden">
        <Pill href="/daily-workers?tab=list" active={!officeId}>
          전체
        </Pill>
        {(offices ?? []).map((o) => (
          <Pill key={o.id} href={`/daily-workers?tab=list&office_id=${o.id}`} active={officeId === o.id}>
            {o.name}
          </Pill>
        ))}
      </div>

      {/* 명단 엑셀·PDF(12/29) — 지금 보이는 명단(고른 인력사무소)·화면 기본 순서, 표에서 체크하면 그 사람만 + 표 카드 */}
      <DailyWorkerListTable
        rosterWorkers={filteredWorkers}
        officeName={officeName}
        header={
          visaAlert ? (
            <p className="mb-3 text-sm">
              <span className="font-semibold text-slate-700">체류 만료 확인(근무중):</span>{" "}
              {visaAlert.expired > 0 && <span className="font-semibold text-red-600">만료 지남 {visaAlert.expired}명</span>}
              {visaAlert.expired > 0 && visaAlert.soon > 0 && " · "}
              {visaAlert.soon > 0 && <span className="font-semibold text-amber-600">{VISA_SOON_DAYS}일 안 만료 {visaAlert.soon}명</span>}
              <span className="text-xs text-slate-400"> — 체류만료 칸 빨강 = 지남, 주황 = {VISA_SOON_DAYS}일 안</span>
            </p>
          ) : null
        }
        fields={fields}
        rows={tableRows}
        updateAction={updateDailyWorkerRecord}
        deleteAction={deleteDailyWorkerRecord}
        canEdit={canEdit}
        offices={(offices ?? []).map((o) => ({ id: o.id as string, name: o.name as string }))}
        visaReady={hasVisa}
        gradeOptions={distinct("grade")}
        nationalityOptions={distinct("nationality")}
      />
    </div>
  );
}
