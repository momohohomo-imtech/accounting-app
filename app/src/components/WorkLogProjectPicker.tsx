"use client";

import { useMemo, useState } from "react";
import { ModalPortal } from "@/components/ModalPortal";
import { Button } from "@/components/ui/Button";
import { fieldClass } from "@/components/ui/field";
import { isUnderConstruction, projectStatusLabel } from "@/lib/projectStatus";
import { useEscapeKey } from "@/lib/useEscapeKey";
import type { WorkLogProjectOption } from "@/components/WorkLogRowInput";

function projectNumber(code: string | null) {
  const m = code?.match(/(\d+)$/);
  return m ? Number(m[1]) : 0;
}

// 앞 해 귀속이어도 아직 공사 중(진행중·선지급 공사)이면 뒤 해 목록에도 "2026년" 표시와 함께 보임(12/31 사용자 결정 — 프로젝트 목록의
// 넘어온 프로젝트와 같이, 해가 바뀌어도 연도를 바꾸지 않고 바로 고르게).
function carriedInto(p: WorkLogProjectOption, y: number) {
  return p.year < y && isUnderConstruction(p.status);
}

export function WorkLogProjectPicker({
  projects,
  value,
  onChange,
  defaultYear,
}: {
  /** 이미 그 줄의 현장으로 필터된 프로젝트 목록 — 현장 선택은 그대로 줄 자체에서 처리. */
  projects: WorkLogProjectOption[];
  value: string;
  onChange: (id: string) => void;
  defaultYear: number;
}) {
  const [open, setOpen] = useState(false);
  const [year, setYear] = useState(defaultYear);
  useEscapeKey(open, () => setOpen(false));
  const selected = projects.find((p) => p.id === value);
  // 이미 완료 프로젝트가 선택돼 있으면 다시 열었을 때도 목록에 계속 보이도록 기본값을 맞춤.
  const [showCompleted, setShowCompleted] = useState(Boolean(selected && !isUnderConstruction(selected.status)));

  // 그 날의 해(defaultYear)에 귀속 프로젝트가 없어도 넘어온 프로젝트가 있으면 그 해를 고르기 목록에 넣음(1월 초 등).
  const hasCarriedForDefault = projects.some((p) => carriedInto(p, defaultYear));
  const years = useMemo(
    () =>
      Array.from(new Set([...projects.map((p) => p.year), ...(hasCarriedForDefault ? [defaultYear] : [])])).sort(
        (a, b) => b - a
      ),
    [projects, hasCarriedForDefault, defaultYear]
  );

  // 기본은 진행중(선지급 공사 포함)만, 체크박스로 완료 등 나머지 상태도 함께 보이게. 그 해 프로젝트 먼저(번호(프로젝트코드 뒤 순번) 큰 것이
  // 위로), 그 아래 넘어온 앞 해 프로젝트(최근 해 먼저).
  const listForYear = useMemo(
    () =>
      [...projects]
        .filter((p) => (p.year === year && (showCompleted || isUnderConstruction(p.status))) || carriedInto(p, year))
        .sort((a, b) => b.year - a.year || projectNumber(b.project_code) - projectNumber(a.project_code)),
    [projects, year, showCompleted]
  );

  function openPicker() {
    setYear(years.includes(defaultYear) ? defaultYear : (years[0] ?? defaultYear));
    setOpen(true);
  }

  return (
    <>
      <button type="button" onClick={openPicker} className={`${fieldClass} truncate text-left`}>
        {selected ? `${selected.name}${selected.project_code ? ` (${selected.project_code})` : ""}` : "프로젝트 없음"}
      </button>

      {open && (
        <ModalPortal>
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-brand-ink/50 p-4"
            onClick={() => setOpen(false)}
          >
            <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
              <div className="mb-3 flex items-center justify-between">
                <h3 className="font-semibold text-slate-900">프로젝트 선택</h3>
                <label className="flex items-center gap-1 text-xs text-slate-500">
                  <input
                    type="checkbox"
                    checked={showCompleted}
                    onChange={(e) => setShowCompleted(e.target.checked)}
                    className="h-3.5 w-3.5 accent-slate-900"
                  />
                  완료 프로젝트도 보기
                </label>
              </div>
              <div className="mb-3 flex items-center gap-2">
                <label className="text-xs text-slate-500">연도</label>
                <select value={year} onChange={(e) => setYear(Number(e.target.value))} className={fieldClass}>
                  {years.map((y) => (
                    <option key={y} value={y}>
                      {y}년
                    </option>
                  ))}
                </select>
              </div>
              <div className="max-h-72 space-y-1 overflow-y-auto">
                <button
                  type="button"
                  onClick={() => {
                    onChange("");
                    setOpen(false);
                  }}
                  className={`w-full rounded-lg px-3 py-2 text-left text-sm ${!value ? "bg-brand-navy text-white" : "text-slate-700 hover:bg-slate-100"}`}
                >
                  프로젝트 없음
                </button>
                {listForYear.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      onChange(p.id);
                      setOpen(false);
                    }}
                    className={`w-full rounded-lg px-3 py-2 text-left text-sm ${value === p.id ? "bg-brand-navy text-white" : "text-slate-700 hover:bg-slate-100"}`}
                  >
                    {p.year !== year && (
                      <span className="mr-1.5 inline-block rounded border border-current px-1 align-middle text-[10px] font-semibold leading-4 opacity-75">
                        {p.year}년
                      </span>
                    )}
                    {p.name}
                    {p.project_code ? ` (${p.project_code})` : ""}
                    {p.status !== "ongoing" && (
                      <span className="ml-1.5 text-xs opacity-70">[{projectStatusLabel(p.status)}]</span>
                    )}
                  </button>
                ))}
                {listForYear.length === 0 && (
                  <p className="px-3 py-2 text-sm text-slate-400">
                    해당 연도에 {showCompleted ? "" : "진행중인 "}프로젝트가 없습니다.
                  </p>
                )}
              </div>
              <div className="mt-4 flex justify-end">
                <Button type="button" variant="secondary" size="sm" onClick={() => setOpen(false)}>
                  닫기
                </Button>
              </div>
            </div>
          </div>
        </ModalPortal>
      )}
    </>
  );
}
