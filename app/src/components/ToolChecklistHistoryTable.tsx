"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { formatDate } from "@/lib/format";
import { deleteToolChecklist } from "@/lib/actions/toolChecklists";
import { Button } from "@/components/ui/Button";
import { useConfirm } from "@/components/ConfirmProvider";
import { useGlobalPending } from "@/components/GlobalPendingProvider";
import { compareToolChecklistDay } from "@/lib/listOrder";

type HistoryRow = {
  id: string;
  title: string;
  project_name: string | null;
  trip_date: string | null;
  item_count: number;
  created_at: string;
};

type SortKey = "title" | "project_name" | "trip_date" | "item_count" | "created_at";

function DeleteButton({ id }: { id: string }) {
  const router = useRouter();
  const confirm = useConfirm();
  const globalPending = useGlobalPending();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleDelete() {
    if (!(await confirm("이 체크리스트를 삭제하시겠습니까?", { danger: true }))) return;
    setPending(true);
    setError(null);
    const fd = new FormData();
    fd.append("id", id);
    // 실패하면 이유를 보여 줌 — 예전엔 결과를 버려서 안 지워져도 아무 표시가 없었음
    const result = await globalPending.run(() => deleteToolChecklist(fd));
    setPending(false);
    if (result?.error) {
      setError(`삭제하지 못했습니다: ${result.error}`);
      return;
    }
    router.refresh();
  }

  return (
    <span className="inline-flex flex-col items-end gap-1">
      <Button variant="danger" size="xs" type="button" disabled={pending} onClick={handleDelete}>
        삭제
      </Button>
      {error && <span className="max-w-[16rem] whitespace-normal text-left text-xs text-red-600">{error}</span>}
    </span>
  );
}

export function ToolChecklistHistoryTable({ rows }: { rows: HistoryRow[] }) {
  // 기본 순서 = 출장일 최신순(11/7 사용자 결정 — 출장일이 없으면 저장한 날 자리, 같은 날은 나중에 저장한 것이 위)
  const [sortKey, setSortKey] = useState<SortKey>("trip_date");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  // 합쳐서 새로 작성(12/10) — 체크한 명세서(보이는 줄 중)를 표 순서대로 새 명세서 칸에 합쳐 채움(원래 명세서는 그대로)
  const [picked, setPicked] = useState<Set<string>>(new Set());

  function handleSort(key: SortKey) {
    if (key === sortKey) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDir("desc");
    }
  }

  const sorted = useMemo(() => {
    const copy = [...rows];
    copy.sort((a, b) => {
      if (sortKey === "trip_date") {
        const cmp = compareToolChecklistDay(a, b);
        return sortDir === "asc" ? cmp : -cmp;
      }
      const va = a[sortKey];
      const vb = b[sortKey];
      const cmp =
        typeof va === "number" && typeof vb === "number" ? va - vb : String(va ?? "").localeCompare(String(vb ?? ""));
      return sortDir === "asc" ? cmp : -cmp;
    });
    return copy;
  }, [rows, sortKey, sortDir]);

  function headerButton(key: SortKey, label: string) {
    return (
      <button type="button" onClick={() => handleSort(key)} className="inline-flex items-center gap-1 hover:text-slate-800">
        {label}
        {sortKey === key && <span className="text-[10px]">{sortDir === "asc" ? "▲" : "▼"}</span>}
      </button>
    );
  }

  const pickedInOrder = sorted.filter((r) => picked.has(r.id));
  function togglePick(id: string, on: boolean) {
    setPicked((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  return (
    <>
    <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-slate-500 print:hidden">
      {pickedInOrder.length >= 2 ? (
        <>
          <Link
            href={`/quality-construction?tab=tools&mergeFrom=${pickedInOrder.map((r) => r.id).join(",")}`}
            className="rounded-lg bg-brand-navy px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-dark"
          >
            {pickedInOrder.length}건 합쳐서 새로 작성
          </Link>
          <button type="button" onClick={() => setPicked(new Set())} className="underline underline-offset-2 hover:text-slate-800">
            선택 해제
          </button>
        </>
      ) : (
        <span>합칠 명세서를 2개 이상 체크하면 하나로 합쳐 새로 작성할 수 있습니다(원래 명세서는 그대로).</span>
      )}
    </div>
    <div className="overflow-x-auto">
      <table className="sticky-col-table w-full min-w-[700px] text-sm">
        <thead>
          <tr className="border-b border-slate-200 text-left text-slate-500">
            <th className="w-8 pb-2 pr-2 print:hidden">
              <span className="sr-only">합칠 명세서 선택</span>
            </th>
            <th className="sticky-col pb-2 pr-4">{headerButton("title", "제목")}</th>
            <th className="pb-2 pr-4">{headerButton("project_name", "프로젝트")}</th>
            <th className="pb-2 pr-4">{headerButton("trip_date", "출장일")}</th>
            <th className="pb-2 pr-4 text-right">{headerButton("item_count", "공구 개수")}</th>
            <th className="pb-2 pr-4">{headerButton("created_at", "저장일")}</th>
            <th className="pb-2 text-right print:hidden">관리</th>
          </tr>
        </thead>
        <tbody>
          {sorted.map((r) => (
            <tr key={r.id} className="border-b border-slate-100 last:border-0">
              <td className="py-2 pr-2 print:hidden">
                <input
                  type="checkbox"
                  aria-label={`${r.title} 합치기 선택`}
                  checked={picked.has(r.id)}
                  onChange={(e) => togglePick(r.id, e.target.checked)}
                  className="h-4 w-4"
                />
              </td>
              <td className="sticky-col py-2 pr-4">
                <Link
                  href={`/quality-construction?tab=tools&checklist=${r.id}`}
                  className="text-slate-700 underline decoration-slate-300 underline-offset-2 hover:text-slate-900"
                >
                  {r.title}
                </Link>
              </td>
              <td className="py-2 pr-4 text-slate-600">{r.project_name ?? "-"}</td>
              <td className="py-2 pr-4 text-slate-600">{r.trip_date ? formatDate(r.trip_date) : "-"}</td>
              <td className="py-2 pr-4 text-right tabular-nums text-slate-700">{r.item_count}개</td>
              <td className="py-2 pr-4 text-slate-500">{formatDate(r.created_at)}</td>
              <td className="py-2 text-right print:hidden">
                <div className="flex justify-end gap-2">
                  <Link
                    href={`/quality-construction?tab=tools&checklist=${r.id}&edit=1`}
                    className="text-xs text-slate-500 underline decoration-slate-300 underline-offset-2 hover:text-slate-900"
                  >
                    수정
                  </Link>
                  <Link
                    href={`/quality-construction?tab=tools&copyFrom=${r.id}`}
                    className="text-xs text-slate-500 underline decoration-slate-300 underline-offset-2 hover:text-slate-900"
                  >
                    복사
                  </Link>
                  <DeleteButton id={r.id} />
                </div>
              </td>
            </tr>
          ))}
          {sorted.length === 0 && (
            <tr>
              <td colSpan={7} className="py-8 text-center text-slate-400">
                저장된 체크리스트가 없습니다.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
    </>
  );
}
