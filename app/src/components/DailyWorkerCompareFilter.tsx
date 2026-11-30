"use client";

import { useRouter } from "next/navigation";
import { inlineFieldClass } from "@/components/ui/field";
import { cx } from "@/lib/cx";

// 일용직 "사용내역 비교" 기간 고르기 — 연도 + 시작 달 ~ 끝 달(11/30 사용자 요청 "달 지정해서요 예를 들어 9-11월"). 주소 months=9-11.
const PRESETS = [
  { label: "전체", start: 1, end: 12 },
  { label: "상반기", start: 1, end: 6 },
  { label: "하반기", start: 7, end: 12 },
];
const MONTHS = Array.from({ length: 12 }, (_, i) => i + 1);

export function DailyWorkerCompareFilter({
  years,
  year,
  start,
  end,
}: {
  years: number[];
  year: number;
  start: number;
  end: number;
}) {
  const router = useRouter();

  function go(y: number, s: number, e: number) {
    router.push(`/daily-workers?tab=compare&year=${y}&months=${Math.min(s, e)}-${Math.max(s, e)}`, { scroll: false });
  }

  return (
    <div className="flex flex-wrap items-center gap-2 print:hidden">
      <select value={year} onChange={(e) => go(Number(e.target.value), start, end)} aria-label="연도" className={`${inlineFieldClass} shrink-0`}>
        {years.map((y) => (
          <option key={y} value={y}>
            {y}년
          </option>
        ))}
      </select>
      <span className="flex shrink-0 items-center gap-1.5 text-sm text-slate-600">
        <select
          value={start}
          // 시작 달을 끝 달 뒤로 고르면 끝 달도 같이
          onChange={(e) => {
            const s = Number(e.target.value);
            go(year, s, Math.max(s, end));
          }}
          aria-label="시작 달"
          className={inlineFieldClass}
        >
          {MONTHS.map((m) => (
            <option key={m} value={m}>
              {m}월
            </option>
          ))}
        </select>
        ~
        <select
          value={end}
          onChange={(e) => {
            const v = Number(e.target.value);
            go(year, Math.min(start, v), v);
          }}
          aria-label="끝 달"
          className={inlineFieldClass}
        >
          {MONTHS.map((m) => (
            <option key={m} value={m}>
              {m}월
            </option>
          ))}
        </select>
      </span>
      <span className="flex shrink-0 gap-1">
        {PRESETS.map((p) => (
          <button
            key={p.label}
            type="button"
            onClick={() => go(year, p.start, p.end)}
            className={cx(
              "shrink-0 rounded-lg border px-2.5 py-1.5 text-xs transition-colors",
              start === p.start && end === p.end
                ? "border-brand-navy bg-brand-navy text-white"
                : "border-slate-300 text-slate-600 hover:bg-slate-100"
            )}
          >
            {p.label}
          </button>
        ))}
      </span>
    </div>
  );
}
