import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { one } from "@/lib/relations";
import { CreatePanel } from "@/components/crud/CreatePanel";
import type { FieldConfig } from "@/components/crud/types";
import { createTool } from "@/lib/actions/tools";
import { ToolMasterGrid } from "@/components/ToolMasterGrid";
import { ToolChecklistCreateForm } from "@/components/ToolChecklistCreateForm";
import { ToolChecklistHistoryTable } from "@/components/ToolChecklistHistoryTable";
import { ToolChecklistHistoryFilter } from "@/components/ToolChecklistHistoryFilter";
import { ToolChecklistPopup } from "@/components/ToolChecklistPopup";
import { KnowHowSection } from "@/components/KnowHowSection";
import { createKnowHowNote, updateKnowHowNote, deleteKnowHowNote } from "@/lib/actions/knowHow";
import { CollapsibleSection } from "@/components/CollapsibleSection";
import { groupToolsBySortOrder, toolGroupLabel } from "@/lib/tools";
import { fetchAllRows, fetchAllData, fetchAllRowsIn } from "@/lib/supabaseFetchAll";
import { nowKst } from "@/lib/kstDate";
import { mergeChecklistHeader, mergeChecklistItems, parseMergeIds, type MergeItem } from "@/lib/toolChecklistMerge";

const toolFields: FieldConfig[] = [
  { name: "name", label: "공구명", required: true },
  { name: "sort_order", label: "순번", type: "number" },
  { name: "note", label: "메모", hideInTable: true },
];

type ChecklistItemRow = {
  id: string;
  checklist_id: string;
  tool_id: string | null;
  tool_name: string;
  checked: boolean;
  quantity: string;
  for_access_pass: boolean;
};

function buildInitialFormState(items: MergeItem[]) {
  const initialQuantities: Record<string, string> = {};
  // 마스터 공구를 이 명세서에서만 다르게 부른 이름(있으면) — 수정 화면을 다시 열 때
  // 저장된 이름을 그대로 복원해서, 재저장 시 마스터 이름으로 되돌아가 버리지 않게 함.
  const initialToolNames: Record<string, string> = {};
  const initialAdhocItems: { name: string; quantity: string; forAccessPass: boolean }[] = [];
  for (const i of items) {
    const qty = String(i.quantity ?? "").trim();
    if (!qty) continue;
    if (i.tool_id) {
      initialQuantities[i.tool_id] = qty;
      initialToolNames[i.tool_id] = i.tool_name;
    } else {
      initialAdhocItems.push({ name: i.tool_name, quantity: qty, forAccessPass: Boolean(i.for_access_pass) });
    }
  }
  return { initialQuantities, initialToolNames, initialAdhocItems };
}

// 공구명세서 이력 기본 표시 건수(최근 작성순).
const HISTORY_RECENT_COUNT = 15;

