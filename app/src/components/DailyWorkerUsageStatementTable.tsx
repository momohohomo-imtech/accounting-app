"use client";

import { Fragment, useMemo, useState } from "react";
import { cx } from "@/lib/cx";
import { formatDate, formatWon } from "@/lib/format";
import { blockDateLabel, buildStatementBlocks, MONTHLY_DAY_LIMIT, type StatementRow } from "@/lib/dailyWorkerStatement";
import { updateDailyWorkerUsageLogRecord, deleteDailyWorkerUsageLogRecord } from "@/lib/actions/daily-worker-usage-logs";
import { useConfirm } from "@/components/ConfirmProvider";
import { useGlobalPending } from "@/components/GlobalPendingProvider";
import { MoneyInput } from "@/components/ui/MoneyInput";
import { visaLabel } from "@/lib/dailyWorkerVisa";

type WorkerOption = { id: string; name: string };
type SiteOption = { id: string; name: string };

const inputClass = "w-full rounded-lg border border-slate-300 px-2 py-1 text-sm";
export function DailyWorkerUsageStatementTable({
  rows,
  workers,
  sites,
  showVisa = false,
}: {
  rows: StatementRow[];
  workers: WorkerOption[];
  sites: SiteOption[];
  /** 체류자격 칸(119 SQL 뒤, 12/29 사용자 요청 — 전화번호 뒤) */
  showVisa?: boolean;
}) {
  const COLS = showVisa ? 9 : 8;
  const confirm = useConfirm();
  const pending = useGlobalPending();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [wageMultiplier, setWageMultiplier] = useState<1 | 1.5 | 2>(1);
  const [openBlocks, setOpenBlocks] = useState<Set<string>>(new Set());
  const [dateSortDir, setDateSortDir] = useState<"asc" | "desc">("desc");
  const [actionError, setActionError] = useState<string | null>(null);

  const blocks = useMemo(() => {
    const built = buildStatementBlocks(rows);
    // 블록 내부(연속일 소계)는 항상 날짜순 유지 — 전체 블록이 나열되는 순서만 토글.
    return dateSortDir === "desc" ? built : [...built].reverse();
  }, [rows, dateSortDir]);
  const rowNoById = useMemo(() => {
    const map = new Map<string, number>();
    let n = 0;
    for (const block of blocks) for (const r of block.rows) map.set(r.id, ++n);
    return map;
  }, [blocks]);
  const total = rows.reduce((s, r) => s + (r.daily_wage ?? 0), 0);

  function toggleBlock(id: string) {
    setOpenBlocks((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function handleSaveEdit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    if (!(await confirm("수정 내용을 저장하시겠습니까?"))) return;
    const fd = new FormData(form);
    if (wageMultiplier !== 1) {
      const base = Number(fd.get("daily_wage") ?? 0);
      fd.set("daily_wage", String(base * wageMultiplier));
    }
    setActionError(null);
    const result = await pending.run(() => Promise.resolve(updateDailyWorkerUsageLogRecord(fd)));
    if (result?.error) {
      setActionError(result.error);
      return;
    }
    setEditingId(null);
    setWageMultiplier(1);
  }

  async function handleConfirmDelete(id: string) {
    if (!(await confirm("이 사용내역을 삭제하시겠습니까?", { danger: true, confirmLabel: "삭제" }))) return;
    setActionError(null);
    const fd = new FormData();
    fd.append("id", id);
    const result = await pending.run(() => Promise.resolve(deleteDailyWorkerUsageLogRecord(fd)));
    if (result?.error) setActionError(result.error);
  }

  return (
    <>
    {actionError && <p className="mb-2 text-sm text-red-600 print:hidden">{actionError}</p>}
    {/* 휴대폰: 표를 옆으로 넘기고(칸 한 줄, 이름 칸 고정) — 스크롤 상자 없이 두면 카드 밖으로 넘친 칸(일급 등)이
        잘려서 안 보였음. @container: 소계·수정 줄을 보이는 폭(100cqw)에 맞춰 왼쪽에 붙여 두는 기준. */}
    <div className="@container overflow-x-auto print:overflow-visible">
    <table className="sticky-col-table w-full text-sm">
      <thead>
        <tr className="border-b border-slate-300 text-slate-500">
          <th className="py-1.5 pr-2 text-center">번호</th>
          <th className="py-1.5 pr-2 text-center">
            <button
              type="button"
              onClick={() => setDateSortDir((d) => (d === "desc" ? "asc" : "desc"))}
              className="inline-flex items-center gap-0.5 print:pointer-events-none"
            >
              사용일자 <span className="text-[10px]">{dateSortDir === "desc" ? "▼" : "▲"}</span>
            </button>
          </th>
          <th className="sticky-col py-1.5 pr-2 text-center">이름</th>
          <th className="py-1.5 pr-2 text-center">주민번호</th>
          <th className="py-1.5 pr-2 text-center">전화번호</th>
          {showVisa && <th className="py-1.5 pr-2 text-center">체류자격</th>}
          <th className="py-1.5 pr-2 text-center">일급</th>
          <th className="py-1.5 pr-2 text-center">비고</th>
          <th className="py-1.5 text-center print:hidden">관리</th>
        </tr>
      </thead>
      <tbody>
        {blocks.map((block) => {
          const open = openBlocks.has(block.id);
          const summary = `${block.siteName} · ${blockDateLabel(block)} · 소계 (${block.days}일 · ${block.rows.length}건)`;
          return (
            <Fragment key={block.id}>
              {/* 화면: 묶음 머리 줄(누르면 내역이 그 아래로 펼쳐짐 — 11/30 사용자 요청 "위로 펴지는 걸 아래로"). 인쇄(세무사 제출 문서)는
                  예전 모양 그대로 내역 → 소계 줄(아래 print 전용 줄)이라 이 줄은 인쇄에서 뺌. */}
              <tr className="border-b border-slate-300 bg-slate-50 font-semibold text-slate-800 print:hidden">
                <td colSpan={COLS} className="py-1.5 pr-2">
                  <button
                    type="button"
                    onClick={() => toggleBlock(block.id)}
                    aria-expanded={open}
                    // 휴대폰: 표 전체 폭(옆으로 넘겨야 보이는 곳)이 아니라 보이는 폭에 맞춰 왼쪽에 고정 — 소계 금액이 화면 밖에 있었음.
                    className="flex w-full items-center justify-between gap-2 text-left max-md:sticky max-md:left-0 max-md:w-[100cqw]"
                  >
                    <span className="flex items-center gap-1.5">
                      <span className="text-xs text-slate-400">{open ? "▼" : "▶"}</span>
                      {summary}
                    </span>
                    <span className="shrink-0 whitespace-nowrap">{formatWon(block.amount)}</span>
                  </button>
                </td>
              </tr>
              {block.rows.map((r) => {
                const rowNo = rowNoById.get(r.id) ?? 0;
                const hiddenOnScreen = !open && "hidden print:table-row";

                if (editingId === r.id) {
                  return (
                    <tr key={r.id} className={cx("border-b border-slate-200 bg-slate-50", hiddenOnScreen)}>
                      <td colSpan={COLS} className="py-3 pr-2">
                        <form
                          onSubmit={handleSaveEdit}
                          className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-6 max-md:sticky max-md:left-0 max-md:w-[100cqw] print:static print:w-auto"
                        >
                          <input type="hidden" name="id" value={r.id} />
                          <input type="date" name="use_date" required defaultValue={r.use_date} className={inputClass} />
                          <select name="daily_worker_id" required defaultValue={r.daily_worker_id} className={inputClass}>
                            {workers.map((w) => (
                              <option key={w.id} value={w.id}>
                                {w.name}
                              </option>
                            ))}
                          </select>
                          <select name="site_id" defaultValue={r.site_id ?? ""} className={inputClass}>
                            <option value="">현장 선택</option>
                            {sites.map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.name}
                              </option>
                            ))}
                          </select>
                          <MoneyInput
                            name="daily_wage"
                            defaultValue={r.daily_wage ?? ""}
                            placeholder="일급"
                            className={inputClass}
                          />
                          <div className="flex items-center gap-3 px-1 text-xs text-slate-600">
                            <label className="flex items-center gap-1">
                              <input
                                type="checkbox"
                                checked={wageMultiplier === 1.5}
                                onChange={() => setWageMultiplier((m) => (m === 1.5 ? 1 : 1.5))}
                                className="h-4 w-4"
                              />
                              1.5배
                            </label>
                            <label className="flex items-center gap-1">
                              <input
                                type="checkbox"
                                checked={wageMultiplier === 2}
                                onChange={() => setWageMultiplier((m) => (m === 2 ? 1 : 2))}
                                className="h-4 w-4"
                              />
                              2배
                            </label>
                          </div>
                          <input name="note" defaultValue={r.note ?? ""} placeholder="비고" className={inputClass} />
                          <div className="flex gap-2 lg:col-span-2">
                            <button
                              type="submit"
                              className="rounded-lg bg-brand-navy px-3 py-1 text-xs font-semibold text-white hover:bg-brand-dark"
                            >
                              저장
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingId(null);
                                setWageMultiplier(1);
                              }}
                              className="rounded-lg border border-slate-300 px-3 py-1 text-xs text-slate-600 hover:bg-slate-100"
                            >
                              취소
                            </button>
                          </div>
                        </form>
                      </td>
                    </tr>
                  );
                }

                return (
                  <tr key={r.id} className={cx("border-b border-slate-100 text-slate-700", hiddenOnScreen)}>
                    <td className="py-1.5 pr-2 text-center">{rowNo}</td>
                    <td className="py-1.5 pr-2 text-center">{formatDate(r.use_date)}</td>
                    <td className="sticky-col py-1.5 pr-2 text-center">
                      {r.name}{" "}
                      <span
                        className={
                          r.monthlyCount > MONTHLY_DAY_LIMIT
                            ? "text-[10px] font-semibold text-red-600"
                            : "text-[10px] text-slate-400"
                        }
                      >
                        {r.monthlyCount}일째
                      </span>
                    </td>
                    <td className="py-1.5 pr-2 text-center">{r.resident_id ?? "-"}</td>
                    <td className="py-1.5 pr-2 text-center">{r.phone ?? "-"}</td>
                    {showVisa && <td className="py-1.5 pr-2 text-center">{visaLabel(r.visa_status) || "-"}</td>}
                    <td className="py-1.5 pr-2 text-center">{r.daily_wage != null ? formatWon(r.daily_wage) : "-"}</td>
                    <td className="py-1.5 pr-2 text-center">{r.note ?? "-"}</td>
                    <td className="py-1.5 text-center print:hidden">
                      <div className="flex justify-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(r.id);
                            setWageMultiplier(1);
                          }}
                          className="rounded-lg border border-slate-300 px-2 py-0.5 text-xs text-slate-600 hover:bg-slate-100"
                        >
                          수정
                        </button>
                        <button
                          type="button"
                          onClick={() => handleConfirmDelete(r.id)}
                          className="rounded-lg border border-red-200 px-2 py-0.5 text-xs text-red-600 hover:bg-red-50"
                        >
                          삭제
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {/* 인쇄 전용 소계 줄 — 세무사 제출 문서는 예전처럼 내역 아래에 소계(화면은 위 머리 줄이 소계). */}
              <tr className="hidden border-b-2 border-slate-300 bg-slate-50 font-semibold text-slate-800 print:table-row">
                <td colSpan={COLS} className="py-1.5 pr-2">
                  <div className="flex w-full items-center justify-between gap-2 text-left">
                    <span>{summary}</span>
                    <span className="shrink-0 whitespace-nowrap">{formatWon(block.amount)}</span>
                  </div>
                </td>
              </tr>
              <tr aria-hidden="true">
                <td colSpan={COLS} className="h-4 border-0 p-0" />
              </tr>
            </Fragment>
          );
        })}
        {blocks.length === 0 && (
          <tr>
            <td colSpan={COLS} className="py-6 text-center text-slate-400">
              해당 기간의 사용내역이 없습니다.
            </td>
          </tr>
        )}
      </tbody>
      {rows.length > 0 && (
        <tfoot>
          <tr className="border-t-2 border-slate-900 font-semibold text-slate-900">
            <td colSpan={showVisa ? 6 : 5} className="py-2 text-center">
              전체 합계 ({rows.length}건)
            </td>
            <td className="py-2 text-center">{formatWon(total)}</td>
            <td colSpan={2} />
          </tr>
        </tfoot>
      )}
    </table>
    </div>
    </>
  );
}
