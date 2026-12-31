import { createClient } from "@/lib/supabase/server";
import { one } from "@/lib/relations";
import { createAccessListRecord, updateAccessListRecord, deleteAccessListRecord } from "@/lib/actions/access-lists";
import { sortByEmployeeNo } from "@/lib/format";
import { monthRange } from "@/lib/dateRange";
import { AccessListWorkerPicker } from "@/components/AccessListWorkerPicker";
import { AccessListSubmitButton } from "@/components/AccessListSubmitButton";
import { AccessListCard } from "@/components/AccessListCard";
import { YearMonthFilter } from "@/components/YearMonthFilter";
import { nowKst } from "@/lib/kstDate";
import { fetchAllData } from "@/lib/supabaseFetchAll";

const FLOOR_YEAR = 2026;

// 서버 렌더링 폼(action={fn})은 fn이 void를 반환해야 함 — createAccessListRecord는 이제
// 실패 시 {error}를 반환하므로, 이 폼(클라이언트 상태가 없어 에러를 화면에 못 띄움)에서는
// 결과를 버리는 얇은 래퍼로 감싼다. 실패해도 revalidatePath가 안 불려서 목록이 그대로라
// (사용자 입장에서 "생성이 안 됐다"는 게 드러남) 완전히 조용히 묻히진 않음.
async function createAccessList(formData: FormData) {
  "use server";
  await createAccessListRecord(formData);
}

