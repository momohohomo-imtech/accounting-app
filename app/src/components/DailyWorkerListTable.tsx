"use client";

import { useState, type ComponentProps, type ReactNode } from "react";
import { EntityTable } from "@/components/crud/EntityTable";
import { DailyWorkerBulkEditBar } from "@/components/DailyWorkerBulkEditBar";
import { DailyWorkerRosterActions } from "@/components/DailyWorkerRosterActions";
import { pickRosterWorkers, type RosterWorker } from "@/lib/dailyWorkerRoster";

// 일용직 근로자 표(12/29) — EntityTable에 체크칸 + 일괄 변경 칸(인력사무소·상태·등급·국적·체류자격·만료일)을 붙임. 체크칸은 관리자·직원만
// (canEdit). 서버 화면에서는 함수(일괄 변경 칸 그리기)를 넘길 수 없어서 이 작은 클라이언트 부품을 거침(ProjectListTable과 같은 방식).
// 명단 엑셀·PDF 단추도 여기서 — 체크한 사람이 있으면 그 사람만 받음(12/29 사용자 요청 "선택한 일용공만 다운·인쇄"). 인쇄 전용 명단은
// 화면 카드(print:hidden) 밖에 있어야 인쇄되므로 단추 → 카드(머리 줄 header + 표) 순서로 그림.
export function DailyWorkerListTable({
  canEdit,
  offices,
  visaReady,
  gradeOptions,
  nationalityOptions,
  rosterWorkers,
  officeName,
  header,
  ...tableProps
}: Omit<ComponentProps<typeof EntityTable>, "selectable"> & {
  canEdit: boolean;
  offices: { id: string; name: string }[];
  visaReady: boolean;
  gradeOptions: string[];
  nationalityOptions: string[];
  /** 명단 엑셀·인쇄에 쓰는 근로자(표 줄과 같은 id, 화면 순서) */
  rosterWorkers: (RosterWorker & { id: string })[];
  officeName: string | null;
  /** 표 카드 맨 위(체류 만료 확인 줄) */
  header?: ReactNode;
}) {
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const ids = canEdit ? selectedIds : [];
  const picked = pickRosterWorkers(rosterWorkers, ids);
  const selectedCount = ids.length > 0 ? picked.length : 0;

  return (
    <>
      <DailyWorkerRosterActions
        workers={picked}
        officeName={officeName}
        visaReady={visaReady}
        selectedCount={selectedCount}
        canSelect={canEdit}
      />
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm print:hidden">
        {header}
        <EntityTable
          {...tableProps}
          selectable={
            canEdit
              ? {
                  noun: "근로자",
                  onSelectionChange: setSelectedIds,
                  renderBar: (ids, clear) => (
                    <DailyWorkerBulkEditBar
                      ids={ids}
                      offices={offices}
                      visaReady={visaReady}
                      gradeOptions={gradeOptions}
                      nationalityOptions={nationalityOptions}
                      onDone={clear}
                      onClear={clear}
                    />
                  ),
                }
              : undefined
          }
        />
      </div>
    </>
  );
}
