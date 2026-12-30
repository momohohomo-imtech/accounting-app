"use client";

import { downloadDailyWorkerUsageStatementXlsx, downloadUsageByWorkerXlsx } from "@/lib/xlsxExport";
import { Button } from "@/components/ui/Button";
import { PrintButton } from "@/components/PrintButton";
import { visaLabel } from "@/lib/dailyWorkerVisa";
import {
  buildStatementBlocks,
  buildWorkerBlocks,
  blockDateLabel,
  MONTHLY_DAY_LIMIT,
  siteLabel,
  type StatementRow,
  type StatementView,
} from "@/lib/dailyWorkerStatement";

export function DailyWorkerUsageStatementExportButtons({
  rows,
  periodLabel,
  showVisa = false,
  view = "date",
}: {
  rows: StatementRow[];
  periodLabel: string;
  /** 체류자격 칸(119 SQL 뒤) */
  showVisa?: boolean;
  /** 근로자별 보기면 근로자별 엑셀(12/30) — 인쇄는 화면에 보이는 양식 그대로 */
  view?: StatementView;
}) {
  async function handleExport() {
    if (view === "worker") {
      const blocks = buildWorkerBlocks(rows).map((b) => ({
        name: b.name,
        residentId: b.residentId || "-",
        phone: b.phone || "-",
        visa: visaLabel(b.visaStatus) || "-",
        rows: b.rows.map((r) => ({
          use_date: r.use_date,
          monthlyCount: r.monthlyCount,
          siteName: siteLabel(r),
          dailyWage: r.daily_wage,
          note: r.note ?? "-",
        })),
        days: b.days,
        amount: b.amount,
      }));
      await downloadUsageByWorkerXlsx(
        `일용직_사용내역서_근로자별_${periodLabel}.xlsx`,
        periodLabel.replace(/_/g, " "),
        blocks,
        MONTHLY_DAY_LIMIT,
        showVisa
      );
      return;
    }
    const blocks = buildStatementBlocks(rows);
    const total = rows.reduce((s, r) => s + (r.daily_wage ?? 0), 0);

    const exportItems = blocks.flatMap((block, i) => {
      const entries = block.rows.map((r) => ({
        kind: "entry" as const,
        use_date: r.use_date,
        siteName: block.siteName,
        name: r.name,
        monthlyCount: r.monthlyCount,
        residentId: r.resident_id ?? "-",
        phone: r.phone ?? "-",
        visa: visaLabel(r.visa_status) || "-",
        dailyWage: r.daily_wage,
        note: r.note ?? "-",
      }));
      const subtotal = {
        kind: "subtotal" as const,
        label: `${block.siteName} ${blockDateLabel(block)} 소계 (${block.days}일 · ${block.rows.length}건)`,
        amount: block.amount,
      };
      const gap = i < blocks.length - 1 ? [{ kind: "gap" as const }] : [];
      return [...entries, subtotal, ...gap];
    });

    await downloadDailyWorkerUsageStatementXlsx(
      `일용직_사용내역서_${periodLabel}.xlsx`,
      // 파일 이름은 "2026년_12월", 엑셀 안 제목·지급액 줄은 띄어 써서 "2026년 12월"(12/29 상세 점검 — 예전엔 제목에도 "_")
      periodLabel.replace(/_/g, " "),
      total,
      exportItems,
      MONTHLY_DAY_LIMIT,
      showVisa
    );
  }

  return (
    <div className="flex shrink-0 flex-nowrap gap-2 print:hidden">
      <PrintButton />
      <Button variant="secondary" size="sm" onClick={handleExport}>
        엑셀 다운로드
      </Button>
    </div>
  );
}
