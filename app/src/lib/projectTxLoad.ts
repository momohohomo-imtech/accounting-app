import type { createClient } from "@/lib/supabase/server";
import { fetchAllRows, fetchAllRowsIn } from "@/lib/supabaseFetchAll";
import type { OutlookTx } from "@/lib/projectProfit";
import { RECEIVABLE_STATUSES } from "@/lib/expectedReceivable";
import { PROJECT_STATUS_MERGED } from "@/lib/projectStatus";

type Supabase = Awaited<ReturnType<typeof createClient>>;
export type ProjectTx = OutlookTx & { id: string; payment_type: string };

// 그 해 귀속 프로젝트에 붙은 거래(기간 무관) + 프로젝트별 대행구매 합계 — 대시보드 이익 예상(loadProfitOutlook)과 프로젝트 목록
// 연말 점검이 같은 조회로 lib/projectProfit.ts 계산에 넘김(예전엔 두 곳이 따로 조회했음). type을 주면 그 구분 거래만.
export async function loadProjectTxAndAgency(supabase: Supabase, projectIds: string[], opts: { type?: "매출" | "매입" } = {}) {
  const agencyByProject = new Map<string, number>();
  if (projectIds.length === 0) return { projectTx: [] as ProjectTx[], agencyByProject };
  // 프로젝트가 수백 개여도 요청 주소가 너무 길어지지 않게 나눠 조회(fetchAllRowsIn).
  const [projectTx, agencyRows] = await Promise.all([
    fetchAllRowsIn<ProjectTx>(projectIds, (ids, from, to) => {
      let query = supabase
        .from("transactions")
        .select("id, type, payment_type, sales_amount, sales_vat, project_id, purchase_amount, purchase_vat, trans_date, expense_categories(*)")
        .in("project_id", ids);
      if (opts.type) query = query.eq("type", opts.type);
      return query.order("id", { ascending: true }).range(from, to);
    }),
    fetchAllRowsIn<{ project_id: string; amount: number }>(projectIds, (ids, from, to) =>
      supabase
        .from("project_agency_purchases")
        .select("project_id, amount")
        .in("project_id", ids)
        .order("id", { ascending: true })
        .range(from, to)
    ),
  ]);
  for (const a of agencyRows) {
    agencyByProject.set(a.project_id, (agencyByProject.get(a.project_id) ?? 0) + Number(a.amount));
  }
  return { projectTx, agencyByProject };
}

export type EarlierOpenProject = { id: string; name: string; status: string | null; quote_amount: number | null; parent_project_id: string | null; year: number };
const EARLIER_COLUMNS = "id, name, status, quote_amount, parent_project_id, year";

// 올해보다 앞 해 귀속 프로젝트 중 받을 금액이 남았을 수 있는 것(진행중·공사 완료·완료 수금대기) + 그 어미에 붙은 앞 해 "타 프로젝트
// 귀속" 하위, 그 거래·대행구매 — 올해 화면의 "이전 연도 수금"·1~5월 "지난해 연말 점검"(12/2 사용자 결정). 수금 완료·기타로 끝낸 지난
// 프로젝트는 안 읽음(해마다 쌓이는 귀속 하위를 다 읽지 않게 어미가 고른 것에 든 하위만).
export async function loadEarlierOpenProjects(supabase: Supabase, year: number) {
  const open = await fetchAllRows<EarlierOpenProject>((from, to) =>
    supabase
      .from("projects")
      .select(EARLIER_COLUMNS)
      .lt("year", year)
      .in("status", [...RECEIVABLE_STATUSES])
      .order("id", { ascending: true })
      .range(from, to)
  );
  const children = open.length
    ? await fetchAllRowsIn<EarlierOpenProject>(
        open.map((p) => p.id),
        (ids, from, to) =>
          supabase
            .from("projects")
            .select(EARLIER_COLUMNS)
            .in("parent_project_id", ids)
            .eq("status", PROJECT_STATUS_MERGED)
            .lt("year", year)
            .order("id", { ascending: true })
            .range(from, to)
      )
    : [];
  const projects = [...open, ...children];
  const { projectTx, agencyByProject } = await loadProjectTxAndAgency(
    supabase,
    projects.map((p) => p.id)
  );
  return { projects, projectTx, agencyByProject };
}
