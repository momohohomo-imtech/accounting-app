"use client";

import { useRouter } from "next/navigation";
import { bankListHref } from "@/lib/bankSearch";

// fieldClass는 w-full이 있어서 여러 select가 한 줄에서 폭을 다투다 넘쳐버림 —
// 이 필터는 내용 길이에 맞는 좁은 폭이 필요해 별도 클래스를 쓴다(w-full 없음).
const compactSelectClass =
  "shrink-0 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-900 hover:border-slate-400 focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/10";

const PERIOD_OPTIONS = [
  { value: "all", label: "전체 기간" },
  { value: "q1", label: "1분기 (1~3월)" },
  { value: "q2", label: "2분기 (4~6월)" },
  { value: "q3", label: "3분기 (7~9월)" },
  { value: "q4", label: "4분기 (10~12월)" },
  ...Array.from({ length: 12 }, (_, i) => ({ value: String(i + 1), label: `${i + 1}월` })),
];

// 연도 "전체 연도"(12/10 — 은행 거래 검색을 모든 해에서) — 그때 기간은 전체로 고정(고르는 칸은 막음). 검색어(?q=)는 필터를 바꿔도 그대로(lib/bankSearch.ts).
export function BankTransactionFilter({
  years,
  selectedYear,
  selectedPeriod,
  showDeposit,
  showWithdrawal,
  accounts,
  excludedAccountIds,
  query,
  flaggedOnly = false,
}: {
  years: number[];
  selectedYear: number | "all";
  selectedPeriod: string;
  showDeposit: boolean;
  showWithdrawal: boolean;
  accounts: { id: string; name: string }[];
  excludedAccountIds: string[];
  query: string;
  // 체크한 거래만(?flag=1) — 다른 필터를 바꿔도 그대로
  flaggedOnly?: boolean;
}) {
  const router = useRouter();
  const excludedSet = new Set(excludedAccountIds);

  function navigate(
    year: number | string,
    period: string,
    deposit: boolean,
    withdrawal: boolean,
    excluded: Set<string>
  ) {
    const href = bankListHref({
      year: year === "all" ? "all" : Number(year),
      period,
      deposit,
      withdrawal,
      excludedAccountIds: Array.from(excluded),
      q: query,
      flaggedOnly,
    });
    router.push(href, { scroll: false });
  }

  function toggleAccount(id: string, checked: boolean) {
    const next = new Set(excludedSet);
    if (checked) next.delete(id);
    else next.add(id);
    navigate(selectedYear, selectedPeriod, showDeposit, showWithdrawal, next);
  }

  return (
    <div className="flex flex-wrap items-center gap-2 print:hidden">
      <select
        aria-label="연도"
        value={selectedYear}
        onChange={(e) => navigate(e.target.value, selectedPeriod, showDeposit, showWithdrawal, excludedSet)}
        className={compactSelectClass}
      >
        <option value="all">전체 연도</option>
        {years.map((y) => (
          <option key={y} value={y}>
            {y}년
          </option>
        ))}
      </select>
      <select
        aria-label="기간"
        value={selectedYear === "all" ? "all" : selectedPeriod}
        disabled={selectedYear === "all"}
        title={selectedYear === "all" ? "전체 연도에서는 기간이 전체입니다" : undefined}
        onChange={(e) => navigate(selectedYear, e.target.value, showDeposit, showWithdrawal, excludedSet)}
        className={`${compactSelectClass} disabled:cursor-not-allowed`}
        // 입력칸 색은 globals.css 규칙이 이겨서 클래스로는 안 바뀜 — 막힌 칸은 style로 흐리게
        style={selectedYear === "all" ? { backgroundColor: "#f8fafc", color: "#94a3b8" } : undefined}
      >
        {PERIOD_OPTIONS.map((p) => (
          <option key={p.value} value={p.value}>
            {p.label}
          </option>
        ))}
      </select>
      <label className="flex shrink-0 items-center gap-1.5 text-xs text-slate-600">
        <input
          type="checkbox"
          checked={showDeposit}
          onChange={(e) => navigate(selectedYear, selectedPeriod, e.target.checked, showWithdrawal, excludedSet)}
          className="h-3.5 w-3.5"
        />
        입금
      </label>
      <label className="flex shrink-0 items-center gap-1.5 text-xs text-slate-600">
        <input
          type="checkbox"
          checked={showWithdrawal}
          onChange={(e) => navigate(selectedYear, selectedPeriod, showDeposit, e.target.checked, excludedSet)}
          className="h-3.5 w-3.5"
        />
        출금
      </label>
      <span className="h-4 w-px shrink-0 bg-slate-200" />
      {accounts.map((a) => (
        <label key={a.id} className="flex shrink-0 items-center gap-1.5 text-xs text-slate-600">
          <input
            type="checkbox"
            checked={!excludedSet.has(a.id)}
            onChange={(e) => toggleAccount(a.id, e.target.checked)}
            className="h-3.5 w-3.5"
          />
          {a.name}
        </label>
      ))}
    </div>
  );
}
