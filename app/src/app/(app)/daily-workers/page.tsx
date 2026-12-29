import { createClient } from "@/lib/supabase/server";
import { CreatePanel } from "@/components/crud/CreatePanel";
import { EntityTable } from "@/components/crud/EntityTable";
import { DailyWorkerRosterActions } from "@/components/DailyWorkerRosterActions";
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
  }>;
}) {
  const { tab, office_id, year, month, months, client } = await searchParams;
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
      {active === "tax" && <DailyWorkerTaxSection year={year} month={month} />}
      {active === "compare" && <DailyWorkerCompareSection year={year} months={months} />}
      {active === "list" && <WorkerListSection officeId={office_id} />}
    </div>
  );
}

async function WorkerListSection({ officeId }: { officeId?: string }) {
  const supabase = await createClient();
  const [{ data: offices }, workers] = await Promise.all([
    supabase.from("daily_worker_offices").select("id, name").order("name"),
    fetchAllRows<Record<string, unknown> & { id: string; office_id: string | null; name: string | null; status: string | null }>((from, to) =>
      supabase
        .from("daily_workers")
        .select("*, daily_worker_offices(name)")
        .order("registered_at", { ascending: false })
        .order("id", { ascending: true })
        .range(from, to)
    ),
  ]);

  // 기본 순서 = 근무중 먼저 → 이름 가나다순(11/7, lib/listOrder.ts — 출입명단에서 고를 때와 같은 이름순)
  const filteredWorkers = dailyWorkersOrder(officeId ? workers.filter((w) => w.office_id === officeId) : workers);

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

      {/* 명단 엑셀·PDF(12/29) — 지금 보이는 명단(고른 인력사무소)·화면 기본 순서 그대로 */}
      <DailyWorkerRosterActions workers={filteredWorkers} officeName={officeName} />

      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm print:hidden">
        <EntityTable
          fields={fields}
          rows={filteredWorkers}
          updateAction={updateDailyWorkerRecord}
          deleteAction={deleteDailyWorkerRecord}
        />
      </div>
    </div>
  );
}
