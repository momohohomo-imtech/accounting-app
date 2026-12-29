"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { bulkUpdateDailyWorkerFields } from "@/lib/actions/daily-workers";
import {
  WORKER_BULK_CLEAR,
  WORKER_BULK_KEEP,
  WORKER_STATUS_OPTIONS,
  workerBulkConfirmText,
  workerBulkFieldCount,
  workerBulkPatchFromForm,
} from "@/lib/dailyWorkerBulkEdit";
import { VISA_OPTIONS } from "@/lib/dailyWorkerVisa";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { inlineFieldClass } from "@/components/ui/field";
import { useConfirm } from "@/components/ConfirmProvider";
import { useGlobalPending } from "@/components/GlobalPendingProvider";
import { cx } from "@/lib/cx";

// 일용직 근로자 일괄 변경 칸(12/29 사용자 요청 "한 번에 여러 명 선택해서 일괄 편집") — "일용직 근로자" 탭 표에서 체크하면 표 위에 뜸.
// 인력사무소·상태·등급·국적·체류자격·체류 만료일(119 SQL 뒤에만) 중 바꿀 칸만 — 기본 "그대로". 바꾸기 전에 확인창에 바꿀 칸을 한 줄씩,
// 저장은 bulkUpdateDailyWorkerFields 한 번. 값 검사·확인 문구는 lib/dailyWorkerBulkEdit.ts.
function BulkRow({ label, changed, children }: { label: string; changed: boolean; children: ReactNode }) {
  return (
    <div className="grid min-w-0 grid-cols-[5.5rem_minmax(0,1fr)] items-center gap-x-2">
      <span className={cx("text-xs", changed ? "font-semibold text-brand" : "text-slate-500")}>
        {label}
        {changed && " ✓"}
      </span>
      <div className="flex min-w-0 flex-wrap items-center gap-1.5">{children}</div>
    </div>
  );
}

