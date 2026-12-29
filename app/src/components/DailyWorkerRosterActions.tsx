"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { downloadXlsx } from "@/lib/xlsxExport";
import { todayString } from "@/lib/format";
import { rosterSummary, rosterTable, rosterTitle, type RosterWorker } from "@/lib/dailyWorkerRoster";

// 일용직 근로자 명단 엑셀·PDF(인쇄)(12/29 사용자 요청). 지금 화면의 명단(인력사무소를 골랐으면 그 사무소만, 화면 기본 순서) 그대로.
// 주민번호·은행·계좌번호는 체크칸을 켤 때만(기본 꺼짐 — 받을 때마다 고르기, 사용자 결정). PDF는 인쇄 창에서 "PDF로 저장"(A4 가로) —
// 인쇄 때는 이 명단만 나오고 화면의 다른 칸은 숨김(페이지 쪽 print:hidden).
export function DailyWorkerRosterActions({
  workers,
  officeName,
  visaReady = false,
  selectedCount = 0,
  canSelect = false,
}: {
  /** 받을 명단 — 표에서 체크한 사람이 있으면 그 사람만(pickRosterWorkers) */
  workers: RosterWorker[];
  officeName: string | null;
  /** 119 SQL 뒤면 체류자격·체류 만료일 칸도 */
  visaReady?: boolean;
  /** 표에서 체크한 사람 수(0 = 체크 없음 → 보이는 명단 전부) — 단추 글자·제목에 "선택 N명" */
  selectedCount?: number;
  /** 표에 체크칸이 있을 때(관리자·직원)만 "체크하면 그 사람만" 안내 */
  canSelect?: boolean;
}) {
  const [includePrivate, setIncludePrivate] = useState(false);
  const [busy, setBusy] = useState(false);
  const today = todayString();
  const title = rosterTitle(officeName, today, selectedCount);
  const scope = selectedCount > 0 ? `선택 ${selectedCount}명 ` : "";
  const table = rosterTable(workers, includePrivate, visaReady);
  const fileName = title.replace(/[\\/:*?"<>|]/g, "_");

  const excel = async () => {
    setBusy(true);
    try {
      await downloadXlsx(
        `${fileName}.xlsx`,
        table.headers,
        table.rows,
        "근로자 명단",
        [[title.replace("_", " · ")], [rosterSummary(workers)]],
        // 엑셀에서 바로 인쇄해도 PDF·인쇄와 같은 A4 가로 한 폭(칸이 많아 세로면 여러 장으로 나뉨)
        { paperSize: 9, orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0 }
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="flex flex-wrap items-center justify-end gap-2 print:hidden">
        {canSelect && (
          <span className={selectedCount > 0 ? "text-xs font-semibold text-brand" : "text-xs text-slate-500"}>
            {selectedCount > 0 ? "표에서 체크한 사람만 받습니다(체크를 풀면 전체)" : "표에서 체크하면 그 사람만 받습니다"}
          </span>
        )}
        <label className="flex items-center gap-1.5 text-sm text-slate-700">
          <input type="checkbox" checked={includePrivate} onChange={(e) => setIncludePrivate(e.target.checked)} />
          주민번호·계좌 포함
        </label>
        <Button size="sm" variant="secondary" onClick={excel} disabled={busy || workers.length === 0}>
          {scope}엑셀
        </Button>
        <Button size="sm" variant="secondary" onClick={() => window.print()} disabled={workers.length === 0}>
          {scope}PDF·인쇄
        </Button>
      </div>
      {includePrivate && (
        <p className="text-right text-xs text-amber-700 print:hidden">
          주민번호·계좌번호가 파일에 들어갑니다 — 받은 파일은 필요한 곳에만 보내 주세요.
        </p>
      )}

      {/* 인쇄 전용 명단(A4 가로) — 인쇄 창에서 "PDF로 저장"하면 PDF 파일 */}
      <style>{`@media print { @page { size: A4 landscape; margin: 10mm; } }`}</style>
      <div className="hidden print:block">
        <div className="mb-2 flex items-end justify-between">
          <h2 className="text-base font-bold">일용직 근로자 명단{officeName ? ` (${officeName})` : ""}
            {selectedCount > 0 ? ` — 선택 ${selectedCount}명` : ""}
          </h2>
          <p className="text-[10px] text-slate-600">
            {rosterSummary(workers)} · 출력일 {today}
          </p>
        </div>
        <table className="w-full border-collapse text-[9px] leading-tight">
          <thead>
            <tr>
              {table.headers.map((h) => (
                <th key={h} className="border border-slate-400 bg-slate-100 px-1 py-1 text-center font-semibold whitespace-nowrap">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.rows.map((row, i) => (
              <tr key={i} className="break-inside-avoid">
                {row.map((cell, j) => (
                  <td
                    key={j}
                    className={`border border-slate-300 px-1 py-0.5 align-top ${table.wide[j] ? "min-w-[8rem] whitespace-pre-wrap" : "whitespace-nowrap"} ${j === 0 ? "text-center" : ""}`}
                  >
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
