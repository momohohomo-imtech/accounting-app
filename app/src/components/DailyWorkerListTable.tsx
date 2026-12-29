"use client";

import type { ComponentProps } from "react";
import { EntityTable } from "@/components/crud/EntityTable";
import { DailyWorkerBulkEditBar } from "@/components/DailyWorkerBulkEditBar";

// 일용직 근로자 표(12/29) — EntityTable에 체크칸 + 일괄 변경 칸(인력사무소·상태·등급·국적·체류자격·만료일)을 붙임. 체크칸은 관리자·직원만
// (canEdit). 서버 화면에서는 함수(일괄 변경 칸 그리기)를 넘길 수 없어서 이 작은 클라이언트 부품을 거침(ProjectListTable과 같은 방식).
export function DailyWorkerListTable({
  canEdit,
  offices,
  visaReady,
  gradeOptions,
  nationalityOptions,
  ...tableProps
}: Omit<ComponentProps<typeof EntityTable>, "selectable"> & {
  canEdit: boolean;
  offices: { id: string; name: string }[];
  visaReady: boolean;
  gradeOptions: string[];
  nationalityOptions: string[];
}) {
  return (
    <EntityTable
      {...tableProps}
      selectable={
        canEdit
          ? {
              noun: "근로자",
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
  );
}
