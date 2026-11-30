"use client";

import { useRouter } from "next/navigation";
import { inlineFieldClass } from "@/components/ui/field";

export function DailyWorkerTaxFilter({
  years,
  selectedYear,
  selectedMonth,
}: {
  years: number[];
  selectedYear: number;
  selectedMonth: number | "all";
}) {
  const router = useRouter();

  function navigate(year: number, month: number | "all") {
    router.push(`/daily-workers?tab=tax&year=${year}&month=${month}`, { scroll: false });
  }

  return (
    <div className="flex gap-2 print:hidden">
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