export function DailyWorkerBulkEditBar({
  ids,
  offices,
  visaReady,
  gradeOptions,
  nationalityOptions,
  onDone,
  onClear,
}: {
  ids: string[];
  offices: { id: string; name: string }[];
  /** 119 SQL 실행 뒤면 체류자격·만료일 칸도 */
  visaReady: boolean;
  /** 지금 쓰고 있는 등급·국적(골라 쓰기 목록) */
  gradeOptions: string[];
  nationalityOptions: string[];
  onDone: () => void;
  onClear: () => void;
}) {
  const confirm = useConfirm();
  const pending = useGlobalPending();
  const [office, setOffice] = useState(WORKER_BULK_KEEP);
  const [status, setStatus] = useState(WORKER_BULK_KEEP);
  const [grade, setGrade] = useState("");
  const [nationality, setNationality] = useState("");
  const [visa, setVisa] = useState(WORKER_BULK_KEEP);
  const [expiry, setExpiry] = useState("");
  const [clearExpiry, setClearExpiry] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // 칸을 바꾸면 지난 저장 실패 안내는 지움(새 값으로 다시 누를 때까지 예전 안내가 남아 헷갈리지 않게)
  const edit =
    <T,>(set: (v: T) => void) =>
    (v: T) => {
      set(v);
      setError(null);
    };

  const values: Record<string, string> = {
    office_id: office,
    status,
    grade,
    nationality,
    visa_status: visaReady ? visa : WORKER_BULK_KEEP,
    visa_expiry: !visaReady ? "" : clearExpiry ? WORKER_BULK_CLEAR : expiry,
  };
  const officeIds = offices.map((o) => o.id);
  const { patch, error: invalid } = workerBulkPatchFromForm((k) => values[k] ?? null, officeIds);
  const count = workerBulkFieldCount(patch);

  function reset() {
    setOffice(WORKER_BULK_KEEP);
    setStatus(WORKER_BULK_KEEP);
    setGrade("");
    setNationality("");
    setVisa(WORKER_BULK_KEEP);
    setExpiry("");
    setClearExpiry(false);
    setError(null);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (invalid) {
      setError(invalid);
      return;
    }
    if (count === 0) return;
    const officeName = (id: string) => offices.find((o) => o.id === id)?.name ?? id;
    if (!(await confirm(workerBulkConfirmText(ids.length, patch, officeName), { confirmLabel: "바꾸기" }))) return;
    const fd = new FormData();
    for (const id of ids) fd.append("ids", id);
    for (const [k, v] of Object.entries(values)) fd.append(k, v);
    const result = await pending.run(() => bulkUpdateDailyWorkerFields(fd));
    if (result?.error) {
      setError(result.error);
      return;
    }
    reset();
    onDone();
  }

  return (
    <div className="space-y-1 print:hidden">
      <Card padding="none" className="border-slate-300 bg-slate-50 p-3">
        <form onSubmit={handleSubmit} className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-medium text-slate-700">근로자 {ids.length.toLocaleString("ko-KR")}명 선택됨</span>
            <span className="text-xs text-slate-500">바꿀 칸만 고르세요 — 고르지 않은 칸은 그대로(이름·연락처·주민번호·계좌는 안 바뀜)</span>
            <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
              <Button type="submit" size="sm" disabled={count === 0 && !invalid}>
                {count > 1 ? `${count}칸 변경` : "변경"}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  reset();
                  onClear();
                }}
              >
                선택 해제
              </Button>
            </div>
          </div>
          <div className="grid grid-cols-1 gap-x-6 gap-y-2 lg:grid-cols-3">
            <BulkRow label="인력사무소" changed={patch.office_id !== undefined}>
              <select value={office} onChange={(e) => edit(setOffice)(e.target.value)} aria-label="인력사무소" className={inlineFieldClass}>
                <option value={WORKER_BULK_KEEP}>— 그대로 —</option>
                {offices.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </select>
            </BulkRow>
            <BulkRow label="상태" changed={patch.status !== undefined}>
              <select value={status} onChange={(e) => edit(setStatus)(e.target.value)} aria-label="상태" className={inlineFieldClass}>
                <option value={WORKER_BULK_KEEP}>— 그대로 —</option>
                {WORKER_STATUS_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </BulkRow>
            <BulkRow label="등급" changed={patch.grade !== undefined}>
              <input
                value={grade}
                onChange={(e) => edit(setGrade)(e.target.value)}
                list="worker-bulk-grades"
                placeholder="그대로"
                aria-label="등급"
                className={`${inlineFieldClass} w-28`}
              />
              <datalist id="worker-bulk-grades">
                {gradeOptions.map((g) => (
                  <option key={g} value={g} />
                ))}
              </datalist>
            </BulkRow>
            <BulkRow label="국적" changed={patch.nationality !== undefined}>
              <input
                value={nationality}
                onChange={(e) => edit(setNationality)(e.target.value)}
                list="worker-bulk-nationalities"
                placeholder="그대로"
                aria-label="국적"
                className={`${inlineFieldClass} w-32`}
              />
              <datalist id="worker-bulk-nationalities">
                {nationalityOptions.map((n) => (
                  <option key={n} value={n} />
                ))}
              </datalist>
            </BulkRow>
            {visaReady && (
              <BulkRow label="체류자격" changed={patch.visa_status !== undefined}>
                <select value={visa} onChange={(e) => edit(setVisa)(e.target.value)} aria-label="체류자격" className={inlineFieldClass}>
                  <option value={WORKER_BULK_KEEP}>— 그대로 —</option>
                  {VISA_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                  <option value={WORKER_BULK_CLEAR}>— 빈칸으로 —</option>
                </select>
              </BulkRow>
            )}
            {visaReady && (
              <BulkRow label="체류 만료일" changed={patch.visa_expiry !== undefined}>
                <input
                  type="date"
                  value={expiry}
                  disabled={clearExpiry}
                  onChange={(e) => edit(setExpiry)(e.target.value)}
                  aria-label="체류 만료일"
                  className={`${inlineFieldClass} w-40`}
                />
                <label className="flex items-center gap-1 text-xs text-slate-600">
                  <input type="checkbox" checked={clearExpiry} onChange={(e) => edit(setClearExpiry)(e.target.checked)} />
                  빈칸으로
                </label>
              </BulkRow>
            )}
          </div>
          {(error || invalid) && <p className="text-sm text-red-600">{error ?? invalid}</p>}
        </form>
      </Card>
    </div>
  );
}