export async function ToolListSection({
  copyFrom,
  mergeFrom,
  editFrom,
  checklist: checklistParam,
  edit,
  historyYear,
  historyMonth,
  historySite,
}: {
  copyFrom?: string;
  /** 합쳐서 새로 작성(12/10) — 이력 표에서 고른 명세서 id들("id,id") */
  mergeFrom?: string;
  /** 예전 주소(?editFrom=id) — 이제 수정은 팝업에서 하므로 그 명세서 팝업을 수정 화면으로 엶. */
  editFrom?: string;
  checklist?: string;
  /** "1"이면 팝업을 처음부터 수정 화면으로(이력 표의 "수정"). */
  edit?: string;
  historyYear?: string;
  historyMonth?: string;
  historySite?: string;
}) {
  const supabase = await createClient();
  const [{ data: tools }, { data: sites }, { data: projects }, checklists, { data: knowHowNotes }, { data: companyProfiles }] =
    await Promise.all([
      supabase.from("tools").select("*").order("sort_order").order("position").order("name"),
      fetchAllData((from, to) =>
        supabase.from("sites").select("id, name, clients(name)").order("name").order("id").range(from, to)
      ),
      fetchAllData((from, to) =>
        supabase
          .from("projects")
          .select("id, name, site_id, status, year, project_code")
          .order("name")
          .order("id")
          .range(from, to)
      ),
      fetchAllRows<{
        id: string;
        title: string;
        project_id: string | null;
        trip_date: string | null;
        helper_count: number | null;
        memo: string | null;
        created_at: string;
        projects: { name: string; site_id: string | null } | { name: string; site_id: string | null }[] | null;
      }>((from, to) =>
        supabase
          .from("tool_checklists")
          .select("*, projects(name, site_id)")
          .order("created_at", { ascending: false })
          .order("id", { ascending: true })
          .range(from, to)
      ),
      supabase.from("know_how_notes").select("*").eq("category", "tools").order("created_at", { ascending: false }),
      // 우리 회사 상호(견적서 공급자 목록, 089 SQL) — 동희 반입반출증 "업체(부서)" 칸에 골라 넣는 목록(기본은 빈칸). 기본 공급자가 맨 앞.
      // 표가 없으면(SQL 실행 전) 빈 목록이라 고르는 칸이 안 보이고 칸도 비어 있음(오류로 막지 않음).
      supabase.from("company_profiles").select("company_name, is_default").order("is_default", { ascending: false }).order("created_at"),
    ]);

  const siteOptions = (sites ?? []).map((s) => ({
    id: s.id as string,
    name: s.name as string,
    client_name: (one(s.clients) as { name: string } | undefined)?.name ?? null,
  }));

  async function createKnowHowBound(formData: FormData) {
    "use server";
    formData.set("category", "tools");
    return createKnowHowNote(formData);
  }

  const historyRows = checklists.map((c) => {
    const project = one(c.projects) as { name: string; site_id: string | null } | null;
    return {
      id: c.id as string,
      title: c.title as string,
      project_name: project?.name ?? null,
      site_id: project?.site_id ?? null,
      trip_date: c.trip_date as string | null,
      created_at: c.created_at as string,
    };
  });

  // 이력 목록 기본은 "최근 작성 15건"(저장일 최신순, 사용자 요청 — 예전엔 출장일 기준 이번 달만 보여서 다른 달
  // 출장으로 새로 쓴 명세서가 안 보였음). 연도를 고르면 출장일(trip_date) 기준 연/월 필터로 그 기간 전체를 보여주고,
  // 그때는 연/월을 URL에 남겨서 파라미터가 없는 기본(최근 15건)과 구분함. 현장 필터는 두 경우 모두 적용.
  const { year: currentYear } = nowKst();
  const selectedHistoryYear = historyYear ?? "recent";
  const selectedHistoryMonth = historyYear ? (historyMonth ?? "all") : "all";
  const selectedHistorySiteId = historySite ?? "all";

  const historyYears = Array.from(
    new Set(
      historyRows
        .filter((r) => r.trip_date)
        .map((r) => Number(r.trip_date!.slice(0, 4)))
        .concat(selectedHistoryYear === "all" || selectedHistoryYear === "recent" ? [] : [Number(selectedHistoryYear)])
    )
  ).sort((a, b) => b - a);

  const siteHistoryRows = historyRows.filter((r) => selectedHistorySiteId === "all" || r.site_id === selectedHistorySiteId);
  // historyRows는 저장일(created_at) 최신순으로 조회돼 있어서 앞에서 15건이 최근 작성분(표에서는 출장일 최신순으로 보여 줌 — 11/7).
  const shownHistoryRows =
    selectedHistoryYear === "recent"
      ? siteHistoryRows.slice(0, HISTORY_RECENT_COUNT)
      : siteHistoryRows.filter((r) => {
          const [tripYear, tripMonth] = r.trip_date
            ? [r.trip_date.slice(0, 4), String(Number(r.trip_date.slice(5, 7)))]
            : [null, null];
          const yearMatches = selectedHistoryYear === "all" || tripYear === selectedHistoryYear;
          const monthMatches = selectedHistoryMonth === "all" || tripMonth === selectedHistoryMonth;
          return yearMatches && monthMatches;
        });

  const toolOptions = (tools ?? []).map((t) => ({
    id: t.id as string,
    name: t.name as string,
    sort_order: (t.sort_order as number | null) ?? 0,
    linked_tool_ids: (t.linked_tool_ids as string[] | null) ?? [],
    text_color: (t.text_color as string | null) ?? null,
    background_color: (t.background_color as string | null) ?? null,
    default_quantity: (t.default_quantity as string | null) ?? null,
    for_access_pass: Boolean(t.for_access_pass),
  }));

  const toolMasterRows = (tools ?? []).map((t) => ({
    id: t.id as string,
    name: t.name as string,
    sort_order: (t.sort_order as number | null) ?? 0,
    note: (t.note as string | null) ?? null,
    linked_tool_ids: (t.linked_tool_ids as string[] | null) ?? [],
    text_color: (t.text_color as string | null) ?? null,
    background_color: (t.background_color as string | null) ?? null,
    default_quantity: (t.default_quantity as string | null) ?? null,
    for_access_pass: Boolean(t.for_access_pass),
  }));

  // 합쳐서 새로 작성(?mergeFrom=id,id — 12/10): 고른 순서대로, 2개 이상 찾았을 때만(아니면 예전 복사·새로 쓰기)
  const mergeSources = parseMergeIds(mergeFrom)
    .map((id) => (checklists ?? []).find((c) => c.id === id))
    .filter((c): c is NonNullable<typeof c> => Boolean(c));
  const merging = mergeSources.length >= 2;
  const copySource = !merging && copyFrom ? (checklists ?? []).find((c) => c.id === copyFrom) : null;
  // 팝업으로 볼 명세서 — 예전 수정 주소(?editFrom=id)도 그 명세서 팝업을 수정 화면으로 엶.
  const checklist = checklistParam ?? editFrom;
  const startEditing = edit === "1" || Boolean(editFrom && !checklistParam);
  // "__blank__"는 실제 저장된 명세서가 아니라, 마스터 공구 전체를 빈 칸으로 인쇄해볼
  // 수 있게 하는 특수 값(아래 "폼 인쇄" 링크에서 씀).
  const isBlankForm = checklist === "__blank__";
  const detailChecklist = checklist && !isBlankForm ? (checklists ?? []).find((c) => c.id === checklist) : null;

  // 품목은 이 화면에 쓰는 명세서 것만 — 이력 표에 보이는 명세서(공구 개수) + 연 명세서·복사 원본. 예전엔 탭을 열 때마다 지금까지
  // 만든 모든 명세서의 품목을 다 읽어서 몇 년 쌓이면 느려질 수 있었음(11/7). 명세서가 많아도 요청 주소가 너무 길어지지 않게 나눠 조회.
  const neededChecklistIds = Array.from(
    new Set([
      ...shownHistoryRows.map((r) => r.id),
      ...(copySource ? [copySource.id as string] : []),
      ...(merging ? mergeSources.map((c) => c.id as string) : []),
      ...(detailChecklist ? [detailChecklist.id as string] : []),
    ])
  );
  const items = neededChecklistIds.length
    ? await fetchAllRowsIn<ChecklistItemRow>(neededChecklistIds, (ids, from, to) =>
        supabase
          .from("tool_checklist_items")
          .select("*")
          .in("checklist_id", ids)
          .order("id", { ascending: true })
          .range(from, to)
      )
    : [];
  const itemsByChecklist = new Map<string, ChecklistItemRow[]>();
  for (const it of items) {
    const list = itemsByChecklist.get(it.checklist_id) ?? [];
    list.push(it);
    itemsByChecklist.set(it.checklist_id, list);
  }
  const filteredHistoryRows = shownHistoryRows.map((r) => ({ ...r, item_count: (itemsByChecklist.get(r.id) ?? []).length }));

  const {
    initialQuantities,
    initialToolNames,
    initialAdhocItems,
    initialTitle,
    initialProjectId,
    initialTripDate,
    initialHelperCount,
    initialMemo,
  } = merging
    ? (() => {
        const header = mergeChecklistHeader(
          mergeSources.map((c) => ({
            title: c.title,
            project_id: c.project_id,
            trip_date: c.trip_date,
            helper_count: c.helper_count,
            memo: (c.memo as string | null) ?? null,
          }))
        );
        return {
          ...buildInitialFormState(mergeChecklistItems(mergeSources.map((c) => itemsByChecklist.get(c.id) ?? []))),
          initialTitle: header.title,
          initialProjectId: header.projectId,
          initialTripDate: header.tripDate || undefined,
          initialHelperCount: header.helperCount,
          initialMemo: header.memo,
        };
      })()
    : copySource
    ? {
        ...buildInitialFormState(itemsByChecklist.get(copySource.id) ?? []),
        initialTitle: `${copySource.title} (복사)`,
        initialProjectId: "",
        initialTripDate: undefined as string | undefined,
        initialHelperCount: copySource.helper_count != null ? String(copySource.helper_count) : "",
        initialMemo: (copySource.memo as string | null) ?? "",
      }
    : {
        initialQuantities: {},
        initialToolNames: {},
        initialAdhocItems: [],
        initialTitle: "",
        initialProjectId: "",
        initialTripDate: undefined as string | undefined,
        initialHelperCount: "",
        initialMemo: "",
      };

  // 인쇄/엑셀용 상세 목록은 (선택된 품목만이 아니라) 마스터 공구 전체를 순번별로
  // 보여주되, 이 명세서에 실제 담긴 품목만 수량을 채워서 표시함(나머지는 빈칸/회색).
  // 반입반출증 여부는 명세서 저장 시점 스냅샷(체크리스트 항목)이 있으면 그걸 쓰고,
  // 없으면(= 이 명세서에 안 담긴 공구) 공구 마스터의 현재 값을 씀.
  const detailGroups = (() => {
    if (!checklist) return [];
    const checklistItems = itemsByChecklist.get(checklist) ?? [];
    const itemByTool = new Map<string, ChecklistItemRow>();
    for (const it of checklistItems) if (it.tool_id) itemByTool.set(it.tool_id, it);

    const groups = groupToolsBySortOrder(toolMasterRows).map(([sortOrder, groupTools]) => ({
      label: toolGroupLabel(sortOrder),
      items: groupTools.map((t) => {
        const item = itemByTool.get(t.id);
        return {
          id: t.id,
          tool_name: item ? item.tool_name : t.name,
          quantity: item ? item.quantity : "",
          for_access_pass: item ? item.for_access_pass : t.for_access_pass,
        };
      }),
    }));

    const adhoc = checklistItems.filter((it) => !it.tool_id);
    if (adhoc.length > 0) {
      groups.push({
        label: "임의 추가",
        items: adhoc.map((it) => ({
          id: it.id,
          tool_name: it.tool_name,
          quantity: it.quantity,
          for_access_pass: it.for_access_pass,
        })),
      });
    }
    return groups;
  })();
  const popupOpen = Boolean(detailChecklist) || isBlankForm;

  return (
    <div className="space-y-6">
      <div className={popupOpen ? "space-y-6 print:hidden" : "space-y-6"}>
        {/* 네 칸(공구 마스터·새 명세서·이력·메모)을 모두 같은 카드 모양으로 — 예전엔 카드 없는 접힘 제목 2개와 카드 2개가
            섞여 있었음. 새 명세서 카드는 휴대폰에서 공구 칸 자리를 넓게 쓰도록 안쪽 여백을 줄임(명세서 폼 자체 카드는 없앰). */}
        <CollapsibleSection title="공구 마스터 목록">
          <CreatePanel title="공구" fields={toolFields} createAction={createTool} />
          <div className="mt-3">
            <ToolMasterGrid tools={toolMasterRows} />
          </div>
        </CollapsibleSection>

        <CollapsibleSection
          // 이력 표에서 복사·합치기를 누르면 같은 화면 안 이동이라 접힌 칸이 그대로 남아서, 그때마다 새로 그려 펼침
          key={merging ? `merge:${mergeSources.map((c) => c.id).join(",")}` : copySource ? `copy:${copySource.id}` : "new"}
          title="새 공구명세서 만들기"
          defaultOpen={Boolean(copySource) || merging}
          className="max-md:p-3"
          headerExtra={
            <Link
              href="/quality-construction?tab=tools&checklist=__blank__"
              className="text-xs text-slate-500 underline decoration-slate-300 underline-offset-2 hover:text-slate-900 print:hidden"
            >
              폼 인쇄
            </Link>
          }
        >
          {merging && (
            <p className="mb-3 rounded-lg bg-brand-soft px-3 py-2 text-xs text-brand-dark">
              {mergeSources.map((c) => c.title).join(" + ")} — {mergeSources.length}건을 합쳐 채웠습니다(같은 공구는 수량을 더함). 저장하면
              새 명세서가 하나 생기고, 원래 명세서는 그대로입니다.{" "}
              <Link href="/quality-construction?tab=tools" className="underline underline-offset-2">
                합치기 취소
              </Link>
            </p>
          )}
          <ToolChecklistCreateForm
            key={merging ? `merge:${mergeSources.map((c) => c.id).join(",")}` : (copyFrom ?? "new")}
            tools={toolOptions}
            sites={siteOptions}
            projects={projects ?? []}
            initialTitle={initialTitle}
            initialProjectId={initialProjectId}
            initialTripDate={initialTripDate}
            initialHelperCount={initialHelperCount}
            initialMemo={initialMemo}
            initialQuantities={initialQuantities}
            initialToolNames={initialToolNames}
            initialAdhocItems={initialAdhocItems}
            hasSource={Boolean(copySource) || merging}
          />
        </CollapsibleSection>

        <CollapsibleSection
          title="저장된 공구명세서 (이력)"
          headerExtra={
            <ToolChecklistHistoryFilter
              basePath="/quality-construction"
              years={historyYears}
              selectedYear={selectedHistoryYear}
              selectedMonth={selectedHistoryMonth}
              sites={siteOptions}
              selectedSiteId={selectedHistorySiteId}
              currentYear={currentYear}
              recentCount={HISTORY_RECENT_COUNT}
            />
          }
        >
          {selectedHistoryYear === "recent" && siteHistoryRows.length > HISTORY_RECENT_COUNT && (
            <p className="mb-2 text-xs text-slate-400">
              최근 작성한 {HISTORY_RECENT_COUNT}건 (전체 {siteHistoryRows.length}건) · 이전 명세서는 연도·월을 골라서 보세요
            </p>
          )}
          <ToolChecklistHistoryTable rows={filteredHistoryRows} />
        </CollapsibleSection>

        <KnowHowSection
          title="공구 관련 메모"
          itemLabel="메모"
          notes={(knowHowNotes ?? []) as unknown as { id: string; title: string; content: string | null; memo: string | null; created_at: string }[]}
          createAction={createKnowHowBound}
          updateAction={updateKnowHowNote}
          deleteAction={deleteKnowHowNote}
        />
      </div>

      {(detailChecklist || isBlankForm) && (
        <ToolChecklistPopup
          key={checklist}
          report={{
            title: detailChecklist ? detailChecklist.title : "공구명세서 양식",
            helperCount: detailChecklist ? (detailChecklist.helper_count ?? null) : null,
            projectName: detailChecklist ? ((one(detailChecklist.projects) as { name: string } | null)?.name ?? null) : null,
            tripDate: detailChecklist ? detailChecklist.trip_date : null,
            memo: detailChecklist ? ((detailChecklist.memo as string | null) ?? null) : null,
            groups: detailGroups,
            closeHref: "/quality-construction?tab=tools",
            copyHref: detailChecklist ? `/quality-construction?tab=tools&copyFrom=${detailChecklist.id}` : "/quality-construction?tab=tools",
            hideEditActions: isBlankForm,
            companyNames: [
              ...new Set(
                ((companyProfiles ?? []) as { company_name: string | null }[])
                  .map((c) => (c.company_name ?? "").trim())
                  .filter(Boolean)
              ),
            ],
          }}
          form={
            detailChecklist
              ? {
                  tools: toolOptions,
                  sites: siteOptions,
                  projects: projects ?? [],
                  checklistId: detailChecklist.id,
                  ...buildInitialFormState(itemsByChecklist.get(detailChecklist.id) ?? []),
                  initialTitle: detailChecklist.title,
                  initialProjectId: (detailChecklist.project_id as string | null) ?? "",
                  // 출장일을 비워 둔 명세서는 빈칸 그대로(없으면 폼이 오늘 날짜를 채워서 저장 때 바뀌었음)
                  initialTripDate: (detailChecklist.trip_date as string | null) ?? "",
                  initialHelperCount: detailChecklist.helper_count != null ? String(detailChecklist.helper_count) : "",
                  initialMemo: (detailChecklist.memo as string | null) ?? "",
                }
              : undefined
          }
          startEditing={startEditing}
        />
      )}
    </div>
  );
}
