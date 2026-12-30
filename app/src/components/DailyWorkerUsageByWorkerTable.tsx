import { Fragment } from "react";
import { cx } from "@/lib/cx";
import { formatDate, formatWon } from "@/lib/format";
import { visaLabel } from "@/lib/dailyWorkerVisa";
import { MONTHLY_DAY_LIMIT, siteLabel, workerBlocksTotal, type WorkerBlock } from "@/lib/dailyWorkerStatement";

// 세무사 제출용 사용내역서 — 근로자별(12/30 사용자 요청·결정 "머리 줄에 인적사항 한 번 쓰는 양식"). 날짜별 양식(`DailyWorkerUsageStatementTable`)과
// 같은 인쇄 문서라 순서가 고정(이름순 → 날짜 빠른 날부터) — 머리글 정렬 없음. 보기만(고치기·지우기는 날짜별 보기에서).
export function DailyWorkerUsageByWorkerTable({ blocks, showVisa = false }: { blocks: WorkerBlock[]; showVisa?: boolean }) {
  const total = workerBlocksTotal(blocks);
  return (
    <div className="overflow-x-auto print:overflow-visible">
      <table className="sticky-col-table w-full text-sm">
        <thead>
          <tr className="border-b border-slate-300 text-xs text-slate-500">
            <th className="py-1.5 pr-2 text-center">번호</th>
            <th className="sticky-col py-1.5 pr-2 text-center">사용일자</th>
            <th className="py-1.5 pr-2 text-center">일차</th>
            <th className="py-1.5 pr-2 text-center">현장</th>
            <th className="py-1.5 pr-2 text-center">일급</th>
            <th className="py-1.5 text-center">비고</th>
          </tr>
        </thead>
        <tbody>
          {blocks.map((block, bi) => (
            <Fragment key={block.workerId}>
              {bi > 0 && (
                <tr aria-hidden>
                  <td colSpan={6} className="h-4 border-0 p-0" />
                </tr>
              )}
              <tr className="border-t-2 border-slate-400 bg-slate-100 print:break-after-avoid">
                <td colSpan={6} className="py-1.5 pr-2">
                  {/* 휴대폰은 표가 화면보다 넓어(칸이 한 줄) 머리 줄 오른쪽(전화·체류자격)이 가려짐 — 보이는 폭 안에서 줄바꿈하고 왼쪽에 붙임.
                      인쇄(A4 폭도 md 미만)는 되돌림 */}
                  <div className="flex flex-wrap items-baseline gap-x-4 gap-y-0.5 max-md:sticky max-md:left-0 max-md:max-w-[calc(100vw-4.5rem)] print:static print:max-w-none">
                    <span className="font-semibold text-slate-900">{block.name}</span>
                    <span className="text-xs text-slate-600">주민번호 {block.residentId || "-"}</span>
                    <span className="text-xs text-slate-600">전화 {block.phone || "-"}</span>
                    {showVisa && <span className="text-xs text-slate-600">체류자격 {visaLabel(block.visaStatus) || "-"}</span>}
                  </div>
                </td>
              </tr>
              {block.rows.map((r, i) => (
                <tr key={r.id} className="border-b border-slate-100">
                  <td className="py-1 pr-2 text-center tabular-nums">{i + 1}</td>
                  <td className="sticky-col whitespace-nowrap py-1 pr-2 text-center tabular-nums">{formatDate(r.use_date)}</td>
                  <td
                    className={cx(
                      "whitespace-nowrap py-1 pr-2 text-center",
                      r.monthlyCount > MONTHLY_DAY_LIMIT ? "font-semibold text-red-600" : "text-slate-600"
                    )}
                  >
                    {r.monthlyCount}일째
                  </td>
                  <td className="py-1 pr-2 text-center max-md:max-w-[10rem] max-md:truncate print:max-w-none print:whitespace-normal">
                    {siteLabel(r)}
                  </td>
                  <td className="whitespace-nowrap py-1 pr-2 text-right tabular-nums">
                    {r.daily_wage != null ? formatWon(r.daily_wage) : "-"}
                  </td>
                  <td className="py-1 text-center text-slate-600">{r.note || "-"}</td>
                </tr>
              ))}
              <tr className="border-b border-slate-400 font-semibold">
                <td colSpan={4} className="py-1.5 pr-2">
                  {block.name} 소계 ({block.days}일)
                </td>
                <td className="whitespace-nowrap py-1.5 pr-2 text-right tabular-nums">{formatWon(block.amount)}</td>
                <td />
              </tr>
            </Fragment>
          ))}
          {blocks.length === 0 && (
            <tr>
              <td colSpan={6} className="py-6 text-center text-slate-400">
                이 기간에 등록된 사용내역이 없습니다.
              </td>
            </tr>
          )}
        </tbody>
        {blocks.length > 0 && (
          <tfoot>
            <tr className="border-t-2 border-slate-900 font-semibold">
              <td colSpan={4} className="py-2 text-center">
                전체 합계 ({total.workers}명 · {total.days}일)
              </td>
              <td className="whitespace-nowrap py-2 pr-2 text-right tabular-nums">{formatWon(total.amount)}</td>
              <td />
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}
