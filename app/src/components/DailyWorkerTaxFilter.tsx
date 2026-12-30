"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { inlineFieldClass } from "@/components/ui/field";
import { cx } from "@/lib/cx";
import type { StatementView } from "@/lib/dailyWorkerStatement";

export function taxTabHref(year: number, month: number | "all", view: StatementView) {
  return `/daily-workers?tab=tax&year=${year}&month=${month}${view === "worker" ? "&view=worker" : ""}`;
}

export function DailyWorkerTaxFilter({
  years,
  selectedYear,
  selectedMonth,
  view = "date",
}: {
  years: number[];
  selectedYear: number;
  selectedMonth: number | "all";
  /** 사용내역서 보기(12/30 사용자 결정 "고르기 단추") — 연도·달을 바꿔도 그대로 */
  view?: StatementView;
}) {
  const router = useRouter();

  function navigate(year: number, month: number | "all") {
    router.push(taxTabHref(year, month, view), { scroll: false });
  }

  const viewLink = (v: StatementView, label: string) => (
    <Link
      href={taxTabHref(selectedYear, selectedMonth, v)}
      replace
      scroll={false}
      aria-current={view === v ? "page" : undefined}
      className={cx(
        "whitespace-nowrap px-3 py-1.5 text-sm",
        view === v ? "bg-brand text-white font-semibold" : "bg-white text-slate-600 hover:bg-slate-50"
      )}
    >
      {label}
    </Link>
  );

  return (
    <div className="flex flex-wrap gap-2 print:hidden">
      <div role="group" aria-label="사용내역서 보기" className="flex overflow-hidden rounded-lg border border-slate-300">
        {viewLink("date", "날짜별")}
        {viewLink("worker", "근로자별")}
      </div>
      <select value={selectedYear} onChange={(e) => navigate(Number(e.target.value), selectedMonth)} className={inlineFieldClass}>
        {years.map((y) => (
          <option key={y} value={y}>
            {y}년
          </option>
        ))}
      </select>
      <select
        value={selectedMonth}
        onChange={(e) => navigate(selectedYear, e.target.value === "all" ? "all" : Number(e.target.value))}
        aria-label="달"
        className={inlineFieldClass}
      >
        {/* 그 해 전체 달(11/30 사용자 요청) */}
        <option value="all">전체</option>
        {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
          <option key={m} value={m}>
            {m}월
          </option>
        ))}
      </select>
    </div>
  );
}
