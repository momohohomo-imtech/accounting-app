import type { createClient } from "@/lib/supabase/server";
import { fetchAllRows, fetchAllRowsIn } from "@/lib/supabaseFetchAll";
import type { OutlookTx } from "@/lib/projectProfit";
import { RECEIVABLE_STATUSES } from "@/lib/expectedReceivable";
import { UNBILLED_STATUSES } from "@/lib/projectProfit";
import { PROJECT_STATUS_MERGED } from "@/lib/projectStatus";

type Supabase = Awaited<ReturnType<typeof createClient>>;
export type ProjectTx = OutlookTx & { id: string; payment_type: string };

// 그 해 귀속 프로젝트에 붙은 거래(기간 무관) + 프로젝트별 대행구매 합계 — 대시보드 이익 예상(loadProfitOutlook)과 프로젝트 목록
// 연말 점검이 같은 조회로 lib/projectProfit.ts 계산에 넘김(예전엔 두 곳이 따로 조회했음). type을 주면 그 구분 거래만.
// agency: false면 대행구매 표는 안 읽음(세무사 계정 — 표 읽기 권한이 없어서 loadAgencyTotals로 합계만 받음).
export async function loadProjectTxAndAgency(
  supabase: Supabase,
  projectIds: string[],
  opts: { type?: "매출" | "매입"; agency?: boolean } = {}
) {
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
    opts.agency === false
      ? Promise.resolve([] as { project_id: string; amount: number }[])
      : fetchAllRowsIn<{ project_id: string; amount: number }>(projectIds, (ids, from, to) =>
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

type RpcClient = {
  rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { code?: string; message?: string } | null }>;
};

/**
 * 프로젝트별 대행구매 합계만(114 SQL 함수 project_agency_totals — 12/4 세무사 열람 예상 매출을 세무사 계정에서도). 세무사 계정은 대행구매
 * 표를 못 읽어서(109 SQL) 품목·거래처 이름·메모 없이 합계만 받음. 함수가 없거나(114 실행 전) 오류면 null — 그 화면은 예상 매출을 숨김.
 * 프로젝트 100개씩 나눠 부름(돌려받는 줄이 한 번에 1000줄을 넘지 않게).
 */
export async function loadAgencyTotals(supabase: RpcClient, projectIds: string[]): Promise<Map<string, number> | null> {
  const chunks: string[][] = [];
  for (let i = 0; i < projectIds.length; i += 100) chunks.push(projectIds.slice(i, i + 100));
  try {
    const results = await Promise.all(chunks.map((ids) => supabase.rpc("project_agency_totals", { p_project_ids: ids })));
    const totals = new Map<string, number>();
    for (const { data, error } of results) {
      if (error) return null;
      for (const r of (Array.isArray(data) ? data : []) as { project_id: string; amount: number | string | null }[]) {
        totals.set(r.project_id, (totals.get(r.project_id) ?? 0) + Number(r.amount ?? 0));
      }
    }
    return totals;
  } catch {
    return null;
  }
}

export type EarlierOpenProject = { id: string; name: string; status: string | null; quote_amount: number | null; parent_project_id: string | null; year: number };
const EARLIER_COLUMNS = "id, name, status, quote_amount, parent_project_id, year";

// 올해보다 앞 해 귀속 프로젝트 중 끝나지 않은 것(진행중·선지급 공사·공사 완료·완료 수금대기) + 그 어미에 붙은 앞 해 "타 프로젝트 귀속"
// 하위, 그 거래·대행구매 — 올해 화면의 넘어온 프로젝트(프로젝트 목록 줄·합계 한 줄, 예상 이익의 예정분 — 12/31 사용자 결정)·"이전 연도
// 수금"·1~5월 "지난해 연말 점검"(12/2 사용자 결정). 수금 완료·기타로 끝낸 지난 프로젝트는 안 읽음(해마다 쌓이는 귀속 하위를 다 읽지 않게
// 어미가 고른 것에 든 하위만). agencyTotals: 대행구매 표 대신 114 SQL 함수로 합계만(세무사 계정 — 표 읽기 권한이 없음, 함수가 없으면 오류).
export async function loadEarlierOpenProjects(supabase: Supabase, year: number, opts: { agencyTotals?: boolean } = {}) {
  const open = await fetchAllRows<EarlierOpenProject>((from, to) =>
    supabase
      .from("projects")
      .select(EARLIER_COLUMNS)
      .lt("year", year)
      // 선지급 공사는 수금 예정액엔 없지만 1~5월 "지난해 연말 점검"(미발행)엔 들어가서 둘을 합쳐 읽음
      .in("status", [...new Set<string>([...RECEIVABLE_STATUSES, ...UNBILLED_STATUSES])])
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
  const ids = projects.map((p) => p.id);
  if (opts.agencyTotals) {
    const [{ projectTx }, agencyByProject] = await Promise.all([
      loadProjectTxAndAgency(supabase, ids, { agency: false }),
      loadAgencyTotals(supabase, ids),
    ]);
    if (!agencyByProject) throw new Error("대행구매 합계를 불러오지 못했습니다(114 SQL 실행 전이거나 오류)");
    return { projects, projectTx, agencyByProject };
  }
  const { projectTx, agencyByProject } = await loadProjectTxAndAgency(supabase, ids);
  return { projects, projectTx, agencyByProject };
}