export async function AccessListsSection({ year, month }: { year?: string; month?: string }) {
  const supabase = await createClient();
  const { year: currentYear, month: currentMonth } = nowKst();
  const selectedYear = year ? Number(year) : currentYear;
  const selectedMonth = month ?? "current";
  const { start, end } = monthRange(selectedYear, selectedMonth, currentMonth);

  const [{ data: sites }, { data: offices }, { data: workers }, { data: employeesRaw }, { data: allLists }, { data: lists }] =
    await Promise.all([
      fetchAllData((from, to) => supabase.from("sites").select("id, name").order("name").order("id").range(from, to)),
      supabase.from("daily_worker_offices").select("id, name").order("name"),
      // 근무중 근로자 고르기 목록 — 해마다 늘어나는 목록이라 1,000명에서 잘리지 않게 끝까지(이름이 같을 수 있어 id 순 덧붙임)
      fetchAllData((from, to) =>
        supabase.from("daily_workers").select("id, name, office_id, status, grade").eq("status", "active").order("name").order("id").range(from, to)
      ),
      supabase.from("employees").select("id, name, employee_no"),
      supabase.from("access_lists").select("id, created_at").order("created_at", { ascending: false }).limit(1),
      supabase
        .from("access_lists")
        .select("*, sites(name)")
        // created_at은 시각(timestamptz)이라 한국 시간 기준 하루 경계로 잘라야 "이번 달"(nowKst)과 맞음.
        .gte("created_at", `${start}T00:00:00+09:00`)
        .lte("created_at", `${end}T23:59:59.999+09:00`)
        .order("created_at", { ascending: false }),
    ]);

  const listIds = (lists ?? []).map((l) => l.id);
  // 명단별 인원 — PostgREST는 한 번에 1000줄까지만 줘서 "전체(1년)"처럼 명단이 많으면 뒤쪽 명단 인원이 조용히
  // 빠질 수 있음. 명단 5개씩 나눠서 가져옴(순서를 정할 키가 무작위 id뿐이라 페이지로 나누면 명단 안 인원 순서가
  // 뒤섞여서, 예전처럼 DB가 주는 순서를 그대로 쓰는 쪽을 택함).
  const LINK_CHUNK = 5;
  const linkChunks = Array.from({ length: Math.ceil(listIds.length / LINK_CHUNK) }, (_, i) =>
    listIds.slice(i * LINK_CHUNK, (i + 1) * LINK_CHUNK)
  );
  const linkResults = await Promise.all(
    linkChunks.map((ids) =>
      supabase
        .from("access_list_workers")
        .select(
          "id, access_list_id, daily_worker_id, employee_id, note, manual_name, manual_phone, manual_birth_date, manual_nationality, daily_workers(name, phone, nationality, birth_date, grade), employees(name, phone, nationality, birth_date)"
        )
        .in("access_list_id", ids)
    )
  );
  const links = linkResults.flatMap((r) => r.data ?? []);

  const employees = sortByEmployeeNo(employeesRaw ?? []);
  const maxDataYear = (allLists ?? []).reduce(
    (max, l) => Math.max(max, Number(String(l.created_at).slice(0, 4))),
    FLOOR_YEAR
  );
  const topYear = Math.max(currentYear, maxDataYear, selectedYear);
  const years = Array.from({ length: topYear - FLOOR_YEAR + 1 }, (_, i) => FLOOR_YEAR + i);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold text-slate-900">출입명단</h2>
        <YearMonthFilter basePath="/daily-workers" years={years} selectedYear={selectedYear} selectedMonth={selectedMonth} />
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h3 className="mb-3 font-semibold text-slate-900">출입명단 생성</h3>
        <form action={createAccessList} className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="flex flex-col gap-1">
              <label className="text-xs font-medium text-slate-500">원청 회사명</label>
              <input
                name="company_name"
                required
                autoComplete="off"
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-xs font-medium text-slate-500">현장</label>
              <select name="site_id" className="rounded-lg border border-slate-300 px-3 py-2 text-sm">
                <option value="">선택 안함</option>
                {(sites ?? []).map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-xs font-medium text-slate-500">감독관</label>
              <input
                name="supervisor_name"
                autoComplete="off"
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-xs font-medium text-slate-500">출입 기간</label>
              <input
                name="access_period"
                placeholder="예: 2026-08-23~24"
                autoComplete="off"
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <AccessListWorkerPicker
            offices={offices ?? []}
            workers={(workers ?? []).map((w) => ({ id: w.id, name: w.name, office_id: w.office_id, grade: w.grade }))}
            employees={employees}
          />

          <AccessListSubmitButton />
        </form>
      </div>

      <div className="space-y-4">
        {(lists ?? []).map((l) => {
          const members = (links ?? [])
            .filter((lk) => lk.access_list_id === l.id)
            .map((lk) => {
              const isEmployee = Boolean(lk.employee_id);
              if (lk.manual_name) {
                return {
                  id: lk.id as string,
                  isEmployee: false,
                  dailyWorkerId: null as string | null,
                  employeeId: null as string | null,
                  name: lk.manual_name as string,
                  phone: (lk.manual_phone as string | null) ?? null,
                  nationality: (lk.manual_nationality as string | null) ?? null,
                  birthDate: (lk.manual_birth_date as string | null) ?? null,
                  grade: null as string | null,
                  note: (lk.note as string | null) ?? "",
                };
              }
              const source = lk.daily_worker_id ? one(lk.daily_workers) : one(lk.employees);
              return source
                ? {
                    id: lk.id as string,
                    isEmployee,
                    dailyWorkerId: (lk.daily_worker_id as string | null) ?? null,
                    employeeId: (lk.employee_id as string | null) ?? null,
                    name: source.name as string,
                    phone: (source.phone as string | null) ?? null,
                    nationality: (source.nationality as string | null) ?? null,
                    birthDate: (source.birth_date as string | null) ?? null,
                    grade: (source as { grade?: string | null }).grade ?? null,
                    note: (lk.note as string | null) ?? "",
                  }
                : null;
            })
            .filter((m): m is NonNullable<typeof m> => m !== null)
            // 직원을 항상 위쪽에, 그다음 일용직 인력 순으로.
            .sort((a, b) => Number(b.isEmployee) - Number(a.isEmployee));

          return (
            <AccessListCard
              key={l.id}
              id={l.id}
              companyName={l.company_name}
              siteId={l.site_id}
              siteName={l.sites?.name ?? null}
              supervisorName={l.supervisor_name}
              accessPeriod={l.access_period}
              createdAt={l.created_at}
              members={members}
              siteOptions={sites ?? []}
              offices={offices ?? []}
              workers={(workers ?? []).map((w) => ({ id: w.id, name: w.name, office_id: w.office_id, grade: w.grade }))}
              employees={employees}
              updateAction={updateAccessListRecord}
              deleteAction={deleteAccessListRecord}
            />
          );
        })}
        {(lists ?? []).length === 0 && (
          <p className="py-8 text-center text-sm text-slate-400">생성된 출입명단이 없습니다.</p>
        )}
      </div>
    </div>
  );
}
